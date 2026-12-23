import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  countAdminUsers,
  createAdminUser,
  findAdminUserByEmail,
  getSystemSetting,
  updateAdminLastLogin,
  upsertSystemSetting,
} from '../src/db/repository.ts';
import { cacheGetJson, cacheSetJson } from './cacheAndRateLimit.ts';

export type AdminRole =
  | 'super_admin'
  | 'content_manager'
  | 'support_reviewer'
  | 'system_operator';

export type AdminPermission =
  | 'overview'
  | 'pages_access'
  | 'content_kb'
  | 'branches_config'
  | 'conversations'
  | 'documents'
  | 'quotes_config'
  | 'system_settings'
  | 'audit_logs'
  | 'team_access';

export const ADMIN_ROLES: AdminRole[] = [
  'super_admin',
  'content_manager',
  'support_reviewer',
  'system_operator',
];

export const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'overview',
    'pages_access',
    'content_kb',
    'branches_config',
    'conversations',
    'documents',
    'quotes_config',
    'system_settings',
    'audit_logs',
    'team_access',
  ],
  content_manager: [
    'overview',
    'pages_access',
    'content_kb',
    'branches_config',
    'quotes_config',
    'documents',
  ],
  support_reviewer: ['overview', 'conversations', 'documents', 'audit_logs'],
  system_operator: ['overview', 'pages_access', 'branches_config', 'system_settings', 'audit_logs'],
};

export interface AdminPrincipal {
  id: number | null;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  authSource: 'env_passcode' | 'database' | 'memory';
}

export interface AuthenticatedAdminRequest extends Request {
  adminUser?: AdminPrincipal;
  adminTokenJti?: string;
}

// In-memory fallback store if SQL_HOST is not configured
const memoryAdminUsers = new Map<
  string,
  {
    id: number;
    email: string;
    displayName: string;
    role: AdminRole;
    passwordHash: string;
    status: 'active' | 'suspended';
    lastLoginAt: string | null;
    createdAt: string;
  }
>();

const SESSION_SIGNING_SECRET =
  process.env.ADMIN_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const revokedJtis = new Map<string, number>();

function pruneRevokedTokens(): void {
  const now = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedJtis.entries()) {
    if (exp < now) revokedJtis.delete(jti);
  }
}

export function isAdminSessionSecretConfigured(): boolean {
  return Boolean(process.env.ADMIN_SESSION_SECRET?.trim());
}

