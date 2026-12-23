import crypto from 'node:crypto';
import path from 'node:path';
import zlib from 'node:zlib';
import { GoogleGenAI } from '@google/genai';

export interface PolicyOverview {
  policyNumber: string;
  insurer: string;
  insuredName: string;
  productLine: string;
  policyPeriod: string;
  sumInsured: string;
  totalPremium: string;
  excessOrDeductible: string;
}

export interface CoverageScheduleRow {
  item: string;
  coveredPerilsOrScope: string;
  limitOrSumInsured: string;
  excessOrSubLimit: string;
  premiumContribution: string;
}

export interface ExclusionOrConditionItem {
  title: string;
  detail: string;
  severity: 'exclusion' | 'condition' | 'warranty';
}

export interface DocumentAnalysisOutput {
  docId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  documentType: string;
  summary: string;
  policyOverview: PolicyOverview;
  coverageSchedule: CoverageScheduleRow[];
  exclusionsAndConditions: ExclusionOrConditionItem[];
  riskAndGapChecks: string[];
  keyPoints: string[];
  extractedEntities: Array<{ label: string; value: string; category: string }>;
  recommendedActions: string[];
}

interface CachedDocument {
  uid: string;
  fileName: string;
  mimeType: string;
  base64Data?: string;
  fileUri?: string;
  extractedText?: string;
  createdAt: number;
}

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
};

const ALLOWED_MIME_TYPES = new Set(Object.values(EXTENSION_MIME_MAP));
const INLINE_MAX_BYTES = 15 * 1024 * 1024;
const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const documentCache = new Map<string, CachedDocument>();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const DEPRECATED_GROQ_DOC_MODELS = new Set([
  'llama3-70b-8192',
  'llama3-8b-8192',
  'mixtral-8x7b-32768',
  'gemma-7b-it',
  'llama-3.1-8b-instant',
]);

const GROQ_DOC_FALLBACK_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
];

const GROQ_SAFE_CHAR_LIMIT = 12_000;
const OPENAI_SAFE_CHAR_LIMIT = 48_000;

interface FallbackLlmConfig {
  baseUrl: string;
  apiKey: string;
  models: string[];
  isGroq: boolean;
}

function getFallbackOpenAiConfig(): FallbackLlmConfig | null {
  const configured = process.env.LLM_MODEL?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const usable =
      configured && !DEPRECATED_GROQ_DOC_MODELS.has(configured) && !configured.startsWith('gemini-')
        ? [configured]
        : [];
    return {
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
      isGroq: true,
      models: Array.from(new Set([...usable, ...GROQ_DOC_FALLBACK_MODELS])),
    };
  }
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    return {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: openaiKey,
      isGroq: false,
      models: [configured && !configured.startsWith('gemini-') ? configured : 'gpt-4o-mini'],
    };
  }
  return null;
}

function truncateKeepingEnds(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const marker = '\n\n[... middle section truncated to fit model limits ...]\n\n';
  const budget = Math.max(200, maxChars - marker.length);
  const headLen = Math.floor(budget * 0.72);
  const tailLen = budget - headLen;
  return `${text.slice(0, headLen)}${marker}${text.slice(text.length - tailLen)}`;
}

function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of documentCache.entries()) {
    if (now - entry.createdAt > CACHE_TTL_MS) {
      documentCache.delete(key);
    }
  }
  while (documentCache.size > 30) {
    const oldestKey = documentCache.keys().next().value;
    if (oldestKey) documentCache.delete(oldestKey);
    else break;
  }
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const transient =
        msg.includes('429') ||
        msg.includes('500') ||
        msg.includes('502') ||
        msg.includes('503') ||
        msg.includes('504') ||
        msg.includes('unavailable') ||
        msg.includes('fetch failed');
      if (!transient || attempt >= maxRetries) throw err;
      attempt++;
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt - 1)));
    }
  }
}

