import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { isAdminSessionSecretConfigured, loadRevokedAdminTokens } from './server/adminAuth.ts';
import { createAdminRouter } from './server/adminRoutes.ts';
import { getBranchDirectory, searchBranches, syncBranchDirectoryWithDatabase } from './server/branchDirectory.ts';
import {
  cacheGetJson,
  cacheSetJson,
  checkDistributedRateLimit,
  getCacheAndRateStatus,
  initRedisIfConfigured,
  pingRedis,
} from './server/cacheAndRateLimit.ts';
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
import {
  getObservabilitySnapshot,
  logStructured,
  recordChatMetric,
  recordHttpMetric,
  recordUploadRejected,
  renderPrometheusMetrics,
} from './server/observability.ts';
import { calculateQuote, FLOWS, getLocalizedQuoteFlow } from './server/quoteEngine.ts';
import {
  getAiConfig,
  getGuideOverrides,
  getPageAccessConfig,
  getQuoteConfig,
  loadRuntimeConfig,
} from './server/runtimeConfig.ts';
import {
  corsSecurityMiddleware,
  getAllowedOrigins,
  getConfiguredApiKeys,
  issueWebClientToken,
  securityHeadersMiddleware,
  validateUploadedFileSignature,
  verifyApiKeyOrSameOrigin,
} from './server/security.ts';
import {
  getHistory,
  saveConversation,
  saveFeedback,
} from './server/store.ts';
import { pingDatabase } from './src/db/index.ts';
import {
  deleteUserConversation,
  getConversationMessagesForUser,
  getOrCreateUser,
  listUserConversations,
  listUserDocumentAnalyses,
  purgeExpiredRecords,
  saveConversationTurnForUser,
  saveDocumentAnalysisRecord,
  saveUserFeedback,
} from './src/db/repository.ts';

const PORT = Number(process.env.PORT) || 3000;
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
    return '⚠️ ጊዜያዊ የቴክኒክ እክል አጋጥሟል። አፋጣኝ እርዳታ ለማግኘት እባክዎ የደንበኞች አገልግሎት ቡድናችንን በ +251 115 570 001 ያግኙ።';
  }
  if (language === 'om') {
    return '⚠️ Rakkoon teeknikaa yeroof mudateera. Gargaarsa ariifataa argachuuf maaloo garee tajaajila maamiltootaa keenya +251 115 570 001 irratti qunnamaa.';
  }
  return "⚠️ I'm experiencing technical difficulties. Please contact our support team at +251 115 570 001 for immediate assistance.";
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
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(corsSecurityMiddleware);
app.use(securityHeadersMiddleware);
app.use(express.json({ limit: '1mb' }));
app.use((req: Request, res: Response, next: NextFunction) => {
  const reqId = req.header('X-Request-Id') || crypto.randomUUID().slice(0, 12);
  res.setHeader('X-Request-Id', reqId);
  const startedAt = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/api/')) return;
    const durationMs = Date.now() - startedAt;
    recordHttpMetric(res.statusCode, durationMs);
    if (res.statusCode >= 500 || res.statusCode === 429) {
      logStructured(res.statusCode >= 500 ? 'error' : 'warn', 'api_http_anomaly', {
        reqId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs,
      });
    }
  });
  next();
});

