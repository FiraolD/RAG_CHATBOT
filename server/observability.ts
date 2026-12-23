import { getCacheAndRateStatus } from './cacheAndRateLimit.ts';
import { redactPii } from './security.ts';

export type LogLevel = 'info' | 'warn' | 'error';

export function logStructured(
  level: LogLevel,
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const sanitized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    sanitized[k] = typeof v === 'string' ? redactPii(v) : v;
  }

  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitized,
  });

  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else if (process.env.STRUCTURED_LOGS === 'true') {
    console.info(line);
  }
}

// ------------------------------------------------------------
// Request, Latency, RAG & Provider Telemetry
// ------------------------------------------------------------
const MAX_LATENCY_SAMPLES = 500;
const latencySamples: number[] = [];

const telemetry = {
  requestsTotal: 0,
  status2xx: 0,
  status4xx: 0,
  status429: 0,
  status5xx: 0,
  uploadRejected: 0,
  chatTurnsTotal: 0,
  ragConfidence: { high: 0, medium: 0, low: 0 },
  llmSuccess: { gemini: 0, groq: 0, openai: 0 },
  llmFailure: { gemini: 0, groq: 0, openai: 0 },
};

export function recordHttpMetric(statusCode: number, durationMs: number): void {
  telemetry.requestsTotal++;
  if (statusCode >= 500) telemetry.status5xx++;
  else if (statusCode === 429) {
    telemetry.status4xx++;
    telemetry.status429++;
  } else if (statusCode >= 400) telemetry.status4xx++;
  else telemetry.status2xx++;

  const clamped = Math.max(0, Math.round(durationMs));
  latencySamples.push(clamped);
  if (latencySamples.length > MAX_LATENCY_SAMPLES) {
    latencySamples.shift();
  }
}

export function recordUploadRejected(): void {
  telemetry.uploadRejected++;
}

export function recordChatMetric(confidence: 'high' | 'medium' | 'low'): void {
  telemetry.chatTurnsTotal++;
  telemetry.ragConfidence[confidence] = (telemetry.ragConfidence[confidence] || 0) + 1;
}

// ------------------------------------------------------------
// Per-Provider LLM Circuit Breaker
// ------------------------------------------------------------
export type LlmProviderKey = 'gemini' | 'groq' | 'openai';

interface CircuitState {
  consecutiveFailures: number;
  openedAt: number | null;
  lastError: string;
}

const FAILURE_THRESHOLD = 3;
const OPEN_DURATION_MS = 45_000;

const circuits: Record<LlmProviderKey, CircuitState> = {
  gemini: { consecutiveFailures: 0, openedAt: null, lastError: '' },
  groq: { consecutiveFailures: 0, openedAt: null, lastError: '' },
  openai: { consecutiveFailures: 0, openedAt: null, lastError: '' },
};

export function isProviderCircuitOpen(provider: LlmProviderKey, now = Date.now()): boolean {
  const c = circuits[provider];
  if (c.openedAt === null) return false;
  if (now - c.openedAt >= OPEN_DURATION_MS) {
    // Half-open probe allowed once cooldown expires
    c.openedAt = null;
    c.consecutiveFailures = Math.max(0, FAILURE_THRESHOLD - 1);
    return false;
  }
  return true;
}

export function recordProviderSuccess(provider: LlmProviderKey): void {
  telemetry.llmSuccess[provider]++;
  circuits[provider].consecutiveFailures = 0;
  circuits[provider].openedAt = null;
  circuits[provider].lastError = '';
}

export function recordProviderFailure(
  provider: LlmProviderKey,
  errMsg: string,
  now = Date.now()
): void {
  telemetry.llmFailure[provider]++;
  const c = circuits[provider];
  c.consecutiveFailures++;
  c.lastError = redactPii(errMsg).slice(0, 180);
  if (c.consecutiveFailures >= FAILURE_THRESHOLD) {
    c.openedAt = now;
    logStructured('warn', 'llm_circuit_opened', {
      provider,
      consecutiveFailures: c.consecutiveFailures,
      error: c.lastError,
    });
  }
}

