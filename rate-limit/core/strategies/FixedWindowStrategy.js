/**
 * Fixed Window Strategy
 *
 * How it works:
 *   - Time is divided into fixed buckets (e.g., every 60 seconds).
 *   - A counter tracks requests per bucket per key.
 *   - Counter resets at the start of each new window.
 *
 * Pros:
 *   ✅ Simplest algorithm — easy to reason about
 *   ✅ Minimal storage (1 counter per key)
 *   ✅ Fast: 1-2 Redis operations
 *
 * Cons:
 *   ⚠️  "Boundary burst" problem: a user can send 2× the limit by sending
 *       100 requests at the end of window 1 and 100 more at the start of window 2.
 *       Both windows allow 100, but the user effectively sent 200 in ~1 second.
 *   → Use Sliding Window if boundary bursts are a concern for your use case.
 *
 * Best for: Internal APIs, non-critical endpoints, background jobs, admin panels.
 *
 * Redis key format: rl:fw:{identifier}:{windowStart}
 * Example:          rl:fw:192.168.1.1:1700000060
 */

const RateLimiter = require("../RateLimiter");
const { logRateLimitAllow, logRateLimitBlock } = require("../../../cache/logging/CacheLogger");

class FixedWindowStrategy extends RateLimiter {
  /**
   * @param {import('../../stores/RedisStore')|import('../../stores/MemoryStore')} store
   */
  constructor(store) {
    super(store);
  }

  /**
   * Check and increment the fixed window counter.
   * @param {string} key
   * @param {{ limit: number, window: number }} config
   * @returns {Promise<import('../RateLimiter').RateLimitResult>}
   */
  async check(key, config) {
    const { limit, window: windowSeconds } = config;

    // Slot the current time into the current window bucket
    const windowStart = Math.floor(Date.now() / 1000 / windowSeconds) * windowSeconds;
    const windowKey = `${key}:${windowStart}`;

    const { count, ttl } = await this.store.fixedWindowIncrement(
      windowKey,
      windowSeconds
    );

    const remaining = Math.max(0, limit - count);
    const allowed = count <= limit;
    // resetAt = start of next window
    const resetAt = new Date((windowStart + windowSeconds) * 1000);

    if (allowed) {
      logRateLimitAllow({ strategy: "fixed-window", key, remaining, limit });
    } else {
      logRateLimitBlock({ strategy: "fixed-window", key, count, limit, retryAfter: ttl });
    }

    return {
      allowed,
      count,
      remaining,
      limit,
      retryAfter: allowed ? 0 : ttl,
      resetAt,
    };
  }
}

module.exports = FixedWindowStrategy;
