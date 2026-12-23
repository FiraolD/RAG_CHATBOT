import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response } from 'express';
import {
  ADMIN_ROLES,
  ROLE_PERMISSIONS,
  authenticateAdmin,
  claimInitialAdmin,
  extractBearerToken,
  hashPassword,
  isAdminSessionSecretConfigured,
  isAdminSetupRequired,
  issueAdminToken,
  requireAdminAuth,
  requireAdminPermission,
  revokeAdminToken,
  verifyAdminToken,
  type AdminRole,
  type AuthenticatedAdminRequest,
} from './adminAuth.ts';
import { cacheInvalidateNamespace, checkDistributedRateLimit, pingRedis } from './cacheAndRateLimit.ts';
import { knowledgeBase } from './knowledgeBase.ts';
import {
  createBranchAdmin,
  deleteBranchAdmin,
  getBranchDirectory,
  resetBranchDirectoryAdmin,
  updateBranchAdmin,
  updateHeadOfficeAdmin,
} from './branchDirectory.ts';
import { getActiveLlmProvider, hasConfiguredLlm, type SupportedLanguage } from './llm.ts';
import { getObservabilitySnapshot } from './observability.ts';
import { FLOWS } from './quoteEngine.ts';
import {
  getAiConfig,
  getGuideOverrides,
  getPageAccessConfig,
  getQuoteConfig,
  saveAiConfig,
  saveGuideOverrides,
  savePageAccessConfig,
  saveQuoteConfig,
} from './runtimeConfig.ts';
import { getAllowedOrigins, getConfiguredApiKeys } from './security.ts';
import { pingDatabase } from '../src/db/index.ts';
import {
  createAdminUser,
  createKnowledgeEntry,
  deleteAdminUser,
  deleteConversationAdmin,
  deleteDocumentAdmin,
  deleteFeedbackAdmin,
  deleteKnowledgeEntry,
  findAdminUserById,
  getAdminDashboardStats,
  getConversationDetailAdmin,
  insertAuditLog,
  listAdminUsers,
  listAllConversationsAdmin,
  listAllDocumentsAdmin,
  listAllFeedbackAdmin,
  listAuditLogs,
  listKnowledgeEntries,
  purgeExpiredRecords,
  updateAdminUser,
  updateKnowledgeEntry,
} from '../src/db/repository.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_ID_REGEX = /^[a-zA-Z0-9\-_]{1,64}$/;

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function resolveLang(raw: unknown): SupportedLanguage {
  if (raw === 'am' || raw === 'om') return raw;
  return 'en';
}

function buildSecretPresence() {
  return {
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY?.trim()),
    GROQ_API_KEY: Boolean(process.env.GROQ_API_KEY?.trim()),
    OPENAI_API_KEY: Boolean(process.env.OPENAI_API_KEY?.trim()),
    SQL_HOST: Boolean(process.env.SQL_HOST?.trim()),
    ADMIN_PASSCODE: Boolean((process.env.ADMIN_PASSCODE || process.env.ADMIN_PASSWORD || '').trim()),
    API_KEY: Boolean(getConfiguredApiKeys().length > 0),
    ADMIN_SESSION_SECRET: isAdminSessionSecretConfigured(),
    ALLOWED_ORIGINS: Boolean(getAllowedOrigins().length > 0),
    REDIS_URL: Boolean(process.env.REDIS_URL?.trim()),
  };
}

function buildSecurityPosture() {
  return {
    apiKeyEnforced: getConfiguredApiKeys().length > 0,
    sessionSecretPersistent: isAdminSessionSecretConfigured(),
    corsAllowlistConfigured: getAllowedOrigins().length > 0,
    passCodeConfigured: Boolean((process.env.ADMIN_PASSCODE || process.env.ADMIN_PASSWORD || '').trim()),
    fileSignatureValidation: true,
    redisRateLimitingConfigured: Boolean(process.env.REDIS_URL?.trim()),
  };
}

