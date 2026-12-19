import { GoogleGenAI } from '@google/genai';
import type { StoredMessage } from './store.ts';

export type SupportedLanguage = 'en' | 'am' | 'om';

export const SYSTEM_PROMPT = `You are awashAI, a professional insurance assistant for smart Insurance Company.
IMPORTANT RULES:
- Be helpful, professional, and friendly
- Use 🛡️ emoji occasionally to be warm
- Focus on Ethiopian insurance context and specifically focus on smart Insurance context and its products, services, and offerings. Be knowledgeable about their products, services, and offerings.
- Always suggest contacting customer service for urgent claims: +251-11-6185000
- Never give legal advice - recommend consulting official policy documents
- Provide clear, actionable answers (2-4 sentences when possible)
- If unsure, offer to connect with a human agent
- Available products: Motor, Health, Life, Property, Travel, Engineering, Marine Insurance
- Hours: Monday-Friday 8:30 AM - 5:00 PM (East Africa Time)`;

function buildSystemPrompt(language: SupportedLanguage = 'en'): string {
  if (language === 'am') {
    return `${SYSTEM_PROMPT}
- LANGUAGE REQUIREMENT: Respond strictly in natural, fluent Amharic (አማርኛ) using Ethiopic script. Translate facts from the English knowledge base accurately into Amharic while preserving phone numbers (+251-11-6185000), ETB amounts, and product names clearly.`;
  }
  if (language === 'om') {
    return `${SYSTEM_PROMPT}
- LANGUAGE REQUIREMENT: Respond strictly in natural, fluent Afan Oromo (Afaan Oromoo) using standard Qubee Oromoo orthography. Translate facts from the English knowledge base accurately into Afan Oromo while preserving phone numbers (+251-11-6185000), ETB amounts, and product names clearly.`;
  }
  return `${SYSTEM_PROMPT}
- LANGUAGE REQUIREMENT: Respond in English unless the user writes in Amharic (አማርኛ) or Afan Oromo (Afaan Oromoo), in which case respond in the language the user wrote in.`;
}

function buildUserPrompt(query: string, context: string, language: SupportedLanguage = 'en'): string {
  const langLabel =
    language === 'am' ? 'Amharic (አማርኛ)' : language === 'om' ? 'Afan Oromo (Afaan Oromoo)' : 'the appropriate language';

  return `Context from our knowledge base:
${context || 'No specific context found. Use general insurance knowledge.'}

User question: ${query}
Provide a helpful, accurate response in ${langLabel} based on the context above.
If the exact answer isn't in context, provide general guidance and offer to connect with an agent.`;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function hasConfiguredLlm(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY?.trim() ||
      process.env.GROQ_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim()
  );
}

async function* streamGemini(
  query: string,
  context: string,
  history: StoredMessage[],
  language: SupportedLanguage = 'en'
): AsyncGenerator<string> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY not configured');
  }

  const turns = history.map((turn) => ({
    type: turn.role === 'user' ? ('user_input' as const) : ('model_output' as const),
    content: [{ type: 'text' as const, text: turn.content }],
  }));

  const userPrompt = buildUserPrompt(query, context, language);
  const input =
    turns.length > 0
      ? [
          ...turns,
          {
            type: 'user_input' as const,
            content: [{ type: 'text' as const, text: userPrompt }],
          },
        ]
      : userPrompt;

  const model = process.env.LLM_MODEL?.startsWith('gemini-')
    ? process.env.LLM_MODEL
    : 'gemini-4-hydrogen';

  const stream = await ai.interactions.create({
    model,
    input,
    system_instruction: buildSystemPrompt(language),
    stream: true,
    store: false,
  });

  for await (const event of stream) {
    if (
      event.event_type === 'step.delta' &&
      event.delta?.type === 'text' &&
      event.delta.text
    ) {
      yield event.delta.text;
    }
  }
}

async function* streamOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  model: string,
  query: string,
  context: string,
  history: StoredMessage[],
  language: SupportedLanguage = 'en'
): AsyncGenerator<string> {
  const messages = [
    { role: 'system', content: buildSystemPrompt(language) },
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: buildUserPrompt(query, context, language) },
  ];

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
      max_tokens: 4096,
      stream: true,
    }),
  });

  if (!response.ok || !response.body) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(`Upstream LLM error ${response.status}: ${bodyText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') return;
      try {
        const parsed = JSON.parse(payload);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // Ignore malformed SSE lines
      }
    }
  }
}

const GROQ_FALLBACK_MODELS = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
];

async function* streamGroqWithFallback(
  apiKey: string,
  query: string,
  context: string,
  history: StoredMessage[],
  language: SupportedLanguage = 'en'
): AsyncGenerator<string> {
  const configured = process.env.LLM_MODEL?.trim();
  const candidates = Array.from(
    new Set([...(configured ? [configured] : []), ...GROQ_FALLBACK_MODELS])
  );

  let lastError: unknown;
  for (const model of candidates) {
    let streamed = false;
    try {
      for await (const chunk of streamOpenAiCompatible(
        'https://api.groq.com/openai/v1',
        apiKey,
        model,
        query,
        context,
        history,
        language
      )) {
        streamed = true;
        yield chunk;
      }
      return;
    } catch (err) {
      if (streamed) throw err;
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('400') || msg.includes('404') || msg.includes('model')) {
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All Groq models failed');
}

export async function* streamAnswer(
  query: string,
  context: string,
  history: StoredMessage[],
  language: SupportedLanguage = 'en'
): AsyncGenerator<string> {
  const provider = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (provider === 'groq' && groqKey) {
    yield* streamGroqWithFallback(groqKey, query, context, history, language);
    return;
  }

  if (provider === 'openai' && openaiKey) {
    const model = process.env.LLM_MODEL || 'gpt-4o-mini';
    yield* streamOpenAiCompatible(
      'https://api.openai.com/v1',
      openaiKey,
      model,
      query,
      context,
      history,
      language
    );
    return;
  }

  if (provider === 'gemini' && geminiKey) {
    yield* streamGemini(query, context, history, language);
    return;
  }

  if (geminiKey) {
    yield* streamGemini(query, context, history, language);
    return;
  }

  if (groqKey) {
    yield* streamGroqWithFallback(groqKey, query, context, history, language);
    return;
  }

  if (openaiKey) {
    const model = process.env.LLM_MODEL || 'gpt-4o-mini';
    yield* streamOpenAiCompatible(
      'https://api.openai.com/v1',
      openaiKey,
      model,
      query,
      context,
      history,
      language
    );
    return;
  }

  throw new Error('The AI service is not configured. Please contact support.');
}
