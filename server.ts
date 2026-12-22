import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { createAdminRouter } from './server/adminRoutes.ts';
import { getBranchDirectory, searchBranches, syncBranchDirectoryWithDatabase } from './server/branchDirectory.ts';
import {
  analyzeDocument,
  askAboutDocument,
  resolveSupportedMimeType,
} from './server/documentAnalyzer.ts';
import { knowledgeBase } from './server/knowledgeBase.ts';
import {
  getActiveLlmProvider,
  hasConfiguredLlm,
  streamAnswer,
  type SupportedLanguage,
} from './server/llm.ts';
import { calculateQuote, FLOWS, getLocalizedQuoteFlow } from './server/quoteEngine.ts';
import {
  getAiConfig,
  getGuideOverrides,
  getPageAccessConfig,
  getQuoteConfig,
  loadRuntimeConfig,
} from './server/runtimeConfig.ts';
import {
  checkRateLimit,
  getHistory,
  saveConversation,
  saveFeedback,
} from './server/store.ts';
import {
  deleteUserConversation,
  getConversationMessagesForUser,
  getOrCreateUser,
  listUserConversations,
  listUserDocumentAnalyses,
  saveConversationTurnForUser,
  saveDocumentAnalysisRecord,
  saveUserFeedback,
} from './src/db/repository.ts';

const PORT = Number(process.env.PORT) || 3000;
const normalizeKey = (val: string | undefined, prefix: string): string =>
  (val || '').replace(new RegExp(`^${prefix}=`), '').trim();

const VALID_API_KEYS = Array.from(
  new Set(
    [
      normalizeKey(process.env.API_KEY, 'API_KEY'),
      normalizeKey(process.env.VITE_API_KEY, 'VITE_API_KEY'),
      'awash-insurance-2024-secure-key',
    ].filter(Boolean)
  )
);
const RATE_LIMIT_CHAT = Number(process.env.RATE_LIMIT_CHAT) || 20;
const RATE_LIMIT_DEFAULT = Number(process.env.RATE_LIMIT_DEFAULT) || 60;
const MEMORY_WINDOW = Number(process.env.MEMORY_WINDOW) || 6;
const MAX_MESSAGE_LENGTH = Number(process.env.MAX_MESSAGE_LENGTH) || 4000;
const TOP_K = Number(process.env.TOP_K) || 5;
const WORKSPACE_UID = 'public-workspace';
const WORKSPACE_EMAIL = 'desk@awashinsurance.com';

const SESSION_ID_REGEX = /^[a-zA-Z0-9\-_]{1,64}$/;
const FLOW_ID_REGEX = /^[a-z_]{1,32}$/;

function resolveLanguage(raw: unknown): SupportedLanguage {
  if (raw === 'am' || raw === 'om') return raw;
  return 'en';
}

function resolveEffectiveLanguage(raw: unknown, text: string): SupportedLanguage {
  const explicit = resolveLanguage(raw);
  if (explicit === 'am' || explicit === 'om') return explicit;
  if (/[\u1200-\u137F]/.test(text)) return 'am';
  if (
    /\b(inshuraansii|konkolaataa|akkamitti|maali|beenyaa|poolisii|kaffaltii|fayyaa|qabeenya|jireenya|imala|damee|teessoo|dhibee|yaala|sadaffaa|meeqa|yoom)\b/i.test(
      text
    )
  ) {
    return 'om';
  }
  return 'en';
}

function getFallbackAnswer(language: SupportedLanguage): string {
  if (language === 'am') {
    return '⚠️ ጊዜያዊ የቴክኒክ እክል አጋጥሟል። አፋጣኝ እርዳታ ለማግኘት እባክዎ የደንበኞች አገልግሎት ቡድናችንን በ +251-11-6185000 ያግኙ።';
  }
  if (language === 'om') {
    return '⚠️ Rakkoon teeknikaa yeroof mudateera. Gargaarsa ariifataa argachuuf maaloo garee tajaajila maamiltootaa keenya +251-11-6185000 irratti qunnamaa.';
  }
  return "⚠️ I'm experiencing technical difficulties. Please contact our support team at +251-11-6185000 for immediate assistance.";
}