export function createAdminRouter(): express.Router {
  const router = express.Router();

  // ------------------------------------------------------------
  // Auth Status, First-Run Setup, Login & Logout
  // ------------------------------------------------------------
  router.get('/auth/status', async (req: Request, res: Response) => {
    try {
      const setup = await isAdminSetupRequired();
      const bearer = extractBearerToken(req);
      const verified = bearer ? verifyAdminToken(bearer) : null;

      res.json({
        ...setup,
        authenticated: Boolean(verified),
        admin: verified?.principal ?? null,
        roles: ADMIN_ROLES,
        rolePermissions: ROLE_PERMISSIONS,
      });
    } catch (err) {
      res.status(500).json({
        error_code: 'ADMIN_STATUS_ERROR',
        detail: err instanceof Error ? err.message : 'Could not load admin status.',
      });
    }
  });

  router.post('/auth/setup', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = await checkDistributedRateLimit(`admin-setup:${ip}`, 10);
    if (!rate.allowed) {
      res
        .status(429)
        .setHeader('Retry-After', String(rate.retryAfter))
        .json({ error_code: 'RATE_LIMIT_ERROR', detail: 'Too many attempts. Please wait and retry.' });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const displayName =
      typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : 'Primary Admin';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email) || email.length > 160) {
      res.status(422).json({
        error_code: 'VALIDATION_ERROR',
        detail: 'Please provide a valid administrator email address.',
      });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(422).json({
        error_code: 'VALIDATION_ERROR',
        detail: 'Password must be between 8 and 128 characters.',
      });
      return;
    }

    try {
      const setup = await isAdminSetupRequired();
      if (!setup.needsSetup) {
        res.status(409).json({
          error_code: 'ADMIN_ALREADY_CONFIGURED',
          detail: 'Administrator access has already been claimed. Please sign in.',
        });
        return;
      }

      const principal = await claimInitialAdmin({
        email,
        displayName: displayName || 'Primary Admin',
        password,
      });
      const session = issueAdminToken(principal);

      if (process.env['SQL_HOST']) {
        await insertAuditLog({
          actorEmail: principal.email,
          actorRole: principal.role,
          action: 'SETUP_ADMIN',
          targetType: 'admin_user',
          targetId: String(principal.id ?? 'initial'),
          summary: `Initial super_admin account claimed for ${principal.email}.`,
          ipAddress: ip,
        });
      }

      res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt,
        admin: principal,
        rolePermissions: ROLE_PERMISSIONS,
      });
    } catch (err) {
      res.status(409).json({
        error_code: 'ADMIN_SETUP_ERROR',
        detail: err instanceof Error ? err.message : 'Unable to complete admin setup.',
      });
    }
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rate = await checkDistributedRateLimit(`admin-login:${ip}`, 12);
    if (!rate.allowed) {
      res
        .status(429)
        .setHeader('Retry-After', String(rate.retryAfter))
        .json({ error_code: 'RATE_LIMIT_ERROR', detail: 'Too many sign-in attempts. Please wait.' });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!password) {
      res.status(422).json({
        error_code: 'VALIDATION_ERROR',
        detail: 'Password or passcode is required.',
      });
      return;
    }

    try {
      const principal = await authenticateAdmin({ email, password });
      if (!principal) {
        res.status(401).json({
          error_code: 'INVALID_CREDENTIALS',
          detail: 'Invalid email or password.',
        });
        return;
      }

      const session = issueAdminToken(principal);
      if (process.env['SQL_HOST']) {
        await insertAuditLog({
          actorEmail: principal.email,
          actorRole: principal.role,
          action: 'LOGIN',
          targetType: 'session',
          summary: `Signed in via ${principal.authSource}.`,
          ipAddress: ip,
        });
      }

      res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        admin: principal,
        rolePermissions: ROLE_PERMISSIONS,
      });
    } catch (err) {
      res.status(500).json({
        error_code: 'ADMIN_LOGIN_ERROR',
        detail: err instanceof Error ? err.message : 'Sign-in failed.',
      });
    }
  });

  router.post('/auth/logout', requireAdminAuth, async (req: AuthenticatedAdminRequest, res: Response) => {
    if (req.adminTokenJti) {
      revokeAdminToken(req.adminTokenJti);
    }
    if (process.env['SQL_HOST'] && req.adminUser) {
      await insertAuditLog({
        actorEmail: req.adminUser.email,
        actorRole: req.adminUser.role,
        action: 'LOGOUT',
        targetType: 'session',
        summary: 'Signed out of admin console.',
        ipAddress: getClientIp(req),
      });
    }
    res.json({ status: 'signed_out' });
  });

  // All routes below require authenticated Admin Bearer token
  router.use(requireAdminAuth);

  // ------------------------------------------------------------
  // Overview & Live Telemetry
  // ------------------------------------------------------------
  router.get(
    '/overview',
    requireAdminPermission('overview'),
    async (_req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const dbStats = process.env['SQL_HOST']
          ? await getAdminDashboardStats()
          : {
              totalConversations: 0,
              totalMessages: 0,
              totalDocuments: 0,
              kbPublished: knowledgeBase.getStats().doc_count,
              kbDraft: 0,
              kbArchived: 0,
              activeAdmins: 1,
              suspendedAdmins: 0,
              feedbackTotal: 0,
              feedbackAvgRating: 0,
              feedbackPositive: 0,
              feedbackNegative: 0,
              dailyMessages: [],
            };

        const [databaseHealthy, redisHealthy] = await Promise.all([pingDatabase(), pingRedis()]);
        res.json({
          metrics: dbStats,
          rag: knowledgeBase.getStats(),
          llm: {
            configured: hasConfiguredLlm(),
            ...getActiveLlmProvider(),
          },
          pageAccess: getPageAccessConfig(),
          aiConfig: getAiConfig(),
          secretPresence: buildSecretPresence(),
          securityPosture: buildSecurityPosture(),
          observability: getObservabilitySnapshot(),
          system: {
            databaseConnected: Boolean(process.env['SQL_HOST']) && databaseHealthy,
            redisHealthy,
            uptimeSeconds: Math.round(process.uptime()),
            nodeVersion: process.version,
          },
        });
      } catch (err) {
        res.status(500).json({
          error_code: 'ADMIN_OVERVIEW_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to load admin overview.',
        });
      }
    }
  );

  // ------------------------------------------------------------
  // Pages & Access Control
  // ------------------------------------------------------------
  router.get(
    '/pages-access',
    requireAdminPermission('pages_access'),
    (_req: AuthenticatedAdminRequest, res: Response) => {
      res.json({
        pageAccess: getPageAccessConfig(),
        roles: ADMIN_ROLES,
        rolePermissions: ROLE_PERMISSIONS,
      });
    }
  );

  router.put(
    '/pages-access',
    requireAdminPermission('pages_access'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const admin = req.adminUser!;
        const updated = await savePageAccessConfig(req.body, admin.email);
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: admin.email,
            actorRole: admin.role,
            action: 'UPDATE_PAGE_ACCESS',
            targetType: 'page_access',
            summary: `Updated portal page access (maintenance=${updated.maintenanceMode}, defaultLang=${updated.defaultLanguage}).`,
            ipAddress: getClientIp(req),
          });
        }
        res.json({ pageAccess: updated });
      } catch (err) {
        res.status(500).json({
          error_code: 'PAGE_ACCESS_SAVE_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to save page access settings.',
        });
      }
    }
  );

  // ------------------------------------------------------------
  // Admin Accounts & RBAC Team Management
  // ------------------------------------------------------------
  router.get(
    '/users',
    requireAdminPermission('team_access'),
    async (_req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ users: [], roles: ADMIN_ROLES, rolePermissions: ROLE_PERMISSIONS });
        return;
      }
      try {
        const users = await listAdminUsers();
        res.json({ users, roles: ADMIN_ROLES, rolePermissions: ROLE_PERMISSIONS });
      } catch (err) {
        res.status(500).json({
          error_code: 'ADMIN_USERS_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to list admin accounts.',
        });
      }
    }
  );

  router.post(
    '/users',
    requireAdminPermission('team_access'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.status(503).json({
          error_code: 'DATABASE_UNAVAILABLE',
          detail: 'Cloud SQL is required to manage multi-admin accounts.',
        });
        return;
      }

      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
      const role = typeof req.body?.role === 'string' ? req.body.role.trim() : 'content_manager';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!EMAIL_REGEX.test(email) || !displayName) {
        res.status(422).json({
          error_code: 'VALIDATION_ERROR',
          detail: 'Valid email and display name are required.',
        });
        return;
      }
      if (!ADMIN_ROLES.includes(role as AdminRole)) {
        res.status(422).json({
          error_code: 'VALIDATION_ERROR',
          detail: 'Invalid admin role.',
        });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(422).json({
          error_code: 'VALIDATION_ERROR',
          detail: 'Password must be between 8 and 128 characters.',
        });
        return;
      }

      try {
        const created = await createAdminUser({
          email,
          displayName,
          role,
          passwordHash: hashPassword(password),
          status: 'active',
        });

        await insertAuditLog({
          actorEmail: req.adminUser!.email,
          actorRole: req.adminUser!.role,
          action: 'CREATE_ADMIN_USER',
          targetType: 'admin_user',
          targetId: String(created.id),
          summary: `Created ${role} account for ${email}.`,
          ipAddress: getClientIp(req),
        });

        res.status(201).json({ user: created });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create admin user.';
        const status = msg.toLowerCase().includes('unique') ? 409 : 500;
        res.status(status).json({ error_code: 'CREATE_ADMIN_ERROR', detail: msg });
      }
    }
  );

  router.patch(
    '/users/:id',
    requireAdminPermission('team_access'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.status(503).json({
          error_code: 'DATABASE_UNAVAILABLE',
          detail: 'Cloud SQL is required to manage admin accounts.',
        });
        return;
      }

      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid admin user id.' });
        return;
      }

      const existing = await findAdminUserById(id);
      if (!existing) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Admin account not found.' });
        return;
      }

      const patch: {
        displayName?: string;
        role?: string;
        status?: string;
        passwordHash?: string;
      } = {};

      if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
        patch.displayName = req.body.displayName.trim().slice(0, 120);
      }
      if (typeof req.body?.role === 'string') {
        if (!ADMIN_ROLES.includes(req.body.role as AdminRole)) {
          res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid role.' });
          return;
        }
        patch.role = req.body.role;
      }
      if (typeof req.body?.status === 'string') {
        if (req.body.status !== 'active' && req.body.status !== 'suspended') {
          res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid account status.' });
          return;
        }
        if (req.adminUser!.id === id && req.body.status === 'suspended') {
          res.status(400).json({
            error_code: 'SELF_LOCKOUT_PREVENTED',
            detail: 'You cannot suspend your own currently signed-in account.',
          });
          return;
        }
        patch.status = req.body.status;
      }
      if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
        if (req.body.password.length < 8) {
          res.status(422).json({
            error_code: 'VALIDATION_ERROR',
            detail: 'Password must be at least 8 characters.',
          });
          return;
        }
        patch.passwordHash = hashPassword(req.body.password);
      }

      const updated = await updateAdminUser(id, patch);
      await insertAuditLog({
        actorEmail: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        action: 'UPDATE_ADMIN_USER',
        targetType: 'admin_user',
        targetId: String(id),
        summary: `Updated admin account ${existing.email} (${Object.keys(patch).join(', ')}).`,
        ipAddress: getClientIp(req),
      });

      res.json({ user: updated });
    }
  );

  router.delete(
    '/users/:id',
    requireAdminPermission('team_access'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.status(503).json({
          error_code: 'DATABASE_UNAVAILABLE',
          detail: 'Cloud SQL is required to manage admin accounts.',
        });
        return;
      }

      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid admin user id.' });
        return;
      }
      if (req.adminUser!.id === id) {
        res.status(400).json({
          error_code: 'SELF_DELETE_PREVENTED',
          detail: 'You cannot remove your own currently signed-in account.',
        });
        return;
      }

      const deleted = await deleteAdminUser(id);
      if (!deleted) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Admin account not found.' });
        return;
      }

      await insertAuditLog({
        actorEmail: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        action: 'DELETE_ADMIN_USER',
        targetType: 'admin_user',
        targetId: String(id),
        summary: `Removed admin account #${id}.`,
        ipAddress: getClientIp(req),
      });

      res.json({ deleted: true });
    }
  );

  // ------------------------------------------------------------
  // Knowledge Base & RAG Content Administration
  // ------------------------------------------------------------
  router.get(
    '/knowledge',
    requireAdminPermission('content_kb'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const department =
          typeof req.query.department === 'string' ? req.query.department : undefined;
        const status = typeof req.query.status === 'string' ? req.query.status : undefined;

        const entries = process.env['SQL_HOST']
          ? await listKnowledgeEntries({ search, department, status })
          : [];

        res.json({
          entries,
          rag: knowledgeBase.getStats(),
        });
      } catch (err) {
        res.status(500).json({
          error_code: 'KB_LIST_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to load knowledge entries.',
        });
      }
    }
  );

  router.post(
    '/knowledge',
    requireAdminPermission('content_kb'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.status(503).json({
          error_code: 'DATABASE_UNAVAILABLE',
          detail: 'Cloud SQL is required to persist knowledge base edits.',
        });
        return;
      }

      const department =
        typeof req.body?.department === 'string' ? req.body.department.trim() : '';
      const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      const questionEn =
        typeof req.body?.questionEn === 'string' ? req.body.questionEn.trim() : '';
      const answerEn = typeof req.body?.answerEn === 'string' ? req.body.answerEn.trim() : '';

      if (!department || !category || !questionEn || !answerEn) {
        res.status(422).json({
          error_code: 'VALIDATION_ERROR',
          detail: 'Department, category, English question, and English answer are required.',
        });
        return;
      }

      const slug = `kb-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const status =
        req.body?.status === 'draft' || req.body?.status === 'archived'
          ? req.body.status
          : 'published';

      try {
        const created = await createKnowledgeEntry({
          slug,
          department,
          category,
          keywords: typeof req.body?.keywords === 'string' ? req.body.keywords.trim() : '',
          questionEn,
          answerEn,
          questionAm: typeof req.body?.questionAm === 'string' ? req.body.questionAm.trim() : '',
          answerAm: typeof req.body?.answerAm === 'string' ? req.body.answerAm.trim() : '',
          questionOm: typeof req.body?.questionOm === 'string' ? req.body.questionOm.trim() : '',
          answerOm: typeof req.body?.answerOm === 'string' ? req.body.answerOm.trim() : '',
          status,
          owner:
            typeof req.body?.owner === 'string' && req.body.owner.trim()
              ? req.body.owner.trim()
              : req.adminUser!.displayName,
          updatedBy: req.adminUser!.email,
        });

        await knowledgeBase.reloadFromDatabase();
        void cacheInvalidateNamespace('rag');
        void knowledgeBase.initEmbeddings();

        await insertAuditLog({
          actorEmail: req.adminUser!.email,
          actorRole: req.adminUser!.role,
          action: 'CREATE_KB_ENTRY',
          targetType: 'knowledge_entry',
          targetId: String(created.id),
          summary: `Created KB entry '${questionEn.slice(0, 70)}' (${status}).`,
          ipAddress: getClientIp(req),
        });

        res.status(201).json({ entry: created, rag: knowledgeBase.getStats() });
      } catch (err) {
        res.status(500).json({
          error_code: 'KB_CREATE_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to create knowledge entry.',
        });
      }
    }
  );

  router.put(
    '/knowledge/:id',
    requireAdminPermission('content_kb'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.status(503).json({
          error_code: 'DATABASE_UNAVAILABLE',
          detail: 'Cloud SQL is required to edit knowledge base entries.',
        });
        return;
      }

      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid entry id.' });
        return;
      }

      try {
        const updated = await updateKnowledgeEntry(id, {
          ...(typeof req.body?.department === 'string'
            ? { department: req.body.department.trim() }
            : {}),
          ...(typeof req.body?.category === 'string'
            ? { category: req.body.category.trim() }
            : {}),
          ...(typeof req.body?.keywords === 'string'
            ? { keywords: req.body.keywords.trim() }
            : {}),
          ...(typeof req.body?.questionEn === 'string'
            ? { questionEn: req.body.questionEn.trim() }
            : {}),
          ...(typeof req.body?.answerEn === 'string'
            ? { answerEn: req.body.answerEn.trim() }
            : {}),
          ...(typeof req.body?.questionAm === 'string'
            ? { questionAm: req.body.questionAm.trim() }
            : {}),
          ...(typeof req.body?.answerAm === 'string'
            ? { answerAm: req.body.answerAm.trim() }
            : {}),
          ...(typeof req.body?.questionOm === 'string'
            ? { questionOm: req.body.questionOm.trim() }
            : {}),
          ...(typeof req.body?.answerOm === 'string'
            ? { answerOm: req.body.answerOm.trim() }
            : {}),
          ...(req.body?.status === 'published' ||
          req.body?.status === 'draft' ||
          req.body?.status === 'archived'
            ? { status: req.body.status }
            : {}),
          ...(typeof req.body?.owner === 'string' ? { owner: req.body.owner.trim() } : {}),
          updatedBy: req.adminUser!.email,
        });

        if (!updated) {
          res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Knowledge entry not found.' });
          return;
        }

        await knowledgeBase.reloadFromDatabase();
        void cacheInvalidateNamespace('rag');
        void knowledgeBase.initEmbeddings();

        await insertAuditLog({
          actorEmail: req.adminUser!.email,
          actorRole: req.adminUser!.role,
          action: 'UPDATE_KB_ENTRY',
          targetType: 'knowledge_entry',
          targetId: String(id),
          summary: `Updated KB entry #${id} (${updated.status}).`,
          ipAddress: getClientIp(req),
        });

        res.json({ entry: updated, rag: knowledgeBase.getStats() });
      } catch (err) {
        res.status(500).json({
          error_code: 'KB_UPDATE_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to update knowledge entry.',
        });
      }
    }
  );

  router.delete(
    '/knowledge/:id',
    requireAdminPermission('content_kb'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.status(503).json({
          error_code: 'DATABASE_UNAVAILABLE',
          detail: 'Cloud SQL is required to delete knowledge entries.',
        });
        return;
      }

      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid entry id.' });
        return;
      }

      const deleted = await deleteKnowledgeEntry(id);
      if (!deleted) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Knowledge entry not found.' });
        return;
      }

      await knowledgeBase.reloadFromDatabase();
      void cacheInvalidateNamespace('rag');

      await insertAuditLog({
        actorEmail: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        action: 'DELETE_KB_ENTRY',
        targetType: 'knowledge_entry',
        targetId: String(id),
        summary: `Deleted KB entry #${id}.`,
        ipAddress: getClientIp(req),
      });

      res.json({ deleted: true, rag: knowledgeBase.getStats() });
    }
  );

  router.post(
    '/knowledge/reindex',
    requireAdminPermission('content_kb'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const stats = await knowledgeBase.forceReindexEmbeddings();
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'REINDEX_KB',
            targetType: 'knowledge_index',
            summary: `Rebuilt RAG index (${stats.doc_count} docs, embeddings=${stats.embedded_count}).`,
            ipAddress: getClientIp(req),
          });
        }
        res.json({ rag: stats });
      } catch (err) {
        res.status(500).json({
          error_code: 'KB_REINDEX_ERROR',
          detail: err instanceof Error ? err.message : 'Re-indexing failed.',
        });
      }
    }
  );

  router.post(
    '/knowledge/test-query',
    requireAdminPermission('content_kb'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const language = resolveLang(req.body?.language);
      if (!query) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Query is required.' });
        return;
      }
      const result = await knowledgeBase.retrieveHybrid(query, [], getAiConfig().topK, language);
      res.json(result);
    }
  );

  // ------------------------------------------------------------
  // Content, Quote Products & Glossary CMS
  // ------------------------------------------------------------
  router.get(
    '/content',
    requireAdminPermission('quotes_config'),
    (_req: AuthenticatedAdminRequest, res: Response) => {
      const catalog = Object.values(FLOWS).map((f) => ({
        flow_id: f.flow_id,
        name: f.name,
        questionCount: f.questions.length,
      }));
      res.json({
        quoteConfig: getQuoteConfig(),
        productsCatalog: catalog,
        guideOverrides: getGuideOverrides(),
      });
    }
  );

  router.put(
    '/content/quote',
    requireAdminPermission('quotes_config'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const updated = await saveQuoteConfig(req.body, req.adminUser!.email);
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'UPDATE_QUOTE_CONFIG',
            targetType: 'quote_config',
            summary: 'Updated quote product availability and pricing multipliers.',
            ipAddress: getClientIp(req),
          });
        }
        res.json({ quoteConfig: updated });
      } catch (err) {
        res.status(500).json({
          error_code: 'QUOTE_CONFIG_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to save quote configuration.',
        });
      }
    }
  );

  router.put(
    '/content/guide',
    requireAdminPermission('quotes_config'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const updated = await saveGuideOverrides(items, req.adminUser!.email);
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'UPDATE_GUIDE_CONTENT',
            targetType: 'guide_overrides',
            summary: `Updated Terms Guide custom items (${updated.length} custom entries).`,
            ipAddress: getClientIp(req),
          });
        }
        res.json({ guideOverrides: updated });
      } catch (err) {
        res.status(500).json({
          error_code: 'GUIDE_SAVE_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to save guide terms.',
        });
      }
    }
  );

  // ------------------------------------------------------------
  // Branch Locations, Contacts & Map Coordinates Administration
  // ------------------------------------------------------------
  router.get(
    '/branches',
    requireAdminPermission('branches_config'),
    (_req: AuthenticatedAdminRequest, res: Response) => {
      res.json(getBranchDirectory());
    }
  );

  router.put(
    '/branches/head-office',
    requireAdminPermission('branches_config'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const headOffice = await updateHeadOfficeAdmin(body, req.adminUser!.email);
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'UPDATE_HEAD_OFFICE',
            targetType: 'branch_directory',
            targetId: 'head-office',
            summary: `Updated Head Office details (${headOffice.address}${headOffice.lat != null ? `, pin ${headOffice.lat},${headOffice.lng}` : ''}).`,
            ipAddress: getClientIp(req),
          });
        }
        res.json({ headOffice, directory: getBranchDirectory() });
      } catch (err) {
        res.status(422).json({
          error_code: 'BRANCH_UPDATE_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to update Head Office.',
        });
      }
    }
  );

  router.post(
    '/branches/reset',
    requireAdminPermission('branches_config'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        await resetBranchDirectoryAdmin(req.adminUser!.email);
        const directory = getBranchDirectory();
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'RESET_BRANCH_DIRECTORY',
            targetType: 'branch_directory',
            summary: `Restored official branch directory baseline (${directory.counts.all} locations).`,
            ipAddress: getClientIp(req),
          });
        }
        res.json(directory);
      } catch (err) {
        res.status(500).json({
          error_code: 'BRANCH_RESET_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to restore branch directory.',
        });
      }
    }
  );

  router.post(
    '/branches',
    requireAdminPermission('branches_config'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const branch = await createBranchAdmin(body, req.adminUser!.email);
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'CREATE_BRANCH',
            targetType: 'branch',
            targetId: branch.id,
            summary: `Added branch "${branch.name}" (${branch.location || 'No address'}${branch.lat != null ? `, pin ${branch.lat},${branch.lng}` : ''}).`,
            ipAddress: getClientIp(req),
          });
        }
        res.status(201).json({ branch, directory: getBranchDirectory() });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create branch.';
        res.status(msg.includes('already exists') ? 409 : 422).json({
          error_code: 'BRANCH_CREATE_ERROR',
          detail: msg,
        });
      }
    }
  );

  router.put(
    '/branches/:id',
    requireAdminPermission('branches_config'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const branch = await updateBranchAdmin(id, body, req.adminUser!.email);
        if (!branch) {
          res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Branch not found.' });
          return;
        }
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'UPDATE_BRANCH',
            targetType: 'branch',
            targetId: branch.id,
            summary: `Updated branch "${branch.name}" (${branch.location || 'No address'}${branch.lat != null ? `, pin ${branch.lat},${branch.lng}` : ''}).`,
            ipAddress: getClientIp(req),
          });
        }
        res.json({ branch, directory: getBranchDirectory() });
      } catch (err) {
        res.status(422).json({
          error_code: 'BRANCH_UPDATE_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to update branch.',
        });
      }
    }
  );

  router.delete(
    '/branches/:id',
    requireAdminPermission('branches_config'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const id = String(req.params.id || '').trim();
        const deleted = await deleteBranchAdmin(id, req.adminUser!.email);
        if (!deleted) {
          res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Branch not found.' });
          return;
        }
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'DELETE_BRANCH',
            targetType: 'branch',
            targetId: id,
            summary: `Removed branch "${id}" from directory.`,
            ipAddress: getClientIp(req),
          });
        }
        res.json({ deleted: true, directory: getBranchDirectory() });
      } catch (err) {
        res.status(500).json({
          error_code: 'BRANCH_DELETE_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to delete branch.',
        });
      }
    }
  );

  // ------------------------------------------------------------
  // Conversations & Feedback Moderation
  // ------------------------------------------------------------
  router.get(
    '/conversations',
    requireAdminPermission('conversations'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ conversations: [] });
        return;
      }
      try {
        const search = typeof req.query.search === 'string' ? req.query.search : undefined;
        const conversations = await listAllConversationsAdmin({ search, limit: 80 });
        res.json({ conversations });
      } catch (err) {
        res.status(500).json({
          error_code: 'ADMIN_CONVERSATIONS_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to list conversations.',
        });
      }
    }
  );

  router.get(
    '/conversations/:sessionId',
    requireAdminPermission('conversations'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Conversation not found.' });
        return;
      }
      const sessionId = String(req.params.sessionId || '');
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid sessionId.' });
        return;
      }
      const detail = await getConversationDetailAdmin(sessionId);
      if (!detail) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Conversation not found.' });
        return;
      }
      res.json(detail);
    }
  );

  router.delete(
    '/conversations/:sessionId',
    requireAdminPermission('conversations'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ deleted: true });
        return;
      }
      const sessionId = String(req.params.sessionId || '');
      if (!SESSION_ID_REGEX.test(sessionId)) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid sessionId.' });
        return;
      }
      const deleted = await deleteConversationAdmin(sessionId);
      if (!deleted) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Conversation not found.' });
        return;
      }
      await insertAuditLog({
        actorEmail: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        action: 'DELETE_CONVERSATION',
        targetType: 'conversation',
        targetId: sessionId,
        summary: `Purged conversation session ${sessionId}.`,
        ipAddress: getClientIp(req),
      });
      res.json({ deleted: true });
    }
  );

  router.get(
    '/feedback',
    requireAdminPermission('conversations'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ feedback: [] });
        return;
      }
      const filter =
        req.query.ratingFilter === 'positive' || req.query.ratingFilter === 'negative'
          ? req.query.ratingFilter
          : 'all';
      const feedback = await listAllFeedbackAdmin({ ratingFilter: filter });
      res.json({ feedback });
    }
  );

  router.delete(
    '/feedback/:id',
    requireAdminPermission('conversations'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ deleted: true });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid feedback id.' });
        return;
      }
      const deleted = await deleteFeedbackAdmin(id);
      if (!deleted) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Feedback item not found.' });
        return;
      }
      await insertAuditLog({
        actorEmail: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        action: 'DELETE_FEEDBACK',
        targetType: 'feedback',
        targetId: String(id),
        summary: `Removed feedback entry #${id}.`,
        ipAddress: getClientIp(req),
      });
      res.json({ deleted: true });
    }
  );

  // ------------------------------------------------------------
  // Scanned Policy Documents Oversight
  // ------------------------------------------------------------
  router.get(
    '/documents',
    requireAdminPermission('documents'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ documents: [] });
        return;
      }
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const documents = await listAllDocumentsAdmin({ search });
      res.json({ documents });
    }
  );

  router.delete(
    '/documents/:id',
    requireAdminPermission('documents'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ deleted: true });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(422).json({ error_code: 'VALIDATION_ERROR', detail: 'Invalid document id.' });
        return;
      }
      const deleted = await deleteDocumentAdmin(id);
      if (!deleted) {
        res.status(404).json({ error_code: 'NOT_FOUND', detail: 'Document record not found.' });
        return;
      }
      await insertAuditLog({
        actorEmail: req.adminUser!.email,
        actorRole: req.adminUser!.role,
        action: 'DELETE_DOCUMENT',
        targetType: 'document_analysis',
        targetId: String(id),
        summary: `Deleted analyzed document record #${id}.`,
        ipAddress: getClientIp(req),
      });
      res.json({ deleted: true });
    }
  );

  // ------------------------------------------------------------
  // System & AI Configuration
  // ------------------------------------------------------------
  router.get(
    '/system',
    requireAdminPermission('system_settings'),
    async (_req: AuthenticatedAdminRequest, res: Response) => {
      const mem = process.memoryUsage();
      const [databaseHealthy, redisHealthy] = await Promise.all([pingDatabase(), pingRedis()]);
      res.json({
        aiConfig: getAiConfig(),
        llm: {
          configured: hasConfiguredLlm(),
          ...getActiveLlmProvider(),
        },
        rag: knowledgeBase.getStats(),
        secretPresence: buildSecretPresence(),
        securityPosture: buildSecurityPosture(),
        observability: getObservabilitySnapshot(),
        runtime: {
          nodeVersion: process.version,
          uptimeSeconds: Math.round(process.uptime()),
          rssMb: Math.round(mem.rss / (1024 * 1024)),
          heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
          databaseHealthy,
          redisHealthy,
        },
      });
    }
  );

  router.put(
    '/system',
    requireAdminPermission('system_settings'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      try {
        const updated = await saveAiConfig(req.body, req.adminUser!.email);
        if (process.env['SQL_HOST']) {
          await insertAuditLog({
            actorEmail: req.adminUser!.email,
            actorRole: req.adminUser!.role,
            action: 'UPDATE_SYSTEM_CONFIG',
            targetType: 'system_config',
            summary: `Updated AI & system parameters (provider=${updated.preferredProvider}, topK=${updated.topK}, rateChat=${updated.rateLimitChat}).`,
            ipAddress: getClientIp(req),
          });
        }
        res.json({ aiConfig: updated });
      } catch (err) {
        res.status(500).json({
          error_code: 'SYSTEM_CONFIG_ERROR',
          detail: err instanceof Error ? err.message : 'Failed to update system configuration.',
        });
      }
    }
  );

  router.post(
    '/system/retention-purge',
    requireAdminPermission('system_settings'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({
          conversationsPurged: 0,
          documentsPurged: 0,
          auditLogsPurged: 0,
          note: 'Database is not attached; no persisted records to purge.',
        });
        return;
      }

      const clampDays = (val: unknown, fallback: number): number => {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(3650, Math.max(0, Math.trunc(n)));
      };

      const chatDays = clampDays(req.body?.chatDays, Number(process.env.RETENTION_DAYS_CHAT) || 90);
      const docsDays = clampDays(req.body?.docsDays, Number(process.env.RETENTION_DAYS_DOCS) || 30);
      const auditDays = clampDays(req.body?.auditDays, Number(process.env.RETENTION_DAYS_AUDIT) || 365);

      try {
        const result = await purgeExpiredRecords({ chatDays, docsDays, auditDays });
        await insertAuditLog({
          actorEmail: req.adminUser!.email,
          actorRole: req.adminUser!.role,
          action: 'RUN_RETENTION_PURGE',
          targetType: 'data_retention',
          summary: `Purged expired records (chat=${result.conversationsPurged} [${chatDays}d], docs=${result.documentsPurged} [${docsDays}d], audit=${result.auditLogsPurged} [${auditDays}d]).`,
          ipAddress: getClientIp(req),
        });
        res.json({ ...result, policy: { chatDays, docsDays, auditDays } });
      } catch (err) {
        res.status(500).json({
          error_code: 'RETENTION_PURGE_ERROR',
          detail: err instanceof Error ? err.message : 'Retention purge failed.',
        });
      }
    }
  );

  // ------------------------------------------------------------
  // Audit Trail
  // ------------------------------------------------------------
  router.get(
    '/audit-logs',
    requireAdminPermission('audit_logs'),
    async (req: AuthenticatedAdminRequest, res: Response) => {
      if (!process.env['SQL_HOST']) {
        res.json({ logs: [] });
        return;
      }
      const action = typeof req.query.action === 'string' ? req.query.action : undefined;
      const limit = Number(req.query.limit) || 100;
      const logs = await listAuditLogs({ action, limit });
      res.json({ logs });
    }
  );

  return router;
}
