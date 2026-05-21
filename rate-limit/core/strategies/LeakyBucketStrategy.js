/**
 * Leaky Bucket Strategy
 *
 * How it works:
 *   - Requests enter a queue (bucket) that has a fixed capacity.
 *   - The queue drains (leaks) at a constant rate: limit / window requests/second.
 *   - If a request arrives and the queue has space → ALLOW (enqueue).
 *   - If the queue is full → BLOCK immediately (no waiting).
 *
 * Pros:
 *   ✅ Strict, smooth output rate — no sudden bursts pass through
 *   ✅ Natural model for job queues and webhook delivery pipelines
 *   ✅ Predictable behavior — downstream always receives at steady rate
 *
 * Cons:
 *   ⚠️  No burst tolerance — even a momentary spike is blocked if queue fills
 *   ⚠️  Slightly higher latency perception vs token bucket (queue fills, not tokens)
 *   → Use Token Bucket if some bursting is acceptable.
 *
 * Best for: Background job dispatching, webhook senders, export/print queues,
 *           any pipeline where a steady processing rate matters more than burst.
 *
 * Config mapping:
 *   limit  → bucket capacity (max queue depth = max concurrent pending requests)
 *   window → used to compute leakRate = limit / window (drains per second)
 *            e.g., limit: 60, window: 60 → 1 drain/second, queue holds up to 60
 *
 * Redis key format: rl:lb:{identifier}  (hash: queueSize, lastDrain)
 * Example:          rl:lb:192.168.1.1
 */

const RateLimiter = require("../RateLimiter");
const { logRateLimitAllow, logRateLimitBlock } = require("../../../cache/logging/CacheLogger");

class LeakyBucketStrategy extends RateLimiter {
  /**
   * @param {import('../../stores/RedisStore')|import('../../stores/MemoryStore')} store
   */
  constructor(store) {
    super(store);
  }

  /**
   * Attempt to enqueue a request into the leaky bucket.
   * @param {string} key
   * @param {{ limit: number, window: number }} config
   * @returns {Promise<import('../RateLimiter').RateLimitResult>}
   */
  async check(key, config) {
    const { limit, window: windowSeconds } = config;

    // Leak rate: how many requests drain per second at steady state
    // e.g., limit=100, window=60 → ~1.67 drains/second
    const leakRate = limit / windowSeconds;

    const { allowed, queueSize } = await this.store.leakyBucketQueue(
      key,
      limit,      // capacity = limit
      leakRate,
      windowSeconds
    );

    const remaining = Math.max(0, limit - queueSize);

    // retryAfter: time until one slot drains (1 / leakRate seconds)
    const retryAfter = allowed ? 0 : Math.ceil(1 / leakRate);

    // Approximate reset: when the queue will be fully empty at current drain rate
    const resetAt = new Date(
      Date.now() + Math.ceil(queueSize / leakRate) * 1000
    );

    if (allowed) {
      logRateLimitAllow({ strategy: "leaky-bucket", key, remaining, limit });
    } else {
      logRateLimitBlock({ strategy: "leaky-bucket", key, count: queueSize, limit, retryAfter: Math.ceil(1 / leakRate) });
    }

    return {
      allowed,
      count: queueSize,
      remaining,
      limit,
      retryAfter,
      resetAt,
    };
  }
}

module.exports = LeakyBucketStrategy;