function safeParseJson<T>(raw: string, fallback: T): T {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const match = trimmed.match(/```json\s*([\s\S]*?)\s*```/) || trimmed.match(/(\{[\s\S]*\})/);
    if (match?.[1]) {
      try {
        return JSON.parse(match[1]) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

export function resolveSupportedMimeType(originalName: string, reportedMime: string): string | null {
  const ext = path.extname(originalName || '').toLowerCase();
  if (EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }
  if (ALLOWED_MIME_TYPES.has(reportedMime)) {
    return reportedMime;
  }
  return null;
}

/** Lightweight pure-Node ZIP entry reader for DOCX / XLSX / PPTX XML extraction. */
function readZipXmlEntries(buffer: Buffer, pathMatcher: (name: string) => boolean): string[] {
  const outputs: string[] = [];
  // Find End of Central Directory signature (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return outputs;

  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries && ptr + 46 <= buffer.length; idx++) {
    if (buffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const compression = buffer.readUInt16LE(ptr + 10);
    const compSize = buffer.readUInt32LE(ptr + 20);
    const fileNameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = buffer.readUInt32LE(ptr + 42);
    const fileName = buffer.toString('utf-8', ptr + 46, ptr + 46 + fileNameLen);
    ptr += 46 + fileNameLen + extraLen + commentLen;

    if (!pathMatcher(fileName)) continue;
    if (localHeaderOffset + 30 > buffer.length) continue;
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = Math.min(buffer.length, dataStart + compSize);
    if (dataStart >= dataEnd) continue;

    const compressed = buffer.subarray(dataStart, dataEnd);
    try {
      const rawXml =
        compression === 0
          ? compressed.toString('utf-8')
          : compression === 8
            ? zlib.inflateRawSync(compressed).toString('utf-8')
            : '';
      if (rawXml) outputs.push(rawXml);
    } catch {
      // Skip malformed zip entry cleanly
    }
  }
  return outputs;
}

function stripXmlTags(xml: string): string {
  return xml
    .replace(/<\/(w:p|w:tr|row|a:p|p|tr)>/gi, '\n')
    .replace(/<\/(w:tc|c|td|th)>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n/g, '\n')
    .trim();
}

function decodePdfLiteralStrings(chunk: string): string {
  const out: string[] = [];
  const tjMatches = chunk.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[([^\]]+)\]\s*TJ/g);
  for (const m of tjMatches) {
    if (m[1]) {
      out.push(
        m[1]
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, ' ')
          .replace(/\\t/g, ' ')
          .replace(/\\([()\\])/g, '$1')
      );
    } else if (m[2]) {
      const parts = Array.from(m[2].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)).map((p) =>
        p[1]
          .replace(/\\n/g, '\n')
          .replace(/\\([()\\])/g, '$1')
      );
      if (parts.length) out.push(parts.join(''));
    }
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

function extractPdfText(buffer: Buffer): string {
  const latin = buffer.toString('latin1');
  const pieces: string[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;

  for (const match of latin.matchAll(streamRegex)) {
    const rawStream = Buffer.from(match[1], 'latin1');
    let content = '';
    try {
      content = zlib.inflateSync(rawStream).toString('latin1');
    } catch {
      content = match[1];
    }
    const decoded = decodePdfLiteralStrings(content);
    if (decoded.length > 2) pieces.push(decoded);
  }

  if (!pieces.length) {
    const fallback = decodePdfLiteralStrings(latin);
    if (fallback.length > 10) pieces.push(fallback);
  }

  return pieces.join('\n').trim();
}

export function extractTextFromDocument(buffer: Buffer, mimeType: string, originalName: string): string {
  const ext = path.extname(originalName || '').toLowerCase();

  if (mimeType === 'text/plain' || mimeType === 'text/csv' || ext === '.txt' || ext === '.csv') {
    return buffer.toString('utf-8').trim();
  }

  if (mimeType.includes('wordprocessingml') || ext === '.docx') {
    const xmls = readZipXmlEntries(
      buffer,
      (name) => /^word\/(document|header\d+|footer\d+)\.xml$/i.test(name)
    );
    return xmls.map(stripXmlTags).filter(Boolean).join('\n\n').trim();
  }

  if (mimeType.includes('spreadsheetml') || ext === '.xlsx') {
    const sharedXmls = readZipXmlEntries(buffer, (n) => /^xl\/sharedStrings\.xml$/i.test(n));
    const sharedStrings: string[] = [];
    if (sharedXmls[0]) {
      for (const m of sharedXmls[0].matchAll(/<si>([\s\S]*?)<\/si>/gi)) {
        sharedStrings.push(stripXmlTags(m[1]).replace(/\n/g, ' ').trim());
      }
    }
    const sheetXmls = readZipXmlEntries(buffer, (n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n));
    const rowsOut: string[] = [];
    for (const sXml of sheetXmls) {
      for (const rMatch of sXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/gi)) {
        const cellVals: string[] = [];
        for (const cMatch of rMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/gi)) {
          const attrs = cMatch[1];
          const inner = cMatch[2];
          const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/i);
          if (vMatch) {
            const isShared = /\bt="s"/.test(attrs);
            const val = isShared ? sharedStrings[Number(vMatch[1])] || vMatch[1] : vMatch[1];
            if (val) cellVals.push(val);
          } else {
            const tVal = stripXmlTags(inner);
            if (tVal) cellVals.push(tVal);
          }
        }
        if (cellVals.length) rowsOut.push(cellVals.join(' | '));
      }
    }
    return rowsOut.join('\n').trim();
  }

  if (mimeType.includes('presentationml') || ext === '.pptx') {
    const slideXmls = readZipXmlEntries(buffer, (n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n));
    return slideXmls.map(stripXmlTags).filter(Boolean).join('\n\n').trim();
  }

  if (mimeType === 'application/pdf' || ext === '.pdf') {
    return extractPdfText(buffer);
  }

  return '';
}

