import axios from 'axios';
import config, { getWebClientToken } from '../config';

/**
 * Normalized API error carrying the backend's typed contract:
 * {error_code, detail} plus the HTTP status and Retry-After (for 429).
 */
export class ApiError extends Error {
  constructor({ status, code, detail, retryAfter }) {
    super(detail || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.retryAfter = retryAfter;
  }

  get isRateLimited() {
    return this.status === 429;
  }

  get isUnavailable() {
    return this.status === 503;
  }
}

const api = axios.create({
  baseURL: config.api.baseUrl,
  headers: {
    'Content-Type': 'application/json',
    ...(config.api.key ? { 'X-API-Key': config.api.key } : {}),
  },
});

api.interceptors.request.use((reqConfig) => {
  const webToken = getWebClientToken();
  if (webToken && !reqConfig.headers['X-Web-Token']) {
    reqConfig.headers['X-Web-Token'] = webToken;
  }
  return reqConfig;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status || 0;
    const body = error.response?.data;
    throw new ApiError({
      status,
      code: body?.error_code || (status === 0 ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR'),
      detail: typeof body?.detail === 'string' ? body.detail : error.message,
      retryAfter: Number(error.response?.headers?.['retry-after']) || null,
    });
  }
);

async function parseJsonResponse(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      code: body?.error_code || 'API_ERROR',
      detail: typeof body?.detail === 'string' ? body.detail : `Request failed (${response.status})`,
      retryAfter: Number(response.headers.get('Retry-After')) || null,
    });
  }
  return body;
}

/**
 * Parse a single SSE `data: {...}` line into a typed event object.
 * Returns null for keep-alives or malformed lines.
 */
function parseSseLine(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return null;
  try {
    return JSON.parse(trimmed.slice(5).trim());
  } catch {
    return null;
  }
}

export const chatAPI = {
  /** Non-streaming chat (fallback path). */
  send: async (message, sessionId = null, language = 'en') => {
    const response = await api.post('/chat', {
      message,
      language,
      ...(sessionId ? { session_id: sessionId } : {}),
    });
    return response.data;
  },

  /**
   * Streaming chat over SSE using fetch + ReadableStream.
   */
  stream: async (message, sessionId, handlers = {}, { signal, language = 'en' } = {}) => {
    const { onStart, onSources, onToken, onEnd, onError, onAbort } = handlers;

    let response;
    try {
      response = await fetch(`${config.api.baseUrl}/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.api.key ? { 'X-API-Key': config.api.key } : {}),
          ...(getWebClientToken() ? { 'X-Web-Token': getWebClientToken() } : {}),
        },
        body: JSON.stringify({
          message,
          language,
          ...(sessionId ? { session_id: sessionId } : {}),
        }),
        signal,
      });
    } catch (error) {
      if (error?.name === 'AbortError') {
        onAbort?.();
        return;
      }
      onError?.(new ApiError({ status: 0, code: 'NETWORK_ERROR', detail: error.message }));
      return;
    }

    if (!response.ok || !response.body) {
      let detail = `Request failed with status ${response.status}`;
      let code = response.status === 429 ? 'RATE_LIMIT_ERROR' : 'STREAM_ERROR';
      try {
        const body = await response.json();
        if (body?.detail && typeof body.detail === 'string') detail = body.detail;
        if (body?.error_code) code = body.error_code;
      } catch {
        /* not JSON; keep defaults */
      }
      onError?.(
        new ApiError({
          status: response.status,
          code,
          detail,
          retryAfter: Number(response.headers.get('Retry-After')) || null,
        })
      );
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let ended = false;
    let errored = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const event = parseSseLine(line);
          if (!event) continue;

          switch (event.type) {
            case 'start':
              onStart?.(event.session_id);
              break;
            case 'sources':
              onSources?.(event.sources || [], {
                branches: Array.isArray(event.branches) ? event.branches : [],
              });
              break;
            case 'token':
              onToken?.(event.content || '');
              break;
            case 'end':
              ended = true;
              onEnd?.();
              break;
            case 'error':
              errored = true;
              onError?.(
                new ApiError({
                  status: 503,
                  code: 'SERVICE_UNAVAILABLE',
                  detail: event.error || 'Service temporarily unavailable',
                })
              );
              break;
            default:
              break;
          }
        }
      }
      if (!ended && !errored) onEnd?.();
    } catch (error) {
      if (error?.name === 'AbortError') {
        onAbort?.();
        return;
      }
      onError?.(new ApiError({ status: 0, code: 'NETWORK_ERROR', detail: error.message }));
    }
  },

  /** Conversation history & management. */
  conversations: {
    list: async () => {
      const response = await api.get('/conversations');
      return response.data;
    },
    history: async (sessionId) => {
      const response = await api.get(`/conversations/${sessionId}/history`);
      return response.data;
    },
    delete: async (sessionId) => {
      const response = await api.delete(`/conversations/${sessionId}`);
      return response.data;
    },
  },

  /** Document & File Analysis endpoints. */
  documents: {
    list: async () => {
      const response = await api.get('/documents');
      return response.data;
    },
    analyze: async (file, prompt = '', language = 'en') => {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('language', language);
      if (prompt?.trim()) {
        formData.append('prompt', prompt.trim());
      }
      const res = await fetch(`${config.api.baseUrl}/documents/analyze`, {
        method: 'POST',
        headers: {
          ...(config.api.key ? { 'X-API-Key': config.api.key } : {}),
          ...(getWebClientToken() ? { 'X-Web-Token': getWebClientToken() } : {}),
        },
        body: formData,
      });
      return parseJsonResponse(res);
    },
    ask: async (docId, question, language = 'en') => {
      const response = await api.post('/documents/ask', { docId, question, language });
      return response.data;
    },
  },

  /** Persist user feedback (rating 1-5). */
  feedback: async ({ sessionId, rating, comment }) => {
    const response = await api.post('/feedback', {
      ...(sessionId ? { session_id: sessionId } : {}),
      rating,
      ...(comment ? { comment } : {}),
    });
    return response.data;
  },

  /** Product catalog for suggestions. */
  insuranceTypes: async () => {
    const response = await api.get('/insurance-types');
    return response.data;
  },

  /** Quote engine: start a flow and calculate premiums. */
  quote: {
    start: async (flowId, language = 'en') => {
      const response = await api.post('/quote/start', { flow_id: flowId, language });
      return response.data;
    },
    calculate: async (flowId, answers, language = 'en') => {
      const response = await api.post('/quote/calculate', {
        flow_id: flowId,
        answers,
        language,
      });
      return response.data;
    },
  },

  /** Runtime public portal configuration controlled from /admin. */
  publicConfig: async () => {
    const response = await api.get('/public/config');
    return response.data;
  },

  /** Official Awash Insurance branch locations & branch manager directory. */
  branches: {
    list: async (params = {}) => {
      const response = await api.get('/branches', { params });
      return response.data;
    },
  },
};

export default api;