const MISSING_KEY_DETAIL =
  'AI service is not configured. Please add GEMINI_API_KEY (or GROQ_API_KEY / OPENAI_API_KEY) in Settings > Secrets.';

const rootDir = import.meta.dirname;
knowledgeBase.load(path.join(rootDir, 'data'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use((req: Request, res: Response, next: NextFunction) => {
  const reqId = req.header('X-Request-Id') || crypto.randomUUID().slice(0, 12);
  res.setHeader('X-Request-Id', reqId);
  next();
});

function verifyApiKey(req: Request, res: Response, next: NextFunction): void {
  const provided = req.header('X-API-Key') || '';
  const a = Buffer.from(provided, 'utf-8');
  const matches = VALID_API_KEYS.some((expected) => {
    const b = Buffer.from(expected, 'utf-8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
  if (!matches) {
    res.status(403).json({ error_code: 'FORBIDDEN', detail: 'Invalid API Key' });
    return;
  }
  next();
}

function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  const reqPath = req.path;
  if (
    reqPath.startsWith('/api/v1/health') ||
    reqPath.startsWith('/api/v1/admin/auth') ||
    !reqPath.startsWith('/api/v1/')
  ) {
    next();
    return;
  }

  const aiCfg = getAiConfig();
  const limit = reqPath.startsWith('/api/v1/chat')
    ? aiCfg.rateLimitChat
    : aiCfg.rateLimitDefault;
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const apiKey = req.header('X-API-Key') || 'anon';
  const { allowed, retryAfter } = checkRateLimit(`${clientIp}:${apiKey}`, limit);

  if (!allowed) {
    res
      .status(429)
      .setHeader('Retry-After', String(retryAfter))
      .json({
        error_code: 'RATE_LIMIT_ERROR',
        detail: 'Rate limit exceeded. Please try again later.',
      });
    return;
  }
  next();
}

app.use(rateLimitMiddleware);

const apiRouter = express.Router();

apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'healthy', service: 'awash-ai-backend' });
});

apiRouter.get('/health/ready', (_req: Request, res: Response) => {
  const ragStats = knowledgeBase.getStats();
  const llmInfo = getActiveLlmProvider();
  const components = {
    vector_store: knowledgeBase.isReady(),
    llm_client: hasConfiguredLlm(),
    database: Boolean(process.env['SQL_HOST']),
  };
  const status = components.vector_store && components.llm_client ? 'ready' : 'degraded';
  res.json({
    status,
    components,
    rag: ragStats,
    llm: llmInfo,
    system: {
      runtime: 'node',
      uptime_seconds: Math.round(process.uptime()),
    },
  });
});

apiRouter.get('/public/config', verifyApiKey, (_req: Request, res: Response) => {
  const pageAccess = getPageAccessConfig();
  const quoteCfg = getQuoteConfig();
  const aiCfg = getAiConfig();
  res.json({
    pageAccess,
    quoteConfig: {
      enabledProducts: quoteCfg.enabledProducts,
      customDisclaimer: quoteCfg.customDisclaimer,
    },
    guideOverrides: getGuideOverrides(),
    support: {
      phone: aiCfg.supportPhone,
      email: aiCfg.supportEmail,
      address: aiCfg.headOfficeAddress,
      hours: aiCfg.businessHours,
    },
  });
});

apiRouter.use('/admin', verifyApiKey, createAdminRouter());

apiRouter.get('/branches', verifyApiKey, (req: Request, res: Response) => {
  const dir = getBranchDirectory();
  const category =
    typeof req.query.category === 'string' &&
    ['all', 'addisababa', 'regional', 'contact'].includes(req.query.category)
      ? req.query.category
      : 'all';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  const filtered = q
    ? searchBranches(q, { category, limit: 100 })
    : category === 'all'
      ? dir.branches
      : dir.branches.filter((b) => b.category === category);

  res.json({
    sourceUrl: dir.sourceUrl,
    headOffice: dir.headOffice,
    counts: dir.counts,
    branches: filtered,
  });
});

