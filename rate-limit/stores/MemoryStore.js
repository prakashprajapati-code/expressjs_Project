/**
 * MemoryStore
 *
 * In-process, RAM-backed rate limit store using the custom ObjectCache
 * (Map-backed, zero external dependencies).
 *
 * When to use:
 *   - Local development (no Redis required)
 *   - Emergency fallback when Redis is temporarily unavailable
 *   - Set RATE_LIMIT_STORE=memory in your .env for dev
 *
 * ⚠️  Important limitations vs RedisStore:
 *   - NOT shared across multiple Node.js processes or servers
 *   - Each server instance maintains independent counters
 *   - Counts reset when the process restarts
 *   - Use Redis in production for distributed/accurate limiting
 *
 * JS is single-threaded, so increment operations here are naturally atomic —
 * no race conditions within a single process.
 */

const { createCache } = require("../../cache/index");
const { defaults } = require("../config/rateLimitConfig");

class MemoryStore {
  constructor() {
    /**
     * ObjectCache instance backed by a plain Map.
     * defaultTTL: 0 → no global expiry; each setKey call passes its own TTL.
     */
    this.cache = createCache(undefined, {
      namespace:  "rate-limit",
      defaultTTL: 0,
    });
    this.keyPrefix = defaults.keyPrefix;
  }

  /**
   * Build a namespaced key.
   */
  buildKey(strategy, identifier) {
    const sanitized = String(identifier).replace(/[^a-zA-Z0-9._@:-]/g, "_");
    return `${this.keyPrefix}:${strategy}:${sanitized}`;
  }

  // ── Fixed Window ────────────────────────────────────────────────────────

  /**
   * Increment the counter for a fixed window.
   * @param {string} identifier
   * @param {number} windowSeconds
   * @returns {Promise<{count: number, ttl: number}>}
   */
  async fixedWindowIncrement(identifier, windowSeconds) {
    const key = this.buildKey("fw", identifier);

    let entry = await this.cache.getKey(key);
    if (!entry) {
      // First request in this window — initialize counter and record window start
      entry = { count: 0, windowStart: Date.now() };
    }

    entry.count += 1;
    await this.cache.setKey(key, entry, windowSeconds);

    const elapsed = Math.floor((Date.now() - entry.windowStart) / 1000);
    const ttl = Math.max(windowSeconds - elapsed, 1);

    return { count: entry.count, ttl };
  }

  // ── Sliding Window ──────────────────────────────────────────────────────

  /**
   * Sliding window using an array of timestamps.
   * Older entries are pruned on each call.
   * @param {string} identifier
   * @param {number} windowSeconds
   * @returns {Promise<{count: number}>}
   */
  async slidingWindowIncrement(identifier, windowSeconds) {
    const key = this.buildKey("sw", identifier);
    const now = Date.now();
    const windowMs = windowSeconds * 1000;

    let timestamps = (await this.cache.getKey(key)) || [];

    // Remove timestamps outside the window
    timestamps = timestamps.filter((ts) => now - ts < windowMs);

    // Add current request timestamp
    timestamps.push(now);

    // TTL slightly larger than window so the key doesn't vanish before last entry ages out
    await this.cache.setKey(key, timestamps, windowSeconds + 5);

    return { count: timestamps.length };
  }

  // ── Token Bucket ────────────────────────────────────────────────────────

  /**
   * Token bucket: refill based on elapsed time, consume one token.
   * @param {string} identifier
   * @param {number} capacity
   * @param {number} refillRate - tokens per second
   * @param {number} windowSeconds - TTL for the bucket entry
   * @returns {Promise<{allowed: boolean, remaining: number}>}
   */
  async tokenBucketConsume(identifier, capacity, refillRate, windowSeconds) {
    const key = this.buildKey("tb", identifier);
    const now = Date.now();

    let bucket = await this.cache.getKey(key);

    if (!bucket) {
      // Initialize with full capacity
      bucket = { tokens: capacity, lastRefill: now };
    } else {
      // Refill tokens based on elapsed time
      const elapsedSeconds = (now - bucket.lastRefill) / 1000;
      const tokensToAdd = elapsedSeconds * refillRate;
      bucket.tokens = Math.min(capacity, bucket.tokens + tokensToAdd);
      bucket.lastRefill = now;
    }

    let allowed = false;
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      allowed = true;
    }

    await this.cache.setKey(key, bucket, windowSeconds);

    return { allowed, remaining: Math.floor(bucket.tokens) };
  }

  // ── Leaky Bucket ────────────────────────────────────────────────────────

  /**
   * Leaky bucket: drain at constant rate, enqueue if space available.
   * Uses a plain object {queueSize, lastDrain} — mirrors the Redis Hash approach.
   * @param {string} identifier
   * @param {number} capacity   - Max queue depth (= limit option)
   * @param {number} leakRate   - Requests drained per second (= limit / window)
   * @param {number} windowSeconds - TTL for the bucket entry
   * @returns {Promise<{allowed: boolean, queueSize: number}>}
   */
  async leakyBucketQueue(identifier, capacity, leakRate, windowSeconds) {
    const key = this.buildKey("lb", identifier);
    const now = Date.now();

    let bucket = await this.cache.getKey(key);

    if (!bucket) {
      bucket = { queueSize: 0, lastDrain: now };
    } else {
      // Drain: how many have leaked since last check
      const elapsedSeconds = (now - bucket.lastDrain) / 1000;
      const leaked = Math.floor(elapsedSeconds * leakRate);
      if (leaked > 0) {
        bucket.queueSize = Math.max(0, bucket.queueSize - leaked);
        bucket.lastDrain = bucket.lastDrain + Math.floor((leaked / leakRate) * 1000);
      }
    }

    let allowed = false;
    if (bucket.queueSize < capacity) {
      bucket.queueSize += 1;
      allowed = true;
    }

    await this.cache.setKey(key, bucket, windowSeconds);

    return { allowed, queueSize: bucket.queueSize };
  }

  /**
   * This method exists to match the RedisStore interface.
   */
  isConnected() {
    return true;
  }
}

module.exports = MemoryStore;
