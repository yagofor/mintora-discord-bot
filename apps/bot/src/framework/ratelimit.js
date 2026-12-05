/**
 * In-memory token bucket per user. Interactions of one user in one guild
 * always reach the same shard, so a per-process bucket is effective.
 */
const buckets = new Map();

export function consume(userId, { capacity = 8, refillPerSecond = 0.8 } = {}) {
  const now = Date.now();
  let bucket = buckets.get(userId);
  if (!bucket) {
    bucket = { tokens: capacity, updatedAt: now };
    buckets.set(userId, bucket);
  }
  const elapsed = (now - bucket.updatedAt) / 1000;
  bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillPerSecond);
  bucket.updatedAt = now;
  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return { allowed: true, retryAt: null };
  }
  const waitSeconds = (1 - bucket.tokens) / refillPerSecond;
  return { allowed: false, retryAt: new Date(now + waitSeconds * 1000) };
}

const sweeper = setInterval(() => {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [key, bucket] of buckets) if (bucket.updatedAt < cutoff) buckets.delete(key);
}, 60_000);
sweeper.unref?.();
