/**
 * RedisCache — Distributed Cache
 *
 * Stores cache entries in Redis using the shared ioredis singleton from db/redis.js.
 * Designed for multi-server, multi-process deployments where data must survive restarts.
 *
 * Key format:  "cache:{namespace}:{sanitized_key}"
 * TTL:         Native Redis EX flag — no manual expiry calculation needed
 * Iteration:   SCAN cursor-based — KEYS command is never used (blocks Redis on large DBs)
 *
 * Usage:
 *   const redisClient = require('../../db/redis');
 *   const cache = new RedisCache({ namespace: 'user', client: redisClient });
 *
 * The client must be injected — RedisCache never creates its own connection.
 * This keeps the Redis connection count at 1 (shared with rate-limit module).
 */

const BaseCache    = require("../core/BaseCache");
const logger       = require("../logging/CacheLogger");
const { buildRedisKey, buildScanPattern, stripPrefix } = require("../utils/keyBuilder");
const { resolveTTL } = require("../utils/ttlHelper");
const { defaults }   = require("../config/cacheConfig");

class RedisCache extends BaseCache {
  /**
   * @param {object}          options
   * @param {string}          options.namespace         - Required
   * @param {ioredis.Redis}   options.client            - Required — injected ioredis client
   * @param {number}          [options.defaultTTL=60]   - Seconds; 0 = no expiry
   * @param {boolean}         [options.debugMode=false]
   * @param {string}          [options.keyPrefix]       - Overrides cacheConfig default
   * @param {object}          [options.serializer]      - ISerializer (default: JsonSerializer)
   */
  constructor(options = {}) {
    super(options);

    if (!options.client) {
      throw new Error(
        "RedisCache requires a Redis client instance. " +
          "Inject the shared singleton:  require('../../db/redis')"
      );
    }

    this.client    = options.client;
    this.keyPrefix = options.keyPrefix || defaults.keyPrefix;

    logger.logCreate({
      namespace:  this.namespace,
      defaultTTL: this.defaultTTL,
      store:      "redis",
    });
  }

  // ─── 6 Abstract Method Implementations ────────────────────────────────────

  /**
   * Retrieve a value from Redis.
   * Returns null on miss (Redis GET returns null when key is absent/expired).
   *
   * @param {string} key
   * @returns {Promise<*|null>}
   */
  async getKey(key) {
    this.validate(key);
    logger.logGet({ namespace: this.namespace, key });

    const start    = Date.now();
    const builtKey = this._redisKey(key);

    try {
      const raw = await this.client.get(builtKey);

      if (raw === null) {
        logger.logMiss({ namespace: this.namespace, key, execTimeMs: Date.now() - start });
        this.emitMetric("CACHE_MISS", { key });
        return null;
      }

      const ttlRemaining = await this.getTTL(key);
      logger.logHit({ namespace: this.namespace, key, ttlRemaining, execTimeMs: Date.now() - start });
      this.emitMetric("CACHE_HIT", { key, ttlRemaining });

      return this.deserialize(raw);
    } catch (err) {
      logger.logError({ operation: "CACHE_GET", key, error: err });
      return null; // Fail-open — cache miss, not a crash
    }
  }

  /**
   * Store a value in Redis with optional TTL.
   *
   * @param {string} key
   * @param {*}      value
   * @param {number} [ttl] - Seconds; undefined → defaultTTL; 0 → no expiry
   * @returns {Promise<void>}
   */
  async setKey(key, value, ttl) {
    this.validate(key, value);

    const start        = Date.now();
    const builtKey     = this._redisKey(key);
    const effectiveTTL = resolveTTL(ttl, this.defaultTTL);
    const serialized   = this.serialize(value);

    try {
      if (effectiveTTL > 0) {
        await this.client.set(builtKey, serialized, "EX", effectiveTTL);
      } else {
        await this.client.set(builtKey, serialized);
      }

      const byteSize = Buffer.byteLength(serialized, "utf8");

      logger.logSet({
        namespace:  this.namespace,
        key,
        ttl:        effectiveTTL,
        valueType:  typeof value,
        byteSize,
        execTimeMs: Date.now() - start,
      });
      logger.logRedisSave({ namespace: this.namespace, key, ttl: effectiveTTL, byteSize });
      this.emitMetric("CACHE_SET", { key, ttl: effectiveTTL });
    } catch (err) {
      logger.logError({ operation: "CACHE_SET", key, error: err });
      // Fail-open — do not throw; caller continues without caching
    }
  }

  /**
   * Delete a key from Redis.
   *
   * @param {string} key
   * @returns {Promise<boolean>} - true if key existed
   */
  async deleteKey(key) {
    const start    = Date.now();
    const builtKey = this._redisKey(key);

    try {
      const result  = await this.client.del(builtKey);
      const existed = result === 1;

      logger.logDelete({ namespace: this.namespace, key, existed, execTimeMs: Date.now() - start });
      logger.logRedisDelete({ namespace: this.namespace, key, existed });
      this.emitMetric("CACHE_DELETE", { key, existed });

      return existed;
    } catch (err) {
      logger.logError({ operation: "CACHE_DELETE", key, error: err });
      return false;
    }
  }

