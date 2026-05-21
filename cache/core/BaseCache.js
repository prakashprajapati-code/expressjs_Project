/**
 * BaseCache — Abstract Base Class
 *
 * Defines the contract that every cache implementation must fulfill.
 * Cannot be instantiated directly — enforced via new.target guard
 * (same pattern as RateLimiter.js in the rate-limit module).
 *
 * Subclasses MUST implement all 6 abstract methods:
 *   getKey, setKey, deleteKey, exists, clear, getTTL
 *
 * Subclasses INHERIT shared concrete methods:
 *   buildKey, validate, serialize, deserialize, checkExpiry, emitMetric
 *
 * To add a new cache backend:
 *   1. Create a file in cache/implementations/
 *   2. Extend BaseCache
 *   3. Implement all 6 abstract methods
 *   4. Register it in cache/index.js
 */

const JsonSerializer  = require("./serializers/JsonSerializer");
const { buildKey }    = require("../utils/keyBuilder");

class BaseCache {
  /**
   * @param {object}      options
   * @param {string}      options.namespace   - Required. e.g. "user", "session"
   * @param {number}      [options.defaultTTL=60]  - Seconds; 0 = no expiry
   * @param {boolean}     [options.debugMode=false]
   * @param {object}      [options.serializer]     - ISerializer instance (default: JsonSerializer)
   */
  constructor(options = {}) {
    if (new.target === BaseCache) {
      throw new Error(
        "BaseCache is an abstract class and cannot be instantiated directly. " +
          "Use ObjectCache or RedisCache instead."
      );
    }

    const { namespace, defaultTTL = 60, debugMode = false, serializer } = options;

    if (!namespace || typeof namespace !== "string" || namespace.trim() === "") {
      throw new Error(
        'BaseCache requires a "namespace" option (non-empty string). ' +
          'Example: new ObjectCache({ namespace: "user" })'
      );
    }

    this.namespace  = namespace.trim();
    this.defaultTTL = defaultTTL;
    this.debugMode  = debugMode;
    this.serializer = serializer || new JsonSerializer();
  }

  // ─── Abstract Methods (subclass MUST override all 6) ──────────────────────

  /**
   * Retrieve a cached value by key.
   * Must return the deserialized value, or null on miss/expiry.
   * Must emit CACHE_HIT or CACHE_MISS log.
   *
   * @param {string} key
   * @returns {Promise<*|null>}
   */
  // eslint-disable-next-line no-unused-vars
  async getKey(key) {
    throw new Error(`${this.constructor.name} must implement getKey(key)`);
  }

  /**
   * Store a value in the cache.
   * Must serialize value before storage.
   * Must emit CACHE_SET log.
   *
   * @param {string} key
   * @param {*}      value
   * @param {number} [ttl] - Seconds; undefined → use defaultTTL; 0 → no expiry
   * @returns {Promise<void>}
   */
  // eslint-disable-next-line no-unused-vars
  async setKey(key, value, ttl) {
    throw new Error(`${this.constructor.name} must implement setKey(key, value, ttl)`);
  }

  /**
   * Delete a key from the cache.
   * Must emit CACHE_DELETE log.
   *
   * @param {string} key
   * @returns {Promise<boolean>} - true if key existed, false if not
   */
  // eslint-disable-next-line no-unused-vars
  async deleteKey(key) {
    throw new Error(`${this.constructor.name} must implement deleteKey(key)`);
  }

  /**
   * Check whether a key exists and has not expired.
   * Must NOT count as a cache hit for stats/metrics.
   *
   * @param {string} key
   * @returns {Promise<boolean>}
   */
  // eslint-disable-next-line no-unused-vars
  async exists(key) {
    throw new Error(`${this.constructor.name} must implement exists(key)`);
  }

  /**
   * Clear all keys in this namespace, or only keys matching a pattern.
   * Must emit CACHE_CLEAR log.
   *
   * @param {string} [pattern] - Optional glob/regex sub-pattern
   * @returns {Promise<void>}
   */
  // eslint-disable-next-line no-unused-vars
  async clear(pattern) {
    throw new Error(`${this.constructor.name} must implement clear(pattern)`);
  }

  /**
   * Get the remaining TTL for a key in seconds.
   * Returns -1 if the key exists with no expiry.
   * Returns  0 if the key does not exist or has expired.
   * Returns  N for remaining seconds.
   *
   * @param {string} key
   * @returns {Promise<number>}
   */
  // eslint-disable-next-line no-unused-vars
  async getTTL(key) {
    throw new Error(`${this.constructor.name} must implement getTTL(key)`);
  }

  // ─── Shared Concrete Methods (inherited by all subclasses) ────────────────

  /**
   * Build a namespaced, sanitized key string.
   * Delegates to keyBuilder.js — shared sanitization rule.
   *
   * @param {string} raw - Raw key (e.g. "profile:user-100")
   * @returns {string}   - e.g. "user:profile:user-100"
   */
  buildKey(raw) {
    return buildKey(this.namespace, raw);
  }

  /**
   * Validate key (and optionally value) before any cache operation.
   * Throws on invalid input — callers must not swallow these errors.
   *
   * @param {string} key
   * @param {*}      [value] - If provided, validates that it is serializable
   * @throws {Error}
   */
  validate(key, value) {
    if (key === null || key === undefined || String(key).trim() === "") {
      throw new Error("Cache key must be a non-empty string");
    }
    if (value !== undefined && typeof value === "function") {
      throw new Error("Cache value cannot be a function — functions are not serializable");
    }
  }

  /**
   * Serialize a value using the injected serializer.
   * @param {*} value
   * @returns {string}
   */
  serialize(value) {
    return this.serializer.serialize(value);
  }

  /**
   * Deserialize a stored string using the injected serializer.
   * @param {string} raw
   * @returns {*}
   */
  deserialize(raw) {
    return this.serializer.deserialize(raw);
  }

  /**
   * Check whether a key has expired.
   * Convenience wrapper around getTTL() — returns true when TTL === 0.
   *
   * @param {string} key
   * @returns {Promise<boolean>} - true if expired or not found
   */
  async checkExpiry(key) {
    const ttl = await this.getTTL(key);
    return ttl === 0;
  }

  /**
   * Emit a metric event for external monitoring integration.
   * No-op by default — swap in cacheConfig.js for Prometheus/StatsD.
   *
   * @param {string} event - e.g. "CACHE_HIT", "CACHE_MISS"
   * @param {object} meta  - Event metadata
   */
  // eslint-disable-next-line no-unused-vars
  emitMetric(event, meta) {
    // No-op hook — override via config injection if metrics are needed
  }
}

module.exports = BaseCache;
