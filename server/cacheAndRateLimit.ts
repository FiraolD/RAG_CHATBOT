import crypto from 'node:crypto';
import { createClient, type RedisClientType } from 'redis';
import { checkRateLimit as checkLocalRateLimit } from './store.ts';

interface MemoryCacheEntry {
  value: string;
  expiresAt: number;
}

const MAX_MEMORY_CACHE_ENTRIES = 300;
const memoryCache = new Map<string, MemoryCacheEntry>();
const namespaceVersions = new Map<string, number>();

let redisClient: RedisClientType | null = null;
let redisConnected = false;
let redisInitAttempted = false;

let cacheHits = 0;
let cacheMisses = 0;

function getNamespaceVersion(namespace: string): number {
  return namespaceVersions.get(namespace) || 1;
}

function makeVersionedKey(namespace: string, key: string): string {
  const version = getNamespaceVersion(namespace);
  const digest = crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
  return `awash:${namespace}:v${version}:${digest}`;
}

export async function initRedisIfConfigured(): Promise<boolean> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return false;
  if (redisInitAttempted && redisClient) return redisConnected;

  redisInitAttempted = true;
  let hasConnectedOnce = false;
  let degradationLogged = false;
  let client: ReturnType<typeof createClient> | null = null;
  try {
    client = createClient({
      url,
      socket: {
        connectTimeout: 1500,
        reconnectStrategy: (retries) => {
          if (!hasConnectedOnce || retries > 5) return false;
          return Math.min(retries * 300, 2000);
        },
      },
    });

    client.on('ready', () => {
      hasConnectedOnce = true;
      degradationLogged = false;
      redisConnected = true;
    });
    client.on('end', () => {
      redisConnected = false;
    });
    client.on('error', (err) => {
      redisConnected = false;
      if (hasConnectedOnce && !degradationLogged) {
        degradationLogged = true;
        console.warn('Redis connection degraded (using in-memory fallback):', err.message);
      }
    });

    await client.connect();
    redisClient = client as RedisClientType;
    redisConnected = true;
    return true;
  } catch (err) {
    redisConnected = false;
    if (client) {
      try {
        if (client.isOpen) {
          client.destroy();
        }
      } catch {
        // Ignore cleanup errors on failed startup connection
      }
      client.removeAllListeners();
    }
    redisClient = null;
    console.info(
      'Redis unavailable on startup (using in-memory fallback):',
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

export async function pingRedis(): Promise<boolean> {
  if (!redisClient || !redisConnected) return false;
  try {
    const pong = await redisClient.ping();
    return pong === 'PONG';
  } catch {
    redisConnected = false;
    return false;
  }
}

export async function checkDistributedRateLimit(
  key: string,
  limit: number
): Promise<{ allowed: boolean; retryAfter: number; backend: 'redis' | 'memory' }> {
  if (redisClient && redisConnected) {
    try {
      const windowBucket = Math.floor(Date.now() / 60_000);
      const redisKey = `awash:rl:${windowBucket}:${crypto
        .createHash('sha256')
        .update(key)
        .digest('hex')
        .slice(0, 24)}`;

      const count = await redisClient.incr(redisKey);
      if (count === 1) {
        await redisClient.expire(redisKey, 65);
      }
      if (count > limit) {
        const ttl = await redisClient.ttl(redisKey);
        return {
          allowed: false,
          retryAfter: Math.max(1, ttl > 0 ? ttl : 60),
          backend: 'redis',
        };
      }
      return { allowed: true, retryAfter: 0, backend: 'redis' };
    } catch {
      redisConnected = false;
    }
  }

  const local = checkLocalRateLimit(key, limit);
  return { ...local, backend: 'memory' };
}

export async function cacheGetJson<T>(namespace: string, key: string): Promise<T | null> {
  const fullKey = makeVersionedKey(namespace, key);

  if (redisClient && redisConnected) {
    try {
      const raw = await redisClient.get(fullKey);
      if (typeof raw === 'string' && raw.length > 0) {
        cacheHits++;
        return JSON.parse(raw) as T;
      }
    } catch {
      redisConnected = false;
    }
  }

  const entry = memoryCache.get(fullKey);
  if (entry) {
    if (entry.expiresAt > Date.now()) {
      // Touch LRU
      memoryCache.delete(fullKey);
      memoryCache.set(fullKey, entry);
      cacheHits++;
      return JSON.parse(entry.value) as T;
    }
    memoryCache.delete(fullKey);
  }

  cacheMisses++;
  return null;
}

export async function cacheSetJson(
  namespace: string,
  key: string,
  value: unknown,
  ttlSeconds = 120
): Promise<void> {
  const serialized = JSON.stringify(value);
  const fullKey = makeVersionedKey(namespace, key);

  if (redisClient && redisConnected) {
    try {
      await redisClient.setEx(fullKey, Math.max(5, ttlSeconds), serialized);
    } catch {
      redisConnected = false;
    }
  }

  memoryCache.delete(fullKey);
  memoryCache.set(fullKey, {
    value: serialized,
    expiresAt: Date.now() + Math.max(5, ttlSeconds) * 1000,
  });

  while (memoryCache.size > MAX_MEMORY_CACHE_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
    else break;
  }
}

export async function cacheInvalidateNamespace(namespace: string): Promise<void> {
  const nextVersion = getNamespaceVersion(namespace) + 1;
  namespaceVersions.set(namespace, nextVersion);

  const prefix = `awash:${namespace}:v${nextVersion - 1}:`;
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }

  if (redisClient && redisConnected) {
    try {
      await redisClient.set(`awash:nsver:${namespace}`, String(nextVersion));
    } catch {
      // Version bump locally protects single instance; TTL bounds stale keys
    }
  }
}

export function resetCacheStatsForTest(): void {
  cacheHits = 0;
  cacheMisses = 0;
  memoryCache.clear();
  namespaceVersions.clear();
}

export function getCacheAndRateStatus() {
  const total = cacheHits + cacheMisses;
  return {
    redisConfigured: Boolean(process.env.REDIS_URL?.trim()),
    redisConnected,
    cacheHits,
    cacheMisses,
    hitRatePct: total > 0 ? Math.round((cacheHits / total) * 1000) / 10 : 0,
    memoryEntries: memoryCache.size,
  };
}