apiRouter.post('/knowledge/search', verifyApiKey, async (req: Request, res: Response) => {
  const aiCfg = getAiConfig();
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const topK =
    typeof req.body?.top_k === 'number' && req.body.top_k >= 1 && req.body.top_k <= 10
      ? Math.trunc(req.body.top_k)
      : aiCfg.topK;

  if (!query || query.length > aiCfg.maxMessageLength) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Query must be a non-empty string within length limits.',
    });
    return;
  }

  const language = resolveEffectiveLanguage(req.body?.language, query);
  const retrieval = await knowledgeBase.retrieveHybrid(query, [], topK, language);
  res.json({
    query,
    confidence: retrieval.confidence,
    mode: retrieval.mode,
    sources: retrieval.sources,
  });
});

apiRouter.post('/chat', verifyApiKey, async (req: Request, res: Response) => {
  const { message, session_id, language: rawLang } = req.body || {};
  const aiCfg = getAiConfig();

  if (typeof message !== 'string' || !message.trim() || message.length > aiCfg.maxMessageLength) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Message must be a non-empty string within length limits.',
    });
    return;
  }
  const language = resolveEffectiveLanguage(rawLang, message);
  if (session_id && (typeof session_id !== 'string' || !SESSION_ID_REGEX.test(session_id))) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Invalid session_id format.',
    });
    return;
  }

  if (!hasConfiguredLlm()) {
    res.status(503).json({
      error_code: 'SERVICE_UNAVAILABLE',
      detail: MISSING_KEY_DETAIL,
    });
    return;
  }

  const sessionId = session_id || crypto.randomUUID().replace(/-/g, '');
  let history = getHistory(sessionId, aiCfg.memoryWindow);

  if (process.env['SQL_HOST'] && history.length === 0) {
    try {
      const dbMsgs = await getConversationMessagesForUser(WORKSPACE_UID, sessionId);
      if (dbMsgs.length > 0) {
        history = dbMsgs.slice(-aiCfg.memoryWindow).map((m) => ({
          role: m.role === 'bot' ? ('assistant' as const) : ('user' as const),
          content: m.content,
          created_at: m.created_at,
        }));
      }
    } catch {
      // Fallback to in-memory history
    }
  }

  const retrieval = await knowledgeBase.retrieveHybrid(message, history, aiCfg.topK, language);

  let answer = '';
  try {
    for await (const chunk of streamAnswer(message, retrieval, history, language)) {
      answer += chunk;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Chat generation failed:', msg);
    res.status(503).json({
      error_code: 'SERVICE_UNAVAILABLE',
      detail: getFallbackAnswer(language),
    });
    return;
  }

  saveConversation(sessionId, message, answer);
  if (process.env['SQL_HOST']) {
    try {
      await saveConversationTurnForUser(
        WORKSPACE_UID,
        WORKSPACE_EMAIL,
        sessionId,
        message,
        answer,
        retrieval.sources.slice(0, 3)
      );
    } catch {
      // Already logged in repository
    }
  }

  res.json({
    answer,
    session_id: sessionId,
    confidence: retrieval.confidence,
    sources: retrieval.sources.slice(0, 3),
    branches: retrieval.branches || [],
  });
});

function writeSse(res: Response, payload: Record<string, unknown>): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