async function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const reqPath = req.path;
  if (
    reqPath.startsWith('/api/v1/health') ||
    reqPath.startsWith('/api/v1/metrics') ||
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
  const { allowed, retryAfter } = await checkDistributedRateLimit(`${clientIp}:${apiKey}`, limit);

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

apiRouter.get('/health/ready', async (_req: Request, res: Response) => {
  const ragStats = knowledgeBase.getStats();
  const llmInfo = getActiveLlmProvider();
  const [dbHealthy, redisHealthy] = await Promise.all([pingDatabase(), pingRedis()]);
  const dbConfigured = Boolean(process.env['SQL_HOST']);
  const components = {
    vector_store: knowledgeBase.isReady(),
    llm_client: hasConfiguredLlm(),
    database: dbConfigured ? dbHealthy : false,
    redis: redisHealthy,
  };
  const status =
    components.vector_store &&
    components.llm_client &&
    (!dbConfigured || dbHealthy)
      ? 'ready'
      : 'degraded';

  res.json({
    status,
    components,
    rag: ragStats,
    llm: llmInfo,
    cache: getCacheAndRateStatus(),
    observability: getObservabilitySnapshot(),
    security: {
      apiKeyEnforced: getConfiguredApiKeys().length > 0,
      sessionSecretPersistent: isAdminSessionSecretConfigured(),
      corsAllowlistConfigured: getAllowedOrigins().length > 0,
      fileSignatureValidation: true,
    },
    system: {
      runtime: 'node',
      uptime_seconds: Math.round(process.uptime()),
    },
  });
});

apiRouter.get('/metrics', verifyApiKeyOrSameOrigin, (_req: Request, res: Response) => {
  res
    .status(200)
    .setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
    .send(renderPrometheusMetrics());
});

apiRouter.get('/public/config', verifyApiKeyOrSameOrigin, async (_req: Request, res: Response) => {
  const cached = await cacheGetJson<Record<string, unknown>>('public', 'config');
  if (cached) {
    res.json(cached);
    return;
  }

  const pageAccess = getPageAccessConfig();
  const quoteCfg = getQuoteConfig();
  const aiCfg = getAiConfig();
  const payload = {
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
  };
  await cacheSetJson('public', 'config', payload, 30);
  res.json(payload);
});

apiRouter.use('/admin', verifyApiKeyOrSameOrigin, createAdminRouter());

apiRouter.get('/branches', verifyApiKeyOrSameOrigin, async (req: Request, res: Response) => {
  const category =
    typeof req.query.category === 'string' &&
    ['all', 'addisababa', 'regional', 'contact'].includes(req.query.category)
      ? req.query.category
      : 'all';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const cacheKey = `${category}:${q.toLowerCase()}`;

  const cached = await cacheGetJson<Record<string, unknown>>('branches', cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  const dir = getBranchDirectory();
  const filtered = q
    ? searchBranches(q, { category, limit: 100 })
    : category === 'all'
      ? dir.branches
      : dir.branches.filter((b) => b.category === category);

  const payload = {
    sourceUrl: dir.sourceUrl,
    headOffice: dir.headOffice,
    counts: dir.counts,
    branches: filtered,
  };
  await cacheSetJson('branches', cacheKey, payload, 60);
  res.json(payload);
});

apiRouter.post('/knowledge/search', verifyApiKeyOrSameOrigin, async (req: Request, res: Response) => {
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

apiRouter.post('/chat', verifyApiKeyOrSameOrigin, async (req: Request, res: Response) => {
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
  recordChatMetric(retrieval.confidence);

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

apiRouter.post('/chat/stream', verifyApiKeyOrSameOrigin, async (req: Request, res: Response) => {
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
    recordChatMetric(retrieval.confidence);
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
apiRouter.get('/conversations', verifyApiKeyOrSameOrigin, async (_req: Request, res: Response) => {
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
  verifyApiKeyOrSameOrigin,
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
  verifyApiKeyOrSameOrigin,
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
apiRouter.get('/documents', verifyApiKeyOrSameOrigin, async (_req: Request, res: Response) => {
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
  verifyApiKeyOrSameOrigin,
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
      recordUploadRejected();
      res.status(415).json({
        error_code: 'UNSUPPORTED_MEDIA_TYPE',
        detail: 'Unsupported file format. Supported formats: .pdf, .docx, .xlsx, .pptx, .txt, .csv.',
      });
      return;
    }

    const sigCheck = validateUploadedFileSignature(file.buffer, mimeType);
    if (!sigCheck.valid) {
      recordUploadRejected();
      logStructured('warn', 'upload_rejected_signature', {
        fileName: file.originalname,
        mimeType,
        reason: sigCheck.reason,
      });
      res.status(415).json({
        error_code: 'INVALID_FILE_SIGNATURE',
        detail: sigCheck.reason || 'File contents do not match the declared format.',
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

apiRouter.post('/documents/ask', verifyApiKeyOrSameOrigin, async (req: Request, res: Response) => {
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

apiRouter.get('/insurance-types', verifyApiKeyOrSameOrigin, (_req: Request, res: Response) => {
  res.json([
    { id: 'motor', name: 'Motor Insurance', icon: '🚗', description: 'Protect your vehicle' },
    { id: 'health', name: 'Health Insurance', icon: '🏥', description: 'Medical coverage' },
    { id: 'life', name: 'Life Insurance', icon: '❤️', description: 'Family protection' },
    { id: 'property', name: 'Property Insurance', icon: '🏠', description: 'Home & assets' },
    { id: 'travel', name: 'Travel Insurance', icon: '✈️', description: 'Trip protection' },
    { id: 'business', name: 'Business Insurance', icon: '💼', description: 'Commercial coverage' },
  ]);
});

apiRouter.post('/feedback', verifyApiKeyOrSameOrigin, async (req: Request, res: Response) => {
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

apiRouter.post('/quote/start', verifyApiKeyOrSameOrigin, (req: Request, res: Response) => {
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

apiRouter.post('/quote/calculate', verifyApiKeyOrSameOrigin, (req: Request, res: Response) => {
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
  await initRedisIfConfigured();
  await loadRuntimeConfig();
  await loadRevokedAdminTokens();
  await knowledgeBase.syncWithDatabase(path.join(rootDir, 'data'));
  await syncBranchDirectoryWithDatabase();
  void knowledgeBase.initEmbeddings();

  const chatDays = Number(process.env.RETENTION_DAYS_CHAT) || 0;
  const docsDays = Number(process.env.RETENTION_DAYS_DOCS) || 0;
  const auditDays = Number(process.env.RETENTION_DAYS_AUDIT) || 0;
  if (process.env['SQL_HOST'] && (chatDays > 0 || docsDays > 0 || auditDays > 0)) {
    const runRetentionSweep = () => {
      void purgeExpiredRecords({ chatDays, docsDays, auditDays })
        .then((res) => {
          if (res.conversationsPurged || res.documentsPurged || res.auditLogsPurged) {
            logStructured('info', 'scheduled_retention_purge', res);
          }
        })
        .catch((err) => {
          logStructured('warn', 'scheduled_retention_purge_error', {
            error: err instanceof Error ? err.message : String(err),
          });
        });
    };
    runRetentionSweep();
    const interval = setInterval(runRetentionSweep, 24 * 60 * 60 * 1000);
    interval.unref();
  }

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      const accept = req.header('accept') || '';
      const isSpaHtml =
        req.method === 'GET' &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/@') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/node_modules/') &&
        !path.extname(req.path) &&
        accept.includes('text/html');

      if (!isSpaHtml) {
        next();
        return;
      }

      try {
        const indexPath = path.join(rootDir, 'frontend', 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const withToken = transformed.replace(
          '</head>',
          `  <meta name="awash-web-token" content="${issueWebClientToken()}" />\n  </head>`
        );
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', 'no-store')
          .send(withToken);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPublic = path.join(rootDir, 'dist', 'public');
    app.use(express.static(distPublic, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distPublic, 'index.html');
      if (fs.existsSync(indexPath)) {
        const html = fs.readFileSync(indexPath, 'utf-8').replace(
          '</head>',
          `  <meta name="awash-web-token" content="${issueWebClientToken()}" />\n  </head>`
        );
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', 'no-store')
          .send(html);
      } else {
        res.status(404).send('Frontend build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Awash Insurance server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
