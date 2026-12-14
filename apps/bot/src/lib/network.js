/**
 * Transient network failures between the host and Discord (connection reset,
 * timeouts, DNS hiccups). They must never take the bot down: the process
 * waits and tries again instead of exiting into a systemd crash loop.
 */
const NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);

export function isNetworkError(error) {
  if (!error) return false;
  if (NETWORK_CODES.has(error.code) || NETWORK_CODES.has(error.cause?.code)) return true;
  return /fetch failed|socket hang up|ECONNRESET|ETIMEDOUT/i.test(String(error.message ?? ''));
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Exponential backoff: 5 s, 10 s, 20 s… capped at `max`. */
export const backoff = (attempt, { base = 5_000, max = 120_000 } = {}) =>
  Math.min(max, base * 2 ** Math.max(0, attempt));

/**
 * Runs `fn` until it succeeds, waiting longer after each transient network
 * failure. Any other error is rethrown at once.
 */
export async function retryOnNetwork(fn, { log, what = 'request', base, max } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!isNetworkError(error)) throw error;
      const wait = backoff(attempt, { base, max });
      log?.warn({ err: error, attempt: attempt + 1, retryInMs: wait }, `${what} failed (network) — retrying`);
      await sleep(wait);
    }
  }
}