apiRouter.post('/chat/stream', verifyApiKey, async (req: Request, res: Response) => {
  const { message, session_id, language: rawLang } = req.body || {};
  const aiCfg = getAiConfig();

  if (typeof message !== 'string' || !message.trim() || message.length > aiCfg.maxMessageLength) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Message must be a non-empty string within length limits.',
    });
    return;
  }
  const language = resolveEffectiveLanguage(rawLang, message);
  if (session_id && (typeof session_id !== 'string' || !SESSION_ID_REGEX.test(session_id))) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Invalid session_id format.',
    });
    return;
  }

  if (!hasConfiguredLlm()) {
    res.status(503).json({
      error_code: 'SERVICE_UNAVAILABLE',
      detail: MISSING_KEY_DETAIL,
    });
    return;
  }

  const sessionId = session_id || crypto.randomUUID().replace(/-/g, '');

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let aborted = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      aborted = true;
    }
  });

  const chunks: string[] = [];
  try {
    let history = getHistory(sessionId, aiCfg.memoryWindow);
    if (process.env['SQL_HOST'] && history.length === 0) {
      try {
        const dbMsgs = await getConversationMessagesForUser(WORKSPACE_UID, sessionId);
        if (dbMsgs.length > 0) {
          history = dbMsgs.slice(-aiCfg.memoryWindow).map((m) => ({
            role: m.role === 'bot' ? ('assistant' as const) : ('user' as const),
            content: m.content,
            created_at: m.created_at,
          }));
        }
      } catch {
        // Fallback to in-memory history
      }
    }

    const retrieval = await knowledgeBase.retrieveHybrid(message, history, aiCfg.topK, language);
    const topSources = retrieval.sources.slice(0, 3);

    writeSse(res, { type: 'start', session_id: sessionId });
    writeSse(res, {
      type: 'sources',
      sources: topSources,
      branches: retrieval.branches || [],
      confidence: retrieval.confidence,
      mode: retrieval.mode,
    });

    for await (const token of streamAnswer(message, retrieval, history, language)) {
      if (aborted) break;
      chunks.push(token);
      writeSse(res, { type: 'token', content: token });
    }

    if (!aborted) {
      writeSse(res, { type: 'end' });
    }

    if (chunks.length > 0) {
      const fullAnswer = chunks.join('');
      saveConversation(sessionId, message, fullAnswer);
      if (process.env['SQL_HOST']) {
        try {
          await saveConversationTurnForUser(
            WORKSPACE_UID,
            WORKSPACE_EMAIL,
            sessionId,
            message,
            fullAnswer,
            topSources
          );
        } catch {
          // Logged in repository
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Stream generation failed:', msg);
    if (!aborted) {
      writeSse(res, { type: 'error', error: getFallbackAnswer(language) });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// Conversation history routes
apiRouter.get('/conversations', verifyApiKey, async (_req: Request, res: Response) => {
  if (!process.env['SQL_HOST']) {
    res.json({ conversations: [] });
    return;
  }
  try {
    await getOrCreateUser(WORKSPACE_UID, WORKSPACE_EMAIL, 'Customer Desk');
    const list = await listUserConversations(WORKSPACE_UID);
    res.json({ conversations: list });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to load conversations.';
    res.status(500).json({ error_code: 'DATABASE_ERROR', detail: msg });
  }
});

apiRouter.get(
  '/conversations/:sessionId/history',
  verifyApiKey,
  async (req: Request, res: Response) => {
    const sessionId = String(req.params.sessionId || '');
    if (!SESSION_ID_REGEX.test(sessionId)) {
      res.status(422).json({
        error_code: 'VALIDATION_ERROR',
        detail: 'Invalid session_id format.',
      });
      return;
    }

    const memMessages = getHistory(sessionId, 50);
    if (memMessages.length > 0) {
      res.json({ session_id: sessionId, messages: memMessages });
      return;
    }

    if (!process.env['SQL_HOST']) {
      res.json({ session_id: sessionId, messages: [] });
      return;
    }

    try {
      const msgs = await getConversationMessagesForUser(WORKSPACE_UID, sessionId);
      res.json({ session_id: sessionId, messages: msgs });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load conversation history.';
      res.status(500).json({ error_code: 'DATABASE_ERROR', detail: msg });
    }
  }
);

apiRouter.delete(
  '/conversations/:sessionId',
  verifyApiKey,
  async (req: Request, res: Response) => {
    const sessionId = String(req.params.sessionId || '');
    if (!SESSION_ID_REGEX.test(sessionId)) {
      res.status(422).json({
        error_code: 'VALIDATION_ERROR',
        detail: 'Invalid session_id format.',
      });
      return;
    }
    if (!process.env['SQL_HOST']) {
      res.json({ deleted: true });
      return;
    }
    try {
      const deleted = await deleteUserConversation(WORKSPACE_UID, sessionId);
      res.json({ deleted });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete conversation.';
      res.status(500).json({ error_code: 'DATABASE_ERROR', detail: msg });
    }
  }
);

// Document & File Analysis routes
apiRouter.get('/documents', verifyApiKey, async (_req: Request, res: Response) => {
  if (!process.env['SQL_HOST']) {
    res.json({ documents: [] });
    return;
  }
  try {
    await getOrCreateUser(WORKSPACE_UID, WORKSPACE_EMAIL, 'Customer Desk');
    const analyses = await listUserDocumentAnalyses(WORKSPACE_UID);
    res.json({ documents: analyses });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch documents.';
    res.status(500).json({ error_code: 'DATABASE_ERROR', detail: msg });
  }
});

apiRouter.post(
  '/documents/analyze',
  verifyApiKey,
  upload.single('file'),
  async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({
        error_code: 'VALIDATION_ERROR',
        detail: 'Please select a PDF, DOCX, XLSX, PPTX, TXT, or CSV file to analyze.',
      });
      return;
    }

    const mimeType = resolveSupportedMimeType(file.originalname, file.mimetype);
    if (!mimeType) {
      res.status(415).json({
        error_code: 'UNSUPPORTED_MEDIA_TYPE',
        detail: 'Unsupported file format. Supported formats: .pdf, .docx, .xlsx, .pptx, .txt, .csv.',
      });
      return;
    }

    const focusPrompt =
      typeof req.body?.prompt === 'string' ? req.body.prompt.slice(0, 1000) : undefined;
    const language = resolveLanguage(req.body?.language);

    try {
      const analysis = await analyzeDocument({
        buffer: file.buffer,
        originalName: file.originalname,
        mimeType,
        focusPrompt,
        language,
      });

      let savedRecord = null;
      if (process.env['SQL_HOST']) {
        savedRecord = await saveDocumentAnalysisRecord(WORKSPACE_UID, WORKSPACE_EMAIL, {
          fileName: analysis.fileName,
          mimeType: analysis.mimeType,
          fileSize: analysis.fileSize,
          summary: analysis.summary,
          structuredData: {
            documentType: analysis.documentType,
            policyOverview: analysis.policyOverview,
            coverageSchedule: analysis.coverageSchedule,
            exclusionsAndConditions: analysis.exclusionsAndConditions,
            riskAndGapChecks: analysis.riskAndGapChecks,
            keyPoints: analysis.keyPoints,
            extractedEntities: analysis.extractedEntities,
            recommendedActions: analysis.recommendedActions,
          },
        });
      }

      res.json({
        ...analysis,
        id: savedRecord?.id ?? null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Document analysis failed.';
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error_code: 'DOCUMENT_ANALYSIS_ERROR', detail: msg });
    }
  }
);

apiRouter.post('/documents/ask', verifyApiKey, async (req: Request, res: Response) => {
  const { docId, question, language: rawLang } = req.body || {};
  const language = resolveLanguage(rawLang);

  if (
    typeof docId !== 'string' ||
    !docId.trim() ||
    typeof question !== 'string' ||
    !question.trim()
  ) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Both docId and question are required.',
    });
    return;
  }

  try {
    const answer = await askAboutDocument({
      docId: docId.trim(),
      question: question.trim().slice(0, 2000),
      language,
    });
    res.json({ answer });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to answer document question.';
    const status = msg.includes('GEMINI_API_KEY') ? 503 : 400;
    res.status(status).json({ error_code: 'DOCUMENT_QA_ERROR', detail: msg });
  }
});