async function buildDocumentBlock(
  ai: GoogleGenAI,
  params: {
    buffer: Buffer;
    mimeType: string;
    originalName: string;
  }
): Promise<{
  block: { type: 'document'; mime_type: string; data?: string; uri?: string };
  base64Data?: string;
  fileUri?: string;
}> {
  if (params.buffer.length <= INLINE_MAX_BYTES) {
    const base64Data = params.buffer.toString('base64');
    return {
      block: {
        type: 'document',
        mime_type: params.mimeType,
        data: base64Data,
      },
      base64Data,
    };
  }

  const blob = new Blob([new Uint8Array(params.buffer)], { type: params.mimeType });
  const uploaded = await withRetry(() =>
    ai.files.upload({
      file: blob,
      config: {
        mimeType: params.mimeType,
        displayName: params.originalName,
      },
    })
  );

  if (!uploaded.uri) {
    throw new Error('Files API upload did not return a file URI.');
  }

  return {
    block: {
      type: 'document',
      mime_type: params.mimeType,
      uri: uploaded.uri,
    },
    fileUri: uploaded.uri,
  };
}

function getLanguageDirective(language?: string): string {
  if (language === 'am') {
    return 'Write documentType, summary, policyOverview values (except exact codes/IDs), coverageSchedule rows, exclusionsAndConditions, riskAndGapChecks, keyPoints, entity labels/categories, recommendedActions, and Q&A answers in natural, grammatically accurate Amharic (አማርኛ) without untranslated English headings. Use: ፖሊሲ/ውል (policy), አረቦን (premium), የይገባኛል ጥያቄ (claim), ተቀናሽ (excess/deductible).';
  }
  if (language === 'om') {
    return 'Write documentType, summary, policyOverview values (except exact codes/IDs), coverageSchedule rows, exclusionsAndConditions, riskAndGapChecks, keyPoints, entity labels/categories, recommendedActions, and Q&A answers in natural, grammatically accurate Afan Oromo (Afaan Oromoo) in Qubee Oromoo without untranslated English headings. Use: Poolisii (policy), Kaffaltii inshuraansii (premium), Gaaffii beenyaa (claim), Qooda hirʼifamaa (excess/deductible).';
  }
  return 'Write the output in clear, plain English that first-time insurance customers can easily understand.';
}

