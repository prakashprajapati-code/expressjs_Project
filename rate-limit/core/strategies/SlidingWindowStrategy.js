/**
 * Sliding Window Strategy  (Default)
 *
 * How it works:
 *   - Instead of fixed time buckets, each request is recorded with its exact timestamp.
 *   - On every request, entries older than `window` seconds are discarded.
 *   - The current count = number of timestamps still within the rolling window.
 *
 * Pros:
 *   ✅ No boundary burst problem — window truly "slides" with time
 *   ✅ Most accurate rate limiting
 *   ✅ Natural smoothing of request distribution
 *
 * Cons:
 *   ⚠️  Slightly more storage per key (sorted set of timestamps vs single counter)
 *   ⚠️  Slightly more Redis work per request (ZADD + ZREMRANGEBYSCORE + ZCARD)
 *       Still O(log N) where N = requests in window — very fast in practice.
 *
 * Best for: Public APIs, login endpoints, payment flows, anything user-facing.
 *           The default choice for most production use cases.
 *
 * Redis key format: rl:sw:{identifier}  (sorted set, score = timestamp ms)
 * Example:          rl:sw:192.168.1.1
 *
 * How the "resetAt" is calculated:
 *   The oldest timestamp in the set + windowMs = when the first entry ages out.
 *   That's when the count drops by 1 and more requests are allowed.
 */

const RateLimiter = require("../RateLimiter");
const { logRateLimitAllow, logRateLimitBlock } = require("../../../cache/logging/CacheLogger");

class SlidingWindowStrategy extends RateLimiter {
  /**
   * @param {import('../../stores/RedisStore')|import('../../stores/MemoryStore')} store
   */
  constructor(store) {
    super(store);
  }

  /**
   * Check and record a request in the sliding window.
   * @param {string} key
   * @param {{ limit: number, window: number }} config
   * @returns {Promise<import('../RateLimiter').RateLimitResult>}
   */
  async check(key, config) {
    const { limit, window: windowSeconds } = config;

    const { count } = await this.store.slidingWindowIncrement(key, windowSeconds);

    const remaining = Math.max(0, limit - count);
    const allowed = count <= limit;

    // The window resets `windowSeconds` from now (approximate — oldest entry ages out first)
    const resetAt = new Date(Date.now() + windowSeconds * 1000);

    if (allowed) {
      logRateLimitAllow({ strategy: "sliding-window", key, remaining, limit });
    } else {
      logRateLimitBlock({ strategy: "sliding-window", key, count, limit, retryAfter: windowSeconds });
    }

    return {
      allowed,
      count,
      remaining,
      limit,
      retryAfter: allowed ? 0 : windowSeconds,
      resetAt,
    };
  }
}

module.exports = SlidingWindowStrategy;