  /**
   * Check if a key exists in Redis and has not expired.
   * Does NOT count as a cache hit.
   *
   * @param {string} key
   * @returns {Promise<boolean>}
   */
  async exists(key) {
    const builtKey = this._redisKey(key);
    try {
      return (await this.client.exists(builtKey)) === 1;
    } catch (err) {
      logger.logError({ operation: "CACHE_EXISTS", key, error: err });
      return false;
    }
  }

  /**
   * Clear all keys in this namespace using cursor-based SCAN.
   * Never calls KEYS — KEYS blocks Redis on large datasets.
   *
   * @param {string} [pattern] - Optional sub-pattern (e.g. "profile:*")
   * @returns {Promise<void>}
   */
  async clear(pattern) {
    const start       = Date.now();
    const scanPattern = buildScanPattern(this.keyPrefix, this.namespace, pattern);

    try {
      let cursor      = "0";
      let keysRemoved = 0;

      do {
        const [nextCursor, keys] = await this.client.scan(cursor, "MATCH", scanPattern, "COUNT", 100);
        cursor = nextCursor;

        if (keys.length > 0) {
          await this.client.del(...keys);
          keysRemoved += keys.length;
        }
      } while (cursor !== "0");

      logger.logClear({ namespace: this.namespace, pattern, keysRemoved, execTimeMs: Date.now() - start });
      this.emitMetric("CACHE_CLEAR", { pattern, keysRemoved });
    } catch (err) {
      logger.logError({ operation: "CACHE_CLEAR", key: scanPattern, error: err });
    }
  }

  /**
   * Get remaining TTL in seconds for a key.
   * Normalises Redis responses to the BaseCache convention:
   *   -2 (key not found) → 0
   *   -1 (no expiry)     → -1
   *    N (seconds)       → N
   *
   * @param {string} key
   * @returns {Promise<number>}
   */
  async getTTL(key) {
    const builtKey = this._redisKey(key);
    try {
      const redisTTL = await this.client.ttl(builtKey);
      if (redisTTL === -2) return 0;   // key does not exist
      if (redisTTL === -1) return -1;  // key exists, no expiry
      return redisTTL;
    } catch (err) {
      logger.logError({ operation: "CACHE_TTL", key, error: err });
      return 0;
    }
  }

  // ─── Additional Methods ────────────────────────────────────────────────────

  /**
   * List all keys in this namespace using cursor-based SCAN.
   * Returns clean raw key names (prefix stripped).
   *
   * @param {string} [pattern] - Optional sub-pattern
   * @returns {Promise<string[]>}
   */
  async listAllKeys(pattern) {
    const scanPattern = buildScanPattern(this.keyPrefix, this.namespace, pattern);
    const allKeys     = [];
    let cursor        = "0";

    try {
      do {
        const [nextCursor, keys] = await this.client.scan(cursor, "MATCH", scanPattern, "COUNT", 100);
        cursor = nextCursor;
        for (const k of keys) {
          allKeys.push(stripPrefix(this.keyPrefix, this.namespace, k));
        }
      } while (cursor !== "0");
    } catch (err) {
      logger.logError({ operation: "LIST_ALL_KEYS", key: scanPattern, error: err });
    }

    return allKeys;
  }

  /**
   * Return Redis memory usage for this instance and namespace.
   *
   * @returns {Promise<object>}
   */
  async getMemoryUsage() {
    try {
      const info         = await this.client.info("memory");
      const memMatch     = info.match(/used_memory_human:(\S+)/);
      const totalKeys    = await this.client.dbsize();
      const nsKeys       = await this._countNamespaceKeys();

      return {
        store:              "redis",
        namespace:          this.namespace,
        usedMemoryHuman:    memMatch ? memMatch[1] : "unknown",
        totalRedisKeys:     totalKeys,
        namespaceKeyCount:  nsKeys,
        timestamp:          new Date().toISOString(),
      };
    } catch (err) {
      logger.logError({ operation: "MEMORY_USAGE", key: this.namespace, error: err });
      return { store: "redis", namespace: this.namespace, error: err.message };
    }
  }

  /**
   * Check whether the Redis client is connected and ready.
   * Same check used by the existing RedisStore in the rate-limit module.
   *
   * @returns {boolean}
   */
  isConnected() {
    return this.client.status === "ready";
  }

  // ─── Private ───────────────────────────────────────────────────────────────

  /**
   * Build the full Redis key including "cache:" prefix.
   * @param {string} raw
   * @returns {string} - e.g. "cache:user:profile:user-100"
   */
  _redisKey(raw) {
    return buildRedisKey(this.keyPrefix, this.namespace, raw);
  }

  /**
   * Count keys in this namespace via SCAN.
   * @returns {Promise<number>}
   */
  async _countNamespaceKeys() {
    const scanPattern = buildScanPattern(this.keyPrefix, this.namespace);
    let count  = 0;
    let cursor = "0";

    do {
      const [nextCursor, keys] = await this.client.scan(cursor, "MATCH", scanPattern, "COUNT", 100);
      cursor = nextCursor;
      count += keys.length;
    } while (cursor !== "0");

    return count;
  }
}

module.exports = RedisCache;