const DOCUMENT_BREAKDOWN_SCHEMA = {
  type: 'object',
  properties: {
    documentType: {
      type: 'string',
      description:
        'Specific insurance document category (e.g., Motor Comprehensive Policy Schedule, Health Benefit Schedule, Policy Endorsement, Claim Estimate).',
    },
    summary: {
      type: 'string',
      description: 'Plain-language 2-4 sentence summary explaining what this document covers and means for the policyholder.',
    },
    policyOverview: {
      type: 'object',
      properties: {
        policyNumber: { type: 'string' },
        insurer: { type: 'string' },
        insuredName: { type: 'string' },
        productLine: { type: 'string' },
        policyPeriod: { type: 'string' },
        sumInsured: { type: 'string' },
        totalPremium: { type: 'string' },
        excessOrDeductible: { type: 'string' },
      },
      required: [
        'policyNumber',
        'insurer',
        'insuredName',
        'productLine',
        'policyPeriod',
        'sumInsured',
        'totalPremium',
        'excessOrDeductible',
      ],
    },
    coverageSchedule: {
      type: 'array',
      description: 'Itemized breakdown of each coverage section, vehicle/asset item, benefit tier, limit, excess, and premium found in the file.',
      items: {
        type: 'object',
        properties: {
          item: { type: 'string' },
          coveredPerilsOrScope: { type: 'string' },
          limitOrSumInsured: { type: 'string' },
          excessOrSubLimit: { type: 'string' },
          premiumContribution: { type: 'string' },
        },
        required: [
          'item',
          'coveredPerilsOrScope',
          'limitOrSumInsured',
          'excessOrSubLimit',
          'premiumContribution',
        ],
      },
    },
    exclusionsAndConditions: {
      type: 'array',
      description: 'Important exclusions, waiting periods, warranties, and claim obligations policyholders must watch out for.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          detail: { type: 'string' },
          severity: { type: 'string', enum: ['exclusion', 'condition', 'warranty'] },
        },
        required: ['title', 'detail', 'severity'],
      },
    },
    riskAndGapChecks: {
      type: 'array',
      items: { type: 'string' },
      description: 'Practical checks highlighting underinsurance, missing details, high deductibles, or claim deadlines.',
    },
    keyPoints: {
      type: 'array',
      items: { type: 'string' },
      description: '4-8 concise key takeaways grounded in the document.',
    },
    extractedEntities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' },
          category: { type: 'string' },
        },
        required: ['label', 'value', 'category'],
      },
    },
    recommendedActions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Clear practical next steps for the customer.',
    },
  },
  required: [
    'documentType',
    'summary',
    'policyOverview',
    'coverageSchedule',
    'exclusionsAndConditions',
    'riskAndGapChecks',
    'keyPoints',
    'extractedEntities',
    'recommendedActions',
  ],
};

function normalizeAnalysisPayload(
  parsed: Partial<DocumentAnalysisOutput>,
  params: { docId: string; originalName: string; mimeType: string; size: number }
): DocumentAnalysisOutput {
  const po = (parsed.policyOverview || {}) as Partial<PolicyOverview>;
  return {
    docId: params.docId,
    fileName: params.originalName,
    mimeType: params.mimeType,
    fileSize: params.size,
    documentType: parsed.documentType || 'Insurance Document',
    summary: parsed.summary || 'Analysis completed.',
    policyOverview: {
      policyNumber: po.policyNumber || '',
      insurer: po.insurer || '',
      insuredName: po.insuredName || '',
      productLine: po.productLine || '',
      policyPeriod: po.policyPeriod || '',
      sumInsured: po.sumInsured || '',
      totalPremium: po.totalPremium || '',
      excessOrDeductible: po.excessOrDeductible || '',
    },
    coverageSchedule: Array.isArray(parsed.coverageSchedule) ? parsed.coverageSchedule : [],
    exclusionsAndConditions: Array.isArray(parsed.exclusionsAndConditions)
      ? parsed.exclusionsAndConditions
      : [],
    riskAndGapChecks: Array.isArray(parsed.riskAndGapChecks) ? parsed.riskAndGapChecks : [],
    keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
    extractedEntities: Array.isArray(parsed.extractedEntities) ? parsed.extractedEntities : [],
    recommendedActions: Array.isArray(parsed.recommendedActions) ? parsed.recommendedActions : [],
  };
}

