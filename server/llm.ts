import { GoogleGenAI } from '@google/genai';
import type { StoredMessage } from './store.ts';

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

function buildUserPrompt(query: string, context: string): string {
  return `Context from our knowledge base:
${context || 'No specific context found. Use general insurance knowledge.'}

User question: ${query}
Provide a helpful, accurate response based on the context above.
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
  history: StoredMessage[]
): AsyncGenerator<string> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY not configured');
  }

  const turns = history.map((turn) => ({
    type: turn.role === 'user' ? ('user_input' as const) : ('model_output' as const),
    content: [{ type: 'text' as const, text: turn.content }],
  }));

  const input =
    turns.length > 0
      ? [
          ...turns,
          {
            type: 'user_input' as const,
            content: [{ type: 'text' as const, text: buildUserPrompt(query, context) }],
          },
        ]
      : buildUserPrompt(query, context);

  const model = process.env.LLM_MODEL?.startsWith('gemini-')
    ? process.env.LLM_MODEL
    : 'gemini-4-hydrogen';

  const stream = await ai.interactions.create({
    model,
    input,
    system_instruction: SYSTEM_PROMPT,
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
  history: StoredMessage[]
): AsyncGenerator<string> {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: buildUserPrompt(query, context) },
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
      max_tokens: 1024,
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
  history: StoredMessage[]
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
        history
      )) {
        streamed = true;
        yield chunk;
      }
      return;
    } catch (err) {
      if (streamed) throw err;
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Try next fallback model if current model is decommissioned/unavailable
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
  history: StoredMessage[]
): AsyncGenerator<string> {
  const provider = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (provider === 'groq' && groqKey) {
    yield* streamGroqWithFallback(groqKey, query, context, history);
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
      history
    );
    return;
  }

  if (provider === 'gemini' && geminiKey) {
    yield* streamGemini(query, context, history);
    return;
  }

  if (geminiKey) {
    yield* streamGemini(query, context, history);
    return;
  }

  if (groqKey) {
    yield* streamGroqWithFallback(groqKey, query, context, history);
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
      history
    );
    return;
  }

  throw new Error('The AI service is not configured. Please contact support.');
}
