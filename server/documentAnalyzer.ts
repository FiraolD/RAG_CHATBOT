import crypto from 'node:crypto';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const ai = process.env.GEMINI_API_KEY?.trim()
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY.trim(),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const ALLOWED_MIME_TYPES = new Set(Object.values(EXTENSION_MIME_MAP));
const INLINE_MAX_BYTES = 15 * 1024 * 1024; // 15 MB inline limit; larger files use Files API

interface CachedDocument {
  uid: string;
  fileName: string;
  mimeType: string;
  base64Data?: string;
  fileUri?: string;
  createdAt: number;
}

const documentCache = new Map<string, CachedDocument>();

function pruneCache() {
  if (documentCache.size <= 30) return;
  const oldestKey = documentCache.keys().next().value;
  if (oldestKey) documentCache.delete(oldestKey);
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

async function buildDocumentBlock(params: {
  buffer: Buffer;
  mimeType: string;
  originalName: string;
}): Promise<{ block: { type: 'document'; mime_type: string; data?: string; uri?: string }; base64Data?: string; fileUri?: string }> {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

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
  const uploaded = await ai.files.upload({
    file: blob,
    config: {
      mimeType: params.mimeType,
      displayName: params.originalName,
    },
  });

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

export interface DocumentAnalysisOutput {
  docId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  documentType: string;
  summary: string;
  keyPoints: string[];
  extractedEntities: Array<{ label: string; value: string; category: string }>;
  recommendedActions: string[];
}

function getLanguageDirective(language?: string): string {
  if (language === 'am') {
    return 'Write all summary, keyPoints, recommendedActions, and Q&A answers in natural Amharic (አማርኛ).';
  }
  if (language === 'om') {
    return 'Write all summary, keyPoints, recommendedActions, and Q&A answers in natural Afan Oromo (Afaan Oromoo).';
  }
  return 'Write the output in clear English.';
}

export async function analyzeDocument(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  focusPrompt?: string;
  language?: string;
}): Promise<DocumentAnalysisOutput> {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const { block, base64Data, fileUri } = await buildDocumentBlock(params);

  const instruction =
    params.focusPrompt?.trim() ||
    'Analyze this uploaded insurance/business document thoroughly. Summarize key points, extract structured data fields (policy numbers, dates, monetary values, insured parties, coverages, exclusions, or table totals), and list recommended next steps.';

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: [
      block,
      {
        type: 'text',
        text: `${instruction}\nGround every statement strictly in the uploaded file content.\n${getLanguageDirective(params.language)}`,
      },
    ],
    system_instruction:
      'You are an expert insurance and enterprise document analyst for smart Insurance. Extract accurate structured facts grounded strictly in the provided document.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          documentType: {
            type: 'string',
            description: 'Short label for the document category (e.g. Motor Policy Schedule, Claim Form, Financial Sheet, Presentation).',
          },
          summary: {
            type: 'string',
            description: 'Clear 2-4 sentence executive summary grounded in the document.',
          },
          keyPoints: {
            type: 'array',
            items: { type: 'string' },
            description: '4-8 key findings or clauses extracted from the document.',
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
            description: 'Structured facts such as policy IDs, dates, amounts, names, coverage limits.',
          },
          recommendedActions: {
            type: 'array',
            items: { type: 'string' },
            description: 'Practical next steps or items requiring verification.',
          },
        },
        required: [
          'documentType',
          'summary',
          'keyPoints',
          'extractedEntities',
          'recommendedActions',
        ],
      },
    },
  });

  const rawJson = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(rawJson);

  const docId = crypto.randomUUID();
  documentCache.set(docId, {
    uid: 'workspace',
    fileName: params.originalName,
    mimeType: params.mimeType,
    base64Data,
    fileUri,
    createdAt: Date.now(),
  });
  pruneCache();

  return {
    docId,
    fileName: params.originalName,
    mimeType: params.mimeType,
    fileSize: params.buffer.length,
    documentType: parsed.documentType || 'Uploaded Document',
    summary: parsed.summary || 'Analysis completed.',
    keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
    extractedEntities: Array.isArray(parsed.extractedEntities) ? parsed.extractedEntities : [],
    recommendedActions: Array.isArray(parsed.recommendedActions) ? parsed.recommendedActions : [],
  };
}

export async function askAboutDocument(params: {
  docId: string;
  question: string;
  language?: string;
}): Promise<string> {
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const cached = documentCache.get(params.docId);
  if (!cached) {
    throw new Error('Document session not found or expired. Please re-upload the file.');
  }

  const docBlock = cached.fileUri
    ? { type: 'document' as const, mime_type: cached.mimeType, uri: cached.fileUri }
    : { type: 'document' as const, mime_type: cached.mimeType, data: cached.base64Data };

  const interaction = await ai.interactions.create({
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
    store: false,
  });

  return interaction.output_text?.trim() || 'No answer could be generated from the document.';
}