async function callOpenAiCompatibleJson(
  config: FallbackLlmConfig,
  systemPrompt: string,
  buildUserPrompt: (maxChars: number) => string
): Promise<string> {
  let lastError: unknown;
  let lastUsefulError: unknown;
  const maxCharsBase = config.isGroq ? GROQ_SAFE_CHAR_LIMIT : OPENAI_SAFE_CHAR_LIMIT;
  const maxTokensBase = config.isGroq ? 2600 : 4096;

  for (const model of config.models) {
    const attempts: Array<{ maxChars: number; maxTokens: number; useJsonFormat: boolean }> = [
      { maxChars: maxCharsBase, maxTokens: maxTokensBase, useJsonFormat: true },
      ...(config.isGroq
        ? [{ maxChars: 7500, maxTokens: 2000, useJsonFormat: false }]
        : [{ maxChars: maxCharsBase, maxTokens: maxTokensBase, useJsonFormat: false }]),
    ];

    for (const attempt of attempts) {
      try {
        const response = await withRetry(async () => {
          const payload: Record<string, unknown> = {
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: buildUserPrompt(attempt.maxChars) },
            ],
            temperature: 0.15,
            max_tokens: attempt.maxTokens,
            ...(attempt.useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
            ...(config.isGroq && model.startsWith('openai/gpt-oss-')
              ? { reasoning_effort: 'low' }
              : {}),
          };
          const res = await fetch(`${config.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(45_000),
          });
          if (!res.ok) {
            const txt = await res.text().catch(() => '');
            throw new Error(`Document LLM error ${res.status}: ${txt}`);
          }
          return res.json();
        });

        const content = response?.choices?.[0]?.message?.content;
        if (content) return content;
      } catch (err) {
        lastError = err;
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        const isModelUnavailable =
          msg.includes('model_not_found') ||
          msg.includes('model_decommissioned') ||
          msg.includes('does not exist') ||
          msg.includes(' 404:');
        const isPayloadOrJsonError =
          msg.includes(' 413:') ||
          msg.includes('request too large') ||
          msg.includes('json_validate_failed') ||
          msg.includes('failed to generate json');

        if (!isModelUnavailable) {
          lastUsefulError = err;
        }
        if (isModelUnavailable) {
          break; // Try next model immediately
        }
        if (isPayloadOrJsonError && attempt.useJsonFormat) {
          continue; // Retry same model with smaller excerpt & no strict response_format
        }
        if (msg.includes(' 400:') || msg.includes(' 413:')) {
          break; // Try next candidate model
        }
        throw err;
      }
    }
  }

  const finalError = lastUsefulError || lastError;
  throw finalError instanceof Error
    ? finalError
    : new Error('All document analysis models failed.');
}

export async function analyzeDocument(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  focusPrompt?: string;
  language?: string;
}): Promise<DocumentAnalysisOutput> {
  const ai = getGeminiClient();
  const docId = crypto.randomUUID();

  const instruction =
    params.focusPrompt?.trim() ||
    'Scan this insurance or business document thoroughly as a Policy Schedule & Coverage Analyst. Extract policy metadata (policy number, insurer, insured party, effective/expiry dates, total sum insured, total premium, excess/deductible), build an itemized Coverage Schedule table (each section/vehicle/benefit, covered perils, limits, excess, premium), extract Exclusions/Conditions/Warranties, audit for policy gaps or key deadlines, and list clear plain-language next steps.';

  if (ai) {
    const isPlainText =
      params.mimeType === 'text/plain' || params.mimeType === 'text/csv';

    if (isPlainText) {
      const textBody = params.buffer.toString('utf-8').slice(0, 60_000);
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: `${instruction}\n\n${getLanguageDirective(params.language)}\n\nDocument (${params.originalName}):\n${textBody}`,
          system_instruction:
            'You are an expert insurance policy analyst for smart Insurance. Extract exact, structured policy schedule breakdowns grounded strictly in the uploaded document without inventing numbers.',
          generation_config: { thinking_level: 'medium' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: DOCUMENT_BREAKDOWN_SCHEMA,
          },
        })
      );
      const parsed = safeParseJson<Partial<DocumentAnalysisOutput>>(
        interaction.output_text || '{}',
        {}
      );
      documentCache.set(docId, {
        uid: 'workspace',
        fileName: params.originalName,
        mimeType: params.mimeType,
        extractedText: textBody,
        createdAt: Date.now(),
      });
      pruneCache();
      return normalizeAnalysisPayload(parsed, {
        docId,
        originalName: params.originalName,
        mimeType: params.mimeType,
        size: params.buffer.length,
      });
    }

    const { block, base64Data, fileUri } = await buildDocumentBlock(ai, params);
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: [
          block,
          {
            type: 'text',
            text: `${instruction}\nGround every statement strictly in the uploaded file content.\n${getLanguageDirective(params.language)}`,
          },
        ],
        system_instruction:
          'You are an expert insurance policy schedule analyst for smart Insurance. Extract structured policy breakdowns grounded strictly in the provided file without guessing missing values.',
        generation_config: { thinking_level: 'medium' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: DOCUMENT_BREAKDOWN_SCHEMA,
        },
      })
    );

    const parsed = safeParseJson<Partial<DocumentAnalysisOutput>>(
      interaction.output_text || '{}',
      {}
    );

    documentCache.set(docId, {
      uid: 'workspace',
      fileName: params.originalName,
      mimeType: params.mimeType,
      base64Data,
      fileUri,
      createdAt: Date.now(),
    });
    pruneCache();

    return normalizeAnalysisPayload(parsed, {
      docId,
      originalName: params.originalName,
      mimeType: params.mimeType,
      size: params.buffer.length,
    });
  }

  // Fallback path when GEMINI_API_KEY is not configured: extract text via pure Node and analyze with Groq / OpenAI
  const fallbackLlm = getFallbackOpenAiConfig();
  if (!fallbackLlm) {
    throw new Error('AI service is not configured. Please add GEMINI_API_KEY or GROQ_API_KEY in Settings > Secrets.');
  }

  const extractedText = extractTextFromDocument(
    params.buffer,
    params.mimeType,
    params.originalName
  );
  if (!extractedText || extractedText.length < 12) {
    throw new Error(
      'Could not extract selectable text from this file (e.g., scanned image PDF). Please upload a digital PDF, DOCX, XLSX, PPTX, TXT, or CSV file, or configure GEMINI_API_KEY for OCR analysis.'
    );
  }

  const cachedText = truncateKeepingEnds(extractedText, fallbackLlm.isGroq ? 16_000 : 48_000);
  const buildJsonPrompt = (maxChars: number) => `${instruction}

${getLanguageDirective(params.language)}

Return ONLY valid JSON matching this exact shape (use "" for unknown overview strings and [] for empty arrays; never fabricate numbers):
{
  "documentType": "string",
  "summary": "string",
  "policyOverview": {
    "policyNumber": "string",
    "insurer": "string",
    "insuredName": "string",
    "productLine": "string",
    "policyPeriod": "string",
    "sumInsured": "string",
    "totalPremium": "string",
    "excessOrDeductible": "string"
  },
  "coverageSchedule": [
    {
      "item": "string",
      "coveredPerilsOrScope": "string",
      "limitOrSumInsured": "string",
      "excessOrSubLimit": "string",
      "premiumContribution": "string"
    }
  ],
  "exclusionsAndConditions": [
    { "title": "string", "detail": "string", "severity": "exclusion | condition | warranty" }
  ],
  "riskAndGapChecks": ["string"],
  "keyPoints": ["string"],
  "extractedEntities": [{ "label": "string", "value": "string", "category": "string" }],
  "recommendedActions": ["string"]
}

Uploaded File (${params.originalName}):
${truncateKeepingEnds(extractedText, maxChars)}`;

  const rawJson = await callOpenAiCompatibleJson(
    fallbackLlm,
    'You are an expert insurance policy schedule analyst. Return strict valid JSON grounded exclusively in the provided document text. Never invent coverage numbers or policy terms.',
    buildJsonPrompt
  );

  const parsed = safeParseJson<Partial<DocumentAnalysisOutput>>(rawJson, {});
  documentCache.set(docId, {
    uid: 'workspace',
    fileName: params.originalName,
    mimeType: params.mimeType,
    extractedText: cachedText,
    createdAt: Date.now(),
  });
  pruneCache();

  return normalizeAnalysisPayload(parsed, {
    docId,
    originalName: params.originalName,
    mimeType: params.mimeType,
    size: params.buffer.length,
  });
}

export async function askAboutDocument(params: {
  docId: string;
  question: string;
  language?: string;
}): Promise<string> {
  pruneCache();

  const cached = documentCache.get(params.docId);
  if (!cached) {
    throw new Error('Document session not found or expired. Please re-upload the file.');
  }

  const ai = getGeminiClient();
  if (ai && (cached.fileUri || cached.base64Data)) {
    const docBlock = cached.fileUri
      ? { type: 'document' as const, mime_type: cached.mimeType, uri: cached.fileUri }
      : { type: 'document' as const, mime_type: cached.mimeType, data: cached.base64Data };

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: [
          docBlock,
          {
            type: 'text',
            text: `Answer the user's question based strictly on this uploaded document (${cached.fileName}).\n${getLanguageDirective(params.language)}\n\nQuestion: ${params.question}`,
          },
        ],
        system_instruction:
          'You are an insurance and enterprise document assistant. Answer questions accurately using only information present in the attached document. If a detail is not in the file, state that clearly.',
        generation_config: { thinking_level: 'low' },
        store: false,
      })
    );

    return interaction.output_text?.trim() || 'No answer could be generated from the document.';
  }

  if (ai && cached.extractedText) {
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Document (${cached.fileName}):\n${cached.extractedText}\n\n${getLanguageDirective(params.language)}\n\nQuestion: ${params.question}`,
        system_instruction:
          'You are an insurance document assistant. Answer strictly using the provided document text.',
        generation_config: { thinking_level: 'low' },
        store: false,
      })
    );
    return interaction.output_text?.trim() || 'No answer could be generated from the document.';
  }

  const fallbackLlm = getFallbackOpenAiConfig();
  if (!fallbackLlm || !cached.extractedText) {
    throw new Error('Document Q&A service is temporarily unavailable.');
  }

  let lastAskError: unknown;
  const qaExcerpt = truncateKeepingEnds(
    cached.extractedText,
    fallbackLlm.isGroq ? GROQ_SAFE_CHAR_LIMIT : OPENAI_SAFE_CHAR_LIMIT
  );
  const qaMaxTokens = fallbackLlm.isGroq ? 1200 : 1500;

  for (const model of fallbackLlm.models) {
    try {
      const res = await withRetry(async () => {
        const r = await fetch(`${fallbackLlm.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${fallbackLlm.apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              {
                role: 'system',
                content: `You are an insurance document assistant for smart Insurance. Answer the user's question strictly using the provided document text. If a detail is missing from the file, state that clearly. ${getLanguageDirective(params.language)}`,
              },
              {
                role: 'user',
                content: `Document (${cached.fileName}):\n${qaExcerpt}\n\nQuestion: ${params.question}`,
              },
            ],
            temperature: 0.2,
            max_tokens: qaMaxTokens,
            ...(fallbackLlm.isGroq && model.startsWith('openai/gpt-oss-')
              ? { reasoning_effort: 'low' }
              : {}),
          }),
          signal: AbortSignal.timeout(45_000),
        });
        if (!r.ok) {
          const txt = await r.text().catch(() => '');
          throw new Error(`Document Q&A error ${r.status}: ${txt}`);
        }
        return r.json();
      });

      const answer = res?.choices?.[0]?.message?.content?.trim();
      if (answer) return answer;
    } catch (err) {
      lastAskError = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      if (
        msg.includes('model_not_found') ||
        msg.includes('model_decommissioned') ||
        msg.includes(' 404:') ||
        msg.includes(' 400:') ||
        msg.includes(' 413:')
      ) {
        continue;
      }
      throw err;
    }
  }

  if (lastAskError instanceof Error) throw lastAskError;
  return 'No answer could be generated from the document.';
}
