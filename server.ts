import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { knowledgeBase } from './server/knowledgeBase.ts';
import { hasConfiguredLlm, streamAnswer } from './server/llm.ts';
import { calculateQuote, FLOWS } from './server/quoteEngine.ts';
import {
  checkRateLimit,
  getHistory,
  saveConversation,
  saveFeedback,
} from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.API_KEY || 'awash-insurance-2024-secure-key';
const RATE_LIMIT_CHAT = Number(process.env.RATE_LIMIT_CHAT) || 20;
const RATE_LIMIT_DEFAULT = Number(process.env.RATE_LIMIT_DEFAULT) || 60;
const MEMORY_WINDOW = Number(process.env.MEMORY_WINDOW) || 6;
const MAX_MESSAGE_LENGTH = Number(process.env.MAX_MESSAGE_LENGTH) || 4000;
const TOP_K = Number(process.env.TOP_K) || 5;

const SESSION_ID_REGEX = /^[a-zA-Z0-9\-_]{1,64}$/;
const FLOW_ID_REGEX = /^[a-z_]{1,32}$/;

const FALLBACK_ANSWER =
  "⚠️ I'm experiencing technical difficulties. Please contact our support team at +251-11-6185000 for immediate assistance.";

const rootDir = import.meta.dirname;
knowledgeBase.load(path.join(rootDir, 'data'));

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

function verifyApiKey(req: Request, res: Response, next: NextFunction): void {
  const provided = req.header('X-API-Key') || '';
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(API_KEY, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error_code: 'FORBIDDEN', detail: 'Invalid API Key' });
    return;
  }
  next();
}

function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  const reqPath = req.path;
  if (reqPath.startsWith('/api/v1/health')) {
    next();
    return;
  }
  if (!reqPath.startsWith('/api/v1/')) {
    next();
    return;
  }

  const limit = reqPath.startsWith('/api/v1/chat')
    ? RATE_LIMIT_CHAT
    : RATE_LIMIT_DEFAULT;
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
  const components = {
    vector_store: knowledgeBase.isReady(),
    llm_client: hasConfiguredLlm(),
    database: true,
  };
  const status = Object.values(components).every(Boolean) ? 'ready' : 'degraded';
  res.json({
    status,
    components,
    system: {
      runtime: 'node',
      uptime_seconds: Math.round(process.uptime()),
    },
  });
});

const MISSING_KEY_DETAIL =
  'AI service is not configured. Please add GEMINI_API_KEY (or GROQ_API_KEY / OPENAI_API_KEY) in Settings > Secrets.';

apiRouter.post('/chat', verifyApiKey, async (req: Request, res: Response) => {
  const { message, session_id } = req.body || {};
  if (typeof message !== 'string' || !message.trim() || message.length > MAX_MESSAGE_LENGTH) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Message must be a non-empty string within length limits.',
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

  if (!hasConfiguredLlm()) {
    res.status(503).json({
      error_code: 'SERVICE_UNAVAILABLE',
      detail: MISSING_KEY_DETAIL,
    });
    return;
  }

  const sessionId = session_id || crypto.randomUUID().replace(/-/g, '');
  const history = getHistory(sessionId, MEMORY_WINDOW);
  const retrieval = knowledgeBase.retrieve(message, TOP_K);

  let answer = '';
  try {
    for await (const chunk of streamAnswer(message, retrieval.context, history)) {
      answer += chunk;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Chat generation failed:', msg);
    res.status(503).json({
      error_code: 'SERVICE_UNAVAILABLE',
      detail: FALLBACK_ANSWER,
    });
    return;
  }

  saveConversation(sessionId, message, answer);
  res.json({
    answer,
    session_id: sessionId,
    sources: retrieval.sources.slice(0, 3),
  });
});

function writeSse(res: Response, payload: Record<string, unknown>): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

apiRouter.post('/chat/stream', verifyApiKey, async (req: Request, res: Response) => {
  const { message, session_id } = req.body || {};
  if (typeof message !== 'string' || !message.trim() || message.length > MAX_MESSAGE_LENGTH) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Message must be a non-empty string within length limits.',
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
  req.on('close', () => {
    aborted = true;
  });

  const chunks: string[] = [];
  try {
    const history = getHistory(sessionId, MEMORY_WINDOW);
    const retrieval = knowledgeBase.retrieve(message, TOP_K);

    writeSse(res, { type: 'start', session_id: sessionId });
    writeSse(res, { type: 'sources', sources: retrieval.sources.slice(0, 3) });

    for await (const token of streamAnswer(message, retrieval.context, history)) {
      if (aborted) break;
      chunks.push(token);
      writeSse(res, { type: 'token', content: token });
    }

    if (!aborted) {
      writeSse(res, { type: 'end' });
    }

    if (chunks.length > 0) {
      saveConversation(sessionId, message, chunks.join(''));
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Stream generation failed:', msg);
    if (!aborted) {
      writeSse(res, { type: 'error', error: FALLBACK_ANSWER });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

apiRouter.get(
  '/conversations/:sessionId/history',
  verifyApiKey,
  (req: Request, res: Response) => {
    const sessionId = String(req.params.sessionId || '');
    if (!SESSION_ID_REGEX.test(sessionId)) {
      res.status(422).json({
        error_code: 'VALIDATION_ERROR',
        detail: 'Invalid session_id format.',
      });
      return;
    }
    res.json({
      session_id: sessionId,
      messages: getHistory(sessionId, 100),
    });
  }
);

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

apiRouter.post('/feedback', verifyApiKey, (req: Request, res: Response) => {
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

  saveFeedback(
    session_id || null,
    rating,
    typeof comment === 'string' ? comment.slice(0, 2000) : null
  );
  res.json({ status: 'success', message: 'Thank you for your feedback!' });
});

apiRouter.post('/quote/start', verifyApiKey, (req: Request, res: Response) => {
  const flowId = req.body?.flow_id;
  if (typeof flowId !== 'string' || !FLOW_ID_REGEX.test(flowId)) {
    res.status(422).json({
      error_code: 'VALIDATION_ERROR',
      detail: 'Invalid flow_id.',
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
  res.json(flow);
});

apiRouter.post('/quote/calculate', verifyApiKey, (req: Request, res: Response) => {
  const flowId = req.body?.flow_id;
  const answers = req.body?.answers;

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
    const result = calculateQuote(flowId, answers as Record<string, string>);
    res.json(result);
  } catch (err) {
    console.error('Quote calculation error:', err);
    res.status(503).json({
      error_code: 'SERVICE_UNAVAILABLE',
      detail: 'Could not calculate quote. Please try again.',
    });
  }
});

app.use('/api/v1', apiRouter);

async function startServer() {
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