apiRouter.get('/insurance-types', verifyApiKey, (_req: Request, res: Response) => {
  res.json([
    { id: 'motor', name: 'Motor Insurance', icon: '🚗', description: 'Protect your vehicle' },
    { id: 'health', name: 'Health Insurance', icon: '🏥', description: 'Medical coverage' },
    { id: 'life', name: 'Life Insurance', icon: '❤️', description: 'Family protection' },
    { id: 'property', name: 'Property Insurance', icon: '🏠', description: 'Home & assets' },
    { id: 'travel', name: 'Travel Insurance', icon: '✈️', description: 'Trip protection' },
    { id: 'business', name: 'Business Insurance', icon: '💼', description: 'Commercial coverage' },
  ]);
});

apiRouter.post('/feedback', verifyApiKey, async (req: Request, res: Response) => {
  const { session_id, rating, comment } = req.body || {};
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Rating must be an integer between 1 and 5.',
    });
    return;
  }
  if (session_id && (typeof session_id !== 'string' || !SESSION_ID_REGEX.test(session_id))) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Invalid session_id format.',
    });
    return;
  }

  const safeComment = typeof comment === 'string' ? comment.slice(0, 2000) : null;
  saveFeedback(session_id || null, rating, safeComment);

  if (process.env['SQL_HOST']) {
    try {
      await saveUserFeedback(
        WORKSPACE_UID,
        WORKSPACE_EMAIL,
        session_id || null,
        rating,
        safeComment
      );
    } catch {
      // Logged in repository
    }
  }

  res.json({ status: 'success', message: 'Thank you for your feedback!' });
});