export function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || process.env.ADMIN_PASSWORD || '').trim();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function safeComparePasscode(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

export function issueAdminToken(principal: AdminPrincipal): { token: string; expiresAt: string } {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + SESSION_TTL_SECONDS;
  const payload = {
    jti: crypto.randomUUID(),
    id: principal.id,
    email: principal.email,
    displayName: principal.displayName,
    role: principal.role,
    authSource: principal.authSource,
    iat: now,
    exp,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  return {
    token: `${encodedPayload}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyAdminToken(token: string): { principal: AdminPrincipal; jti: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as {
      jti?: string;
      id?: number | null;
      email?: string;
      displayName?: string;
      role?: AdminRole;
      authSource?: 'env_passcode' | 'database' | 'memory';
      exp?: number;
    };

    const now = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < now || !payload.jti || !payload.email) {
      return null;
    }

    pruneRevokedTokens();
    if (revokedJtis.has(payload.jti)) {
      return null;
    }

    const role: AdminRole = ADMIN_ROLES.includes(payload.role as AdminRole)
      ? (payload.role as AdminRole)
      : 'support_reviewer';

    return {
      jti: payload.jti,
      exp: payload.exp,
      principal: {
        id: typeof payload.id === 'number' ? payload.id : null,
        email: payload.email,
        displayName: payload.displayName || payload.email,
        role,
        permissions: ROLE_PERMISSIONS[role],
        authSource: payload.authSource || 'database',
      },
    };
  } catch {
    return null;
  }
}

export async function loadRevokedAdminTokens(): Promise<void> {
  if (!process.env['SQL_HOST']) return;
  try {
    const row = await getSystemSetting('revoked_admin_jtis');
    if (!row?.valueJson) return;
    const parsed = JSON.parse(row.valueJson) as Record<string, number>;
    const now = Math.floor(Date.now() / 1000);
    for (const [jti, exp] of Object.entries(parsed)) {
      if (typeof exp === 'number' && exp >= now) {
        revokedJtis.set(jti, exp);
      }
    }
  } catch {
    // Ignore parse/DB transient issues on startup
  }
}

export function revokeAdminToken(jti: string, exp?: number): void {
  pruneRevokedTokens();
  const expiresAt = exp || Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  revokedJtis.set(jti, expiresAt);

  const ttl = Math.max(60, expiresAt - Math.floor(Date.now() / 1000));
  void cacheSetJson('revoked_jti', jti, { exp: expiresAt }, ttl);

  if (process.env['SQL_HOST']) {
    const snapshot = Object.fromEntries(Array.from(revokedJtis.entries()).slice(-200));
    void upsertSystemSetting('revoked_admin_jtis', JSON.stringify(snapshot), 'system').catch(() => {});
  }
}

export async function isTokenRevokedAsync(jti: string): Promise<boolean> {
  pruneRevokedTokens();
  if (revokedJtis.has(jti)) return true;
  const cached = await cacheGetJson<{ exp?: number }>('revoked_jti', jti);
  if (cached) {
    revokedJtis.set(jti, cached.exp || Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS);
    return true;
  }
  return false;
}

export async function isAdminSetupRequired(): Promise<{
  needsSetup: boolean;
  hasEnvPasscode: boolean;
  adminCount: number;
}> {
  const hasEnvPasscode = Boolean(getEnvPasscode());
  let adminCount = 0;

  if (process.env['SQL_HOST']) {
    try {
      adminCount = await countAdminUsers();
    } catch {
      adminCount = memoryAdminUsers.size;
    }
  } else {
    adminCount = memoryAdminUsers.size;
  }

  return {
    needsSetup: !hasEnvPasscode && adminCount === 0,
    hasEnvPasscode,
    adminCount,
  };
}

export async function claimInitialAdmin(params: {
  email: string;
  displayName: string;
  password: string;
}): Promise<AdminPrincipal> {
  const status = await isAdminSetupRequired();
  if (!status.needsSetup) {
    throw new Error('Admin setup is already completed or configured via environment passcode.');
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const passwordHash = hashPassword(params.password);

  if (process.env['SQL_HOST']) {
    const created = await createAdminUser({
      email: normalizedEmail,
      displayName: params.displayName.trim(),
      role: 'super_admin',
      passwordHash,
      status: 'active',
    });
    return {
      id: created.id,
      email: created.email,
      displayName: created.displayName,
      role: 'super_admin',
      permissions: ROLE_PERMISSIONS.super_admin,
      authSource: 'database',
    };
  }

  const record = {
    id: 1,
    email: normalizedEmail,
    displayName: params.displayName.trim(),
    role: 'super_admin' as AdminRole,
    passwordHash,
    status: 'active' as const,
    lastLoginAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  memoryAdminUsers.set(normalizedEmail, record);
  return {
    id: record.id,
    email: record.email,
    displayName: record.displayName,
    role: record.role,
    permissions: ROLE_PERMISSIONS.super_admin,
    authSource: 'memory',
  };
}

export async function authenticateAdmin(params: {
  email?: string;
  password: string;
}): Promise<AdminPrincipal | null> {
  const envPasscode = getEnvPasscode();
  const normalizedEmail = (params.email || '').trim().toLowerCase();

  // Configured env passcode always works as a super_admin override
  if (envPasscode && safeComparePasscode(params.password, envPasscode)) {
    return {
      id: null,
      email: normalizedEmail || 'admin@awashinsurance.com',
      displayName: 'System Administrator',
      role: 'super_admin',
      permissions: ROLE_PERMISSIONS.super_admin,
      authSource: 'env_passcode',
    };
  }

  if (!normalizedEmail) return null;

  if (process.env['SQL_HOST']) {
    const user = await findAdminUserByEmail(normalizedEmail);
    if (!user || user.status !== 'active') return null;
    if (!verifyPasswordHash(params.password, user.passwordHash)) return null;
    await updateAdminLastLogin(user.id);
    const role: AdminRole = ADMIN_ROLES.includes(user.role as AdminRole)
      ? (user.role as AdminRole)
      : 'support_reviewer';
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role,
      permissions: ROLE_PERMISSIONS[role],
      authSource: 'database',
    };
  }

  const mem = memoryAdminUsers.get(normalizedEmail);
  if (!mem || mem.status !== 'active') return null;
  if (!verifyPasswordHash(params.password, mem.passwordHash)) return null;
  mem.lastLoginAt = new Date().toISOString();
  return {
    id: mem.id,
    email: mem.email,
    displayName: mem.displayName,
    role: mem.role,
    permissions: ROLE_PERMISSIONS[mem.role],
    authSource: 'memory',
  };
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.header('Authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

export async function requireAdminAuth(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error_code: 'ADMIN_UNAUTHORIZED',
      detail: 'Admin authentication is required.',
    });
    return;
  }

  const verified = verifyAdminToken(token);
  if (!verified || (await isTokenRevokedAsync(verified.jti))) {
    res.status(401).json({
      error_code: 'ADMIN_SESSION_EXPIRED',
      detail: 'Admin session is invalid or expired. Please sign in again.',
    });
    return;
  }

  req.adminUser = verified.principal;
  req.adminTokenJti = verified.jti;
  next();
}

export function requireAdminPermission(permission: AdminPermission) {
  return (req: AuthenticatedAdminRequest, res: Response, next: NextFunction): void => {
    const admin = req.adminUser;
    if (!admin) {
      res.status(401).json({
        error_code: 'ADMIN_UNAUTHORIZED',
        detail: 'Admin authentication is required.',
      });
      return;
    }
    if (!admin.permissions.includes(permission)) {
      res.status(403).json({
        error_code: 'ADMIN_FORBIDDEN',
        detail: `Your role (${admin.role}) does not have permission for '${permission}'.`,
      });
      return;
    }
    next();
  };
}
