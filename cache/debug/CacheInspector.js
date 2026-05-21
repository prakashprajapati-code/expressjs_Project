/**
 * CacheInspector — Debug & Visibility Layer
 *
 * Composed around any BaseCache instance to provide read-only inspection
 * and debugging capabilities. NOT a subclass of BaseCache — inspection is
 * an orthogonal concern (observer pattern, HAS-A relationship).
 *
 * Works identically with ObjectCache and RedisCache — same API regardless
 * of the backing store. Swap the cache, Inspector adapts automatically.
 *
 * Usage:
 *   const inspector = new CacheInspector(cache);
 *   await inspector.showStats();
 *   await inspector.listAllKeys();
 *   await inspector.showCacheFlow('profile:user-100');
 *   await inspector.showMemoryUsage();
 *   await inspector.showRateLimitStatus('192.168.1.1');
 */

class CacheInspector {
  /**
   * @param {import('../core/BaseCache')} cache - Any ObjectCache or RedisCache instance
   */
  constructor(cache) {
    if (!cache || typeof cache.getKey !== "function") {
      throw new Error(
        "CacheInspector requires a BaseCache instance (ObjectCache or RedisCache)"
      );
    }
    this.cache = cache;
  }

  /**
   * List all non-expired keys in the cache namespace.
   * Delegates to the underlying implementation (Map iteration or Redis SCAN).
   *
   * @param {string} [pattern] - Optional substring filter
   * @returns {Promise<string[]>}
   */
  async listAllKeys(pattern) {
    return this.cache.listAllKeys(pattern);
  }

  /**
   * Show hit/miss/eviction statistics for the cache.
   * Delegates to the underlying implementation.
   *
   * ObjectCache: instant O(1) from Map.size and in-memory counters
   * RedisCache:  async Redis DBSIZE + SCAN
   *
   * @returns {Promise<object>}
   */
  async showStats() {
    if (typeof this.cache.showStats === "function") {
      return this.cache.showStats();
    }
    // Minimal fallback for any future BaseCache implementation
    const keys = await this.cache.listAllKeys();
    return {
      namespace:  this.cache.namespace,
      keyCount:   keys.length,
      timestamp:  new Date().toISOString(),
    };
  }

  /**
   * Show the full lifecycle of a single cache key.
   * Returns creation time, TTL remaining, hit count, and current value.
   *
   * ObjectCache: reads directly from Map entry metadata
   * RedisCache:  reads from Redis (exists check + TTL + GET)
   *
   * @param {string} key - Raw key (without namespace prefix)
   * @returns {Promise<object>}
   */
  async showCacheFlow(key) {
    // ObjectCache exposes inspectEntry() with rich metadata
    if (typeof this.cache.inspectEntry === "function") {
      const entry = this.cache.inspectEntry(key);
      if (!entry) {
        return {
          key,
          builtKey:     this.cache.buildKey(key),
          exists:       false,
          ttlRemaining: 0,
          timestamp:    new Date().toISOString(),
        };
      }
      return { ...entry, timestamp: new Date().toISOString() };
    }

    // RedisCache fallback — reconstruct from available commands
    const exists = await this.cache.exists(key);
    const ttl    = await this.cache.getTTL(key);
    const value  = exists ? await this.cache.getKey(key) : null;

    return {
      key,
      builtKey:     this.cache.buildKey(key),
      exists,
      ttlRemaining: ttl,
      value,
      timestamp:    new Date().toISOString(),
    };
  }

  /**
   * Show memory usage for the underlying cache store.
   *
   * ObjectCache: process.memoryUsage() + Map.size (O(1))
   * RedisCache:  Redis INFO memory + DBSIZE + namespace SCAN
   *
   * @returns {Promise<object>}
   */
  async showMemoryUsage() {
    if (typeof this.cache.getMemoryUsage === "function") {
      const result = this.cache.getMemoryUsage();
      // ObjectCache returns sync; RedisCache returns async — handle both
      return result && typeof result.then === "function" ? await result : result;
    }
    return {
      namespace: this.cache.namespace,
      note:      "getMemoryUsage() not available for this cache implementation",
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Show the current rate limit state for an identifier across all strategies.
   * Reads directly from Redis — works only when backed by RedisCache or when
   * the rate-limit module's RedisStore is accessible via the same client.
   *
   * Returns null for any strategy that has no active key for this identifier.
   *
   * @param {string} identifier - IP, userId, or any rate-limit key
   * @returns {Promise<object>}
   */
  async showRateLimitStatus(identifier) {
    // Requires a RedisCache (or any cache with a .client ioredis property)
    const client = this.cache.client;

    if (!client) {
      return {
        identifier,
        note:      "showRateLimitStatus() requires a RedisCache instance with a Redis client",
        timestamp: new Date().toISOString(),
      };
    }

    const sanitized = String(identifier).replace(/[^a-zA-Z0-9._@:-]/g, "_");

    const [fwTTL, fwCount, swCount, tbData] = await Promise.all([
      client.ttl(`rl:fw:${sanitized}`).catch(() => null),
      client.get(`rl:fw:${sanitized}`).catch(() => null),
      client.zcard(`rl:sw:${sanitized}`).catch(() => null),
      client.hmget(`rl:tb:${sanitized}`, "tokens", "lastRefill").catch(() => null),
    ]);

    return {
      identifier,
      fixedWindow:
        fwCount !== null
          ? { count: parseInt(fwCount, 10), ttl: fwTTL > 0 ? fwTTL : 0 }
          : null,
      slidingWindow:
        swCount !== null ? { count: swCount } : null,
      tokenBucket:
        tbData && tbData[0] !== null
          ? {
              tokens:     parseFloat(tbData[0]),
              lastRefill: parseInt(tbData[1], 10),
            }
          : null,
      timestamp: new Date().toISOString(),
    };
  }
}

module.exports = CacheInspector;
