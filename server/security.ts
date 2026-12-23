import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '').toLowerCase();
}

export function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS || '';
  return raw
    .split(',')
    .map((o) => normalizeOrigin(o))
    .filter(Boolean);
}

function getRequestHostOrigin(req: Request): string[] {
  const proto =
    (req.header('x-forwarded-proto') || req.protocol || 'http')
      .split(',')[0]
      .trim()
      .toLowerCase();
  const host = (req.header('x-forwarded-host') || req.header('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!host) return [];
  return [`${proto}://${host}`, `https://${host}`, `http://${host}`];
}

export function isOriginAllowed(originHeader: string | undefined, req: Request): boolean {
  if (!originHeader) return true; // Non-browser / same-origin navigation without Origin header
  const origin = normalizeOrigin(originHeader);
  if (!origin) return true;

  // Same-origin match against request host / forwarded host
  const sameHostOrigins = getRequestHostOrigin(req);
  if (sameHostOrigins.includes(origin)) {
    return true;
  }

  const allowlist = getAllowedOrigins();
  if (allowlist.length > 0) {
    return allowlist.includes(origin);
  }

  // If ALLOWED_ORIGINS is not explicitly configured in non-production preview,
  // allow localhost and AI Studio Run domains while blocking arbitrary third-party origins on admin endpoints
  if (process.env.NODE_ENV !== 'production') {
    if (
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.(run\.app|web\.app|aistudio\.google\.com)$/.test(origin)
    ) {
      return true;
    }
  }

  return false;
}

export function corsSecurityMiddleware(req: Request, res: Response, next: NextFunction): void {
  const originHeader = req.header('Origin');
  res.setHeader('Vary', 'Origin');

  if (originHeader) {
    if (!isOriginAllowed(originHeader, req)) {
      if (req.path.startsWith('/api/')) {
        res.status(403).json({
          error_code: 'CORS_ORIGIN_FORBIDDEN',
          detail: 'Cross-origin request denied by server CORS policy.',
        });
        return;
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-API-Key, X-Request-Id'
      );
      res.setHeader('Access-Control-Max-Age', '600');
    }
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  const isHttps =
    req.secure ||
    (req.header('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase() === 'https';
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  const isDev = process.env.NODE_ENV !== 'production';
  const frameAncestors = process.env.CSP_FRAME_ANCESTORS?.trim();

  const cspDirectives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} https://maps.googleapis.com https://maps.gstatic.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.google.com",
    `connect-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.google.com${isDev ? ' ws: wss:' : ''}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  if (frameAncestors) {
    cspDirectives.push(`frame-ancestors ${frameAncestors}`);
  }
  res.setHeader('Content-Security-Policy', cspDirectives.join('; '));

  next();
}

function normalizeEnvKey(val: string | undefined, prefix: string): string {
  return (val || '').replace(new RegExp(`^${prefix}=`), '').trim();
}

export function getConfiguredApiKeys(): string[] {
  return Array.from(
    new Set(
      [
        normalizeEnvKey(process.env.API_KEY, 'API_KEY'),
        normalizeEnvKey(process.env.VITE_API_KEY, 'VITE_API_KEY'),
      ].filter(Boolean)
    )
  );
}

export function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const WEB_TOKEN_SECRET =
  process.env.ADMIN_SESSION_SECRET?.trim() ||
  process.env.API_KEY?.trim() ||
  crypto.randomBytes(32).toString('hex');
const WEB_TOKEN_TTL_SECONDS = 12 * 60 * 60;

export function issueWebClientToken(ttlSeconds = WEB_TOKEN_TTL_SECONDS): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const nonce = crypto.randomBytes(8).toString('hex');
  const payload = `${exp}.${nonce}`;
  const sig = crypto
    .createHmac('sha256', WEB_TOKEN_SECRET)
    .update(`web:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyWebClientToken(token: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, providedSig] = parts;
  if (!expStr || !nonce || !providedSig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < nowSec) return false;

  const expectedSig = crypto
    .createHmac('sha256', WEB_TOKEN_SECRET)
    .update(`web:${expStr}.${nonce}`)
    .digest('base64url');
  return safeCompareSecret(providedSig, expectedSig);
}

export function verifyApiKeyOrSameOrigin(req: Request, res: Response, next: NextFunction): void {
  const configuredKeys = getConfiguredApiKeys();
  const provided = req.header('X-API-Key') || '';
  const originHeader = req.header('Origin');

  if (configuredKeys.length > 0) {
    const matchedKey = configuredKeys.some((k) => safeCompareSecret(provided, k));
    if (matchedKey) {
      next();
      return;
    }

    const webToken = req.header('X-Web-Token') || '';
    if (webToken && verifyWebClientToken(webToken) && (!originHeader || isOriginAllowed(originHeader, req))) {
      next();
      return;
    }

    res.status(403).json({ error_code: 'FORBIDDEN', detail: 'Invalid API Key' });
    return;
  }

  // No static API_KEY configured: require same-origin / allowlisted Origin in browser context
  if (originHeader && !isOriginAllowed(originHeader, req)) {
    res.status(403).json({ error_code: 'FORBIDDEN', detail: 'Untrusted origin.' });
    return;
  }

  next();
}

export function validateUploadedFileSignature(
  buffer: Buffer,
  mimeType: string
): { valid: boolean; reason?: string } {
  if (!buffer || buffer.length === 0) {
    return { valid: false, reason: 'Uploaded file is empty.' };
  }

  if (mimeType === 'application/pdf') {
    const head = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
    if (!head.includes('%PDF-')) {
      return {
        valid: false,
        reason: 'File content does not match a valid PDF header (%PDF-).',
      };
    }
    return { valid: true };
  }

  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) ||
        (buffer[2] === 0x05 && buffer[3] === 0x06) ||
        (buffer[2] === 0x07 && buffer[3] === 0x08));
    if (!isZip) {
      return {
        valid: false,
        reason: 'Office document does not match a valid OOXML/ZIP container signature.',
      };
    }
    return { valid: true };
  }

  if (mimeType === 'text/plain' || mimeType === 'text/csv') {
    // Reject binary/executable payloads masquerading as TXT/CSV
    const sample = buffer.subarray(0, Math.min(4096, buffer.length));
    if (sample.includes(0x00)) {
      return {
        valid: false,
        reason: 'Text/CSV upload contains binary null bytes and was rejected.',
      };
    }
    const asciiPrefix = sample.subarray(0, 8).toString('latin1');
    if (
      asciiPrefix.startsWith('MZ') ||
      asciiPrefix.startsWith('\x7fELF') ||
      asciiPrefix.startsWith('%PDF-') ||
      asciiPrefix.startsWith('PK\x03\x04')
    ) {
      return {
        valid: false,
        reason: 'Uploaded file signature does not match plain text or CSV.',
      };
    }
    return { valid: true };
  }

  return { valid: false, reason: 'Unsupported MIME type.' };
}

export function redactPii(input: string): string {
  if (!input) return '';
  return input
    .replace(
      /([a-zA-Z0-9._%+-]{1,2})[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
      '$1***@$2'
    )
    .replace(/(\+?251[\s-]?)(\d{2,3}[\s-]?\d{3})([\s-]?\d{3,4})/g, '$1***$3')
    .replace(/\b(\d[\d\s-]{8,17}\d)\b/g, (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length < 10) return match;
      return `***${digits.slice(-4)}`;
    });
}
