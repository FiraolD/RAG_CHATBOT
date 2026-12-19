export interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export interface FeedbackEntry {
  session_id: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
}

const MAX_SESSIONS = 500;
const MAX_MESSAGES_PER_SESSION = 60;
const MAX_FEEDBACK_ENTRIES = 500;

const conversations = new Map<string, StoredMessage[]>();
const feedbacks: FeedbackEntry[] = [];

// Sliding-window rate limiter keyed by ip:apiKey
const WINDOW_MS = 60_000;
const MAX_RATE_KEYS = 2000;
const rateHits = new Map<string, number[]>();

function pruneRateLimiter(now: number): void {
  if (rateHits.size <= MAX_RATE_KEYS) return;
  for (const [k, hits] of rateHits.entries()) {
    if (hits.length === 0 || now - hits[hits.length - 1] >= WINDOW_MS) {
      rateHits.delete(k);
    }
  }
}

export function checkRateLimit(
  key: string,
  limit: number
): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  pruneRateLimiter(now);

  const hits = rateHits.get(key) || [];
  while (hits.length > 0 && now - hits[0] >= WINDOW_MS) {
    hits.shift();
  }
  if (hits.length >= limit) {
    const retryAfter = Math.max(1, Math.ceil((WINDOW_MS - (now - hits[0])) / 1000));
    rateHits.set(key, hits);
    return { allowed: false, retryAfter };
  }
  hits.push(now);
  rateHits.set(key, hits);
  return { allowed: true, retryAfter: 0 };
}

export function getHistory(sessionId: string, limit = 6): StoredMessage[] {
  const msgs = conversations.get(sessionId) || [];
  if (msgs.length <= limit) return [...msgs];
  return msgs.slice(msgs.length - limit);
}

export function saveConversation(
  sessionId: string,
  userMessage: string,
  botResponse: string
): void {
  const now = new Date().toISOString();
  const existing = conversations.get(sessionId) || [];
  // Touch LRU position
  conversations.delete(sessionId);

  existing.push(
    { role: 'user', content: userMessage, created_at: now },
    { role: 'assistant', content: botResponse, created_at: now }
  );

  if (existing.length > MAX_MESSAGES_PER_SESSION) {
    existing.splice(0, existing.length - MAX_MESSAGES_PER_SESSION);
  }

  conversations.set(sessionId, existing);

  while (conversations.size > MAX_SESSIONS) {
    const oldest = conversations.keys().next().value;
    if (oldest) conversations.delete(oldest);
    else break;
  }
}

export function saveFeedback(
  sessionId: string | null,
  rating: number,
  comment: string | null
): void {
  feedbacks.push({
    session_id: sessionId,
    rating,
    comment,
    created_at: new Date().toISOString(),
  });
  if (feedbacks.length > MAX_FEEDBACK_ENTRIES) {
    feedbacks.shift();
  }
}
