import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request } from 'express';
import {
  isOriginAllowed,
  issueWebClientToken,
  redactPii,
  safeCompareSecret,
  validateUploadedFileSignature,
  verifyWebClientToken,
} from '../server/security.ts';

function mockRequest(headers: Record<string, string>): Request {
  const lowered = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    protocol: 'https',
    header: (name: string) => lowered[name.toLowerCase()],
  } as unknown as Request;
}

test('validateUploadedFileSignature accepts valid PDF, OOXML, and UTF-8 text/CSV payloads', () => {
  const pdf = validateUploadedFileSignature(
    Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj', 'latin1'),
    'application/pdf'
  );
  assert.equal(pdf.valid, true);

  const docx = validateUploadedFileSignature(
    Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(docx.valid, true);

  const csv = validateUploadedFileSignature(
    Buffer.from('policy_no,premium_etb\nPOL-101,12500\n', 'utf-8'),
    'text/csv'
  );
  assert.equal(csv.valid, true);
});

test('validateUploadedFileSignature rejects spoofed executables and mismatched magic bytes', () => {
  const spoofedPdf = validateUploadedFileSignature(
    Buffer.from('MZ\x90\x00This is an executable', 'latin1'),
    'application/pdf'
  );
  assert.equal(spoofedPdf.valid, false);

  const spoofedDocx = validateUploadedFileSignature(
    Buffer.from('<script>alert(1)</script>', 'utf-8'),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(spoofedDocx.valid, false);

  const binaryTxt = validateUploadedFileSignature(
    Buffer.from([0x4d, 0x5a, 0x00, 0x00, 0x03, 0x00]),
    'text/plain'
  );
  assert.equal(binaryTxt.valid, false);

  const emptyFile = validateUploadedFileSignature(Buffer.alloc(0), 'application/pdf');
  assert.equal(emptyFile.valid, false);
});

test('redactPii masks email addresses, Ethiopian phone numbers, and long numeric IDs', () => {
  const input =
    'Contact abebe.bikila@awashinsurance.com or +251 911 234567 for policy 100023456789.';
  const redacted = redactPii(input);
  assert.equal(redacted.includes('abebe.bikila@awashinsurance.com'), false);
  assert.equal(redacted.includes('@awashinsurance.com'), true);
  assert.equal(redacted.includes('234567'), false);
  assert.equal(redacted.includes('100023456789'), false);
  assert.equal(redacted.includes('***6789'), true);
});

test('safeCompareSecret compares equal and mismatched secrets safely', () => {
  assert.equal(safeCompareSecret('my-secret-key-123', 'my-secret-key-123'), true);
  assert.equal(safeCompareSecret('my-secret-key-123', 'my-secret-key-124'), false);
  assert.equal(safeCompareSecret('short', 'longer-secret'), false);
  assert.equal(safeCompareSecret('', ''), false);
});

test('isOriginAllowed permits same-origin requests and blocks untrusted origins in production', () => {
  const prevAllowed = process.env.ALLOWED_ORIGINS;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.ALLOWED_ORIGINS = 'https://portal.awashinsurance.com';
  process.env.NODE_ENV = 'production';

  try {
    const req = mockRequest({ 'x-forwarded-host': 'chatbot.awashinsurance.com', 'x-forwarded-proto': 'https' });
    assert.equal(isOriginAllowed('https://chatbot.awashinsurance.com', req), true);
    assert.equal(isOriginAllowed('https://portal.awashinsurance.com', req), true);
    assert.equal(isOriginAllowed('https://evil-phishing.example.com', req), false);
  } finally {
    process.env.ALLOWED_ORIGINS = prevAllowed;
    process.env.NODE_ENV = prevNodeEnv;
  }
});

test('issueWebClientToken and verifyWebClientToken validate signatures and expiry', () => {
  const token = issueWebClientToken(60);
  const now = Math.floor(Date.now() / 1000);
  assert.equal(verifyWebClientToken(token, now), true);
  assert.equal(verifyWebClientToken(`${token}x`, now), false);
  assert.equal(verifyWebClientToken(token, now + 120), false);
});