export function resetCircuitsForTest(): void {
  (['gemini', 'groq', 'openai'] as LlmProviderKey[]).forEach((p) => {
    circuits[p] = { consecutiveFailures: 0, openedAt: null, lastError: '' };
  });
}

export function getCircuitBreakerSnapshot(now = Date.now()) {
  const out: Record<
    LlmProviderKey,
    { state: 'closed' | 'open'; consecutiveFailures: number; cooldownRemainingSec: number; lastError: string }
  > = {
    gemini: { state: 'closed', consecutiveFailures: 0, cooldownRemainingSec: 0, lastError: '' },
    groq: { state: 'closed', consecutiveFailures: 0, cooldownRemainingSec: 0, lastError: '' },
    openai: { state: 'closed', consecutiveFailures: 0, cooldownRemainingSec: 0, lastError: '' },
  };

  (['gemini', 'groq', 'openai'] as LlmProviderKey[]).forEach((p) => {
    const c = circuits[p];
    const open = c.openedAt !== null && now - c.openedAt < OPEN_DURATION_MS;
    out[p] = {
      state: open ? 'open' : 'closed',
      consecutiveFailures: c.consecutiveFailures,
      cooldownRemainingSec: open && c.openedAt ? Math.ceil((OPEN_DURATION_MS - (now - c.openedAt)) / 1000) : 0,
      lastError: c.lastError,
    };
  });
  return out;
}

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function getObservabilitySnapshot() {
  const sorted = [...latencySamples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const cacheStatus = getCacheAndRateStatus();

  return {
    requests: {
      total: telemetry.requestsTotal,
      status2xx: telemetry.status2xx,
      status4xx: telemetry.status4xx,
      status429: telemetry.status429,
      status5xx: telemetry.status5xx,
      uploadRejected: telemetry.uploadRejected,
    },
    latencyMs: {
      samples: sorted.length,
      avg: sorted.length > 0 ? Math.round(sum / sorted.length) : 0,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
    },
    chat: {
      turnsTotal: telemetry.chatTurnsTotal,
      ragConfidence: { ...telemetry.ragConfidence },
    },
    llm: {
      success: { ...telemetry.llmSuccess },
      failure: { ...telemetry.llmFailure },
      circuits: getCircuitBreakerSnapshot(),
    },
    cache: cacheStatus,
  };
}

export function renderPrometheusMetrics(): string {
  const snap = getObservabilitySnapshot();
  const lines = [
    '# HELP awash_http_requests_total Total HTTP requests handled by status class.',
    '# TYPE awash_http_requests_total counter',
    `awash_http_requests_total{class="2xx"} ${snap.requests.status2xx}`,
    `awash_http_requests_total{class="4xx"} ${snap.requests.status4xx}`,
    `awash_http_requests_total{class="429"} ${snap.requests.status429}`,
    `awash_http_requests_total{class="5xx"} ${snap.requests.status5xx}`,
    '# HELP awash_http_latency_ms HTTP request latency percentiles in milliseconds.',
    '# TYPE awash_http_latency_ms gauge',
    `awash_http_latency_ms{quantile="0.5"} ${snap.latencyMs.p50}`,
    `awash_http_latency_ms{quantile="0.95"} ${snap.latencyMs.p95}`,
    '# HELP awash_chat_turns_total Total chat completions by RAG confidence.',
    '# TYPE awash_chat_turns_total counter',
    `awash_chat_turns_total{confidence="high"} ${snap.chat.ragConfidence.high}`,
    `awash_chat_turns_total{confidence="medium"} ${snap.chat.ragConfidence.medium}`,
    `awash_chat_turns_total{confidence="low"} ${snap.chat.ragConfidence.low}`,
    '# HELP awash_cache_hits_total Cache hit/miss totals.',
    '# TYPE awash_cache_hits_total counter',
    `awash_cache_hits_total{result="hit"} ${snap.cache.cacheHits}`,
    `awash_cache_hits_total{result="miss"} ${snap.cache.cacheMisses}`,
    '# HELP awash_process_uptime_seconds Node process uptime in seconds.',
    '# TYPE awash_process_uptime_seconds gauge',
    `awash_process_uptime_seconds ${Math.round(process.uptime())}`,
  ];
  return `${lines.join('\n')}\n`;
}
