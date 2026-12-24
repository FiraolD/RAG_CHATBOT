import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cacheGetJson,
  cacheInvalidateNamespace,
  cacheSetJson,
  checkDistributedRateLimit,
  initRedisIfConfigured,
  resetCacheStatsForTest,
} from '../server/cacheAndRateLimit.ts';
import {
  getCircuitBreakerSnapshot,
  isProviderCircuitOpen,
  recordProviderFailure,
  recordProviderSuccess,
  resetCircuitsForTest,
} from '../server/observability.ts';
import { calculateQuote, FLOWS } from '../server/quoteEngine.ts';
import { shouldUseSsl } from '../src/db/index.ts';

test('cacheGetJson / cacheSetJson / cacheInvalidateNamespace maintain versioned coherence', async () => {
  resetCacheStatsForTest();
  await cacheSetJson('rag', 'motor:en', { hits: 3 }, 60);
  const hit = await cacheGetJson<{ hits: number }>('rag', 'motor:en');
  assert.deepEqual(hit, { hits: 3 });

  await cacheInvalidateNamespace('rag');
  const afterInvalidate = await cacheGetJson<{ hits: number }>('rag', 'motor:en');
  assert.equal(afterInvalidate, null);
});

test('checkDistributedRateLimit enforces configured per-minute quota via memory fallback', async () => {
  const key = `test-rl-${Date.now()}`;
  const first = await checkDistributedRateLimit(key, 2);
  const second = await checkDistributedRateLimit(key, 2);
  const third = await checkDistributedRateLimit(key, 2);

  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfter >= 1);
});

test('LLM circuit breaker opens after 3 failures and recovers after cooldown or success', () => {
  resetCircuitsForTest();
  const baseTime = 1_700_000_000_000;

  assert.equal(isProviderCircuitOpen('gemini', baseTime), false);
  recordProviderFailure('gemini', '503 upstream', baseTime + 100);
  recordProviderFailure('gemini', '503 upstream', baseTime + 200);
  assert.equal(isProviderCircuitOpen('gemini', baseTime + 250), false);

  recordProviderFailure('gemini', '503 upstream', baseTime + 300);
  assert.equal(isProviderCircuitOpen('gemini', baseTime + 1000), true);
  assert.equal(getCircuitBreakerSnapshot(baseTime + 1000).gemini.state, 'open');

  // Cooldown elapsed (45s) allows half-open probe
  assert.equal(isProviderCircuitOpen('gemini', baseTime + 300 + 46_000), false);

  recordProviderSuccess('gemini');
  assert.equal(getCircuitBreakerSnapshot(baseTime + 50_000).gemini.state, 'closed');
});

test('calculateQuote produces deterministic ETB monthly and annual quotes across all 5 products', () => {
  const samples: Array<{ flowId: string; answers: Record<string, string> }> = [
    {
      flowId: 'motor',
      answers: {
        coverage_type: 'Comprehensive',
        vehicle_age: '3-7 years',
        vehicle_value: '1200000',
        usage: 'Private',
      },
    },
    {
      flowId: 'life',
      answers: {
        age_group: '31-45',
        sum_assured: '1000000',
        term: '10 years',
        smoker: 'No',
      },
    },
    {
      flowId: 'health',
      answers: {
        age_group: '31-45',
        family_size: '3-4 (Family)',
        coverage_level: 'Standard',
      },
    },
    {
      flowId: 'property',
      answers: {
        property_type: 'House',
        property_value: '4000000',
        location: 'Addis Ababa',
      },
    },
    {
      flowId: 'travel',
      answers: {
        destination: 'International',
        duration: '8-30 days',
        travelers: '2',
      },
    },
  ];

  for (const sample of samples) {
    assert.ok(FLOWS[sample.flowId], `Missing flow ${sample.flowId}`);
    const quote = calculateQuote(sample.flowId, sample.answers, 'en');
    assert.equal(quote.currency, 'ETB');
    assert.ok(quote.premium_annual > 0);
    assert.ok(quote.premium_monthly > 0);
    assert.ok(quote.premium_annual >= quote.premium_monthly);
  }
});

test('shouldUseSsl disables SSL on Unix sockets and respects SQL_SSL on TCP hosts', () => {
  assert.equal(shouldUseSsl('/app/cloudsql/project:region:instance', 'true'), false);
  assert.equal(shouldUseSsl('/var/run/postgresql', 'true'), false);
  assert.equal(shouldUseSsl('db.example.com', 'true'), true);
  assert.equal(shouldUseSsl('db.example.com', 'false'), false);
  assert.equal(shouldUseSsl('db.example.com', undefined), false);
});

test('initRedisIfConfigured fails fast without crashing when Redis is unreachable', async () => {
  const prevUrl = process.env.REDIS_URL;
  process.env.REDIS_URL = 'redis://127.0.0.1:6399';
  const startedAt = Date.now();
  try {
    const connected = await initRedisIfConfigured();
    assert.equal(connected, false);
    assert.ok(Date.now() - startedAt < 2500, 'Redis startup fallback should fail fast');
  } finally {
    if (prevUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevUrl;
  }
});
