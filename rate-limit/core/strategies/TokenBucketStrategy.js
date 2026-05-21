/**
 * Token Bucket Strategy
 *
 * How it works:
 *   - Each key gets a "bucket" that holds up to `capacity` tokens.
 *   - Tokens refill at a constant rate (refillRate tokens/second).
 *   - Each request consumes 1 token.
 *   - If bucket is empty, the request is denied.
 *
 * Pros:
 *   ✅ Allows controlled bursts (e.g., 20 quick requests if tokens saved up)
 *   ✅ Smoothest traffic shaping — steady refill rate
 *   ✅ Natural model for APIs that want to allow occasional spikes
 *   ✅ Great for per-user long-term quota enforcement
 *
 * Cons:
 *   ⚠️  More complex than fixed/sliding window
 *   ⚠️  Two fields per key in Redis (tokens + lastRefill timestamp)
 *
 * Best for: External developer APIs, webhook senders, export/download endpoints,
 *           any use case where some bursting is acceptable.
 *
 * Config mapping:
 *   limit  → bucket capacity (max tokens = max burst size)
 *   window → used to compute refillRate = limit / window (tokens per second)
 *            e.g., limit: 60, window: 60 → 1 token/second, burst up to 60
 *
 * Redis key format: rl:tb:{identifier}  (hash: tokens, lastRefill)
 * Example:          rl:tb:user-abc123
 */

const RateLimiter = require("../RateLimiter");
const { logRateLimitAllow, logRateLimitBlock } = require("../../../cache/logging/CacheLogger");

class TokenBucketStrategy extends RateLimiter {
  /**
   * @param {import('../../stores/RedisStore')|import('../../stores/MemoryStore')} store
   */
  constructor(store) {
    super(store);
  }

  /**
   * Attempt to consume a token from the bucket.
   * @param {string} key
   * @param {{ limit: number, window: number }} config
   * @returns {Promise<import('../RateLimiter').RateLimitResult>}
   */
  async check(key, config) {
    const { limit, window: windowSeconds } = config;

    // Derive refill rate: evenly spread `limit` tokens over `window` seconds
    // e.g., limit=100, window=60 → ~1.67 tokens/second
    const refillRate = limit / windowSeconds;

    const { allowed, remaining } = await this.store.tokenBucketConsume(
      key,
      limit,       // capacity = limit
      refillRate,
      windowSeconds
    );

    // Time until next token refills (1 / refillRate seconds)
    const secondsPerToken = 1 / refillRate;
    const retryAfter = allowed ? 0 : Math.ceil(secondsPerToken);

    // Approximate reset: when the bucket would be full again from current remaining
    const tokensNeededForFull = limit - remaining;
    const resetAt = new Date(
      Date.now() + Math.ceil(tokensNeededForFull / refillRate) * 1000
    );

    if (allowed) {
      logRateLimitAllow({ strategy: "token-bucket", key, remaining, limit });
    } else {
      logRateLimitBlock({ strategy: "token-bucket", key, count: limit - remaining, limit, retryAfter: Math.ceil(secondsPerToken) });
    }

    return {
      allowed,
      count: limit - remaining,
      remaining,
      limit,
      retryAfter,
      resetAt,
    };
  }
}

module.exports = TokenBucketStrategy;