apiRouter.post('/quote/start', verifyApiKey, (req: Request, res: Response) => {
  const flowId = req.body?.flow_id;
  const language = resolveLanguage(req.body?.language);
  if (typeof flowId !== 'string' || !FLOW_ID_REGEX.test(flowId)) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Invalid flow_id.',
    });
    return;
  }
  const enabledMap = getQuoteConfig().enabledProducts as Record<string, boolean>;
  if (enabledMap[flowId] === false) {
    res.status(403).json({
      error_code: 'PRODUCT_DISABLED',
      detail: `The '${flowId}' quote calculator is currently disabled by administrator settings.`,
    });
    return;
  }
  const flow = getLocalizedQuoteFlow(flowId, language);
  if (!flow) {
    res.status(404).json({
      error_code: 'QUOTE_FLOW_NOT_FOUND',
      detail: `No quote flow found for '${flowId}'`,
    });
    return;
  }
  res.json(flow);
});

apiRouter.post('/quote/calculate', verifyApiKey, (req: Request, res: Response) => {
  const flowId = req.body?.flow_id;
  const answers = req.body?.answers;
  const language = resolveLanguage(req.body?.language);

  if (
    typeof flowId !== 'string' ||
    !FLOW_ID_REGEX.test(flowId) ||
    !answers ||
    typeof answers !== 'object' ||
    Array.isArray(answers)
  ) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Invalid quote payload.',
    });
    return;
  }

  const enabledMap = getQuoteConfig().enabledProducts as Record<string, boolean>;
  if (enabledMap[flowId] === false) {
    res.status(403).json({
      error_code: 'PRODUCT_DISABLED',
      detail: `The '${flowId}' quote calculator is currently disabled by administrator settings.`,
    });
    return;
  }

  const flow = FLOWS[flowId];
  if (!flow) {
    res.status(404).json({
      error_code: 'QUOTE_FLOW_NOT_FOUND',
      detail: `No quote flow found for '${flowId}'`,
    });
    return;
  }

  const answerKeys = new Set(Object.keys(answers));
  const missing = flow.questions
    .map((q) => q.id)
    .filter((id) => !answerKeys.has(id))
    .sort();

  if (missing.length > 0) {
    res.status(422).json({
      error_code: 'QUOTE_MISSING_ANSWERS',
      detail: `Missing answers for: ${missing.join(', ')}`,
    });
    return;
  }

  try {
    const result = calculateQuote(flowId, answers as Record<string, string>, language);
    res.json(result);
  } catch (err) {
    console.error('Quote calculation error:', err);
    res.status(503).json({
      error_code: 'SERVICE_UNAVAILABLE',
      detail: 'Could not calculate quote. Please try again.',
    });
  }
});

apiRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const msg = err instanceof Error ? err.message : 'Unexpected server error.';
  console.error('Unhandled API error:', msg);
  if (!res.headersSent) {
    res.status(500).json({ error_code: 'INTERNAL_ERROR', detail: 'An internal error occurred.' });
  }
});

app.use('/api/v1', apiRouter);

async function startServer() {
  await loadRuntimeConfig();
  await knowledgeBase.syncWithDatabase(path.join(rootDir, 'data'));
  await syncBranchDirectoryWithDatabase();
  void knowledgeBase.initEmbeddings();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPublic = path.join(rootDir, 'dist', 'public');
    app.use(express.static(distPublic));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distPublic, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Frontend build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`smart Insurance server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
