/**
 * ObjectCache — In-Memory Cache
 *
 * Stores cache entries in a plain JavaScript Map.
 * Zero external dependencies — pure Node.js.
 * TTL managed manually with Date.now() arithmetic.
 *
 * Entry shape stored in the Map:
 *   {
 *     value:     string       ← serialized (JSON string)
 *     expiresAt: number|null  ← Date.now() + ttl*1000 ; null = no expiry
 *     createdAt: number       ← Date.now() at time of set
 *     hitCount:  number       ← incremented on every cache hit (for Inspector)
 *   }
 *
 * Eviction strategy:
 *   Lazy  — expired entries are removed on access (getKey, exists)
 *   Sweep — setInterval(_purgeExpired) removes all stale entries periodically
 *
 * IMPORTANT: Call destroy() on server shutdown or in test teardown.
 *   Failing to do so leaves a dangling setInterval that prevents process exit.
 *
 * Use cases:
 *   - Local development (no Redis required)
 *   - Single-process deployments
 *   - Fallback when Redis is unavailable
 *   - Unit test isolation (inject fresh instance, call destroy() in afterEach)
 */

const BaseCache   = require("../core/BaseCache");
const logger      = require("../logging/CacheLogger");
const { toExpiresAt, remainingTTL, isExpired, resolveTTL } = require("../utils/ttlHelper");
const { defaults } = require("../config/cacheConfig");

class ObjectCache extends BaseCache {
  /**
   * @param {object}  options
   * @param {string}  options.namespace                - Required
   * @param {number}  [options.defaultTTL=60]          - Seconds; 0 = no expiry
   * @param {boolean} [options.debugMode=false]
   * @param {number}  [options.cleanupPeriodMs=60000]  - Purge sweep interval
   * @param {object}  [options.serializer]             - ISerializer (default: JsonSerializer)
   */
  constructor(options = {}) {
    super(options);

    const cleanupPeriodMs = options.cleanupPeriodMs || defaults.cleanupPeriodMs;

    /** @type {Map<string, {value:string, expiresAt:number|null, createdAt:number, hitCount:number}>} */
    this.store = new Map();

    this.stats = { hits: 0, misses: 0, expiredEvictions: 0 };

    this._cleanupTimer = setInterval(
      () => this._purgeExpired(),
      cleanupPeriodMs
    );
    // Allow Node.js to exit even if this timer is still running
    if (this._cleanupTimer.unref) this._cleanupTimer.unref();

    logger.logCreate({
      namespace:  this.namespace,
      defaultTTL: this.defaultTTL,
      store:      "map",
    });
  }



  // ─── 6 Abstract Method Implementations ────────────────────────────────────

  /**
   * Retrieve a value from the Map.
   * Returns null on miss or expiry (lazy eviction on access).
   *
   * @param {string} key
   * @returns {Promise<*|null>}
   */
  async getKey(key) {
    this.validate(key);
    logger.logGet({ namespace: this.namespace, key });

    const start    = Date.now();
    const builtKey = this.buildKey(key);
    const entry    = this.store.get(builtKey);

    if (!entry) {
      this.stats.misses++;
      logger.logMiss({ namespace: this.namespace, key, execTimeMs: Date.now() - start });
      this.emitMetric("CACHE_MISS", { key });
      return null;
    }

    if (isExpired(entry.expiresAt)) {
      this.store.delete(builtKey);
      this.stats.expiredEvictions++;
      logger.logExpire({
        namespace:  this.namespace,
        key,
        expiredAt:  new Date(entry.expiresAt).toISOString(),
      });
      this.stats.misses++;
      this.emitMetric("CACHE_EXPIRE", { key });
      return null;
    }

    entry.hitCount++;
    this.stats.hits++;

    const ttlRemaining = remainingTTL(entry.expiresAt);
    logger.logHit({ namespace: this.namespace, key, ttlRemaining, execTimeMs: Date.now() - start });
    this.emitMetric("CACHE_HIT", { key, ttlRemaining });

    return this.deserialize(entry.value);
  }

  /**
   * Store a value in the Map with optional TTL.
   *
   * @param {string} key
   * @param {*}      value
   * @param {number} [ttl] - Seconds; undefined → defaultTTL; 0 → no expiry
   * @returns {Promise<void>}
   */
  async setKey(key, value, ttl) {
    this.validate(key, value);

    const start        = Date.now();
    const builtKey     = this.buildKey(key);
    const effectiveTTL = resolveTTL(ttl, this.defaultTTL);
    const serialized   = this.serialize(value);

    this.store.set(builtKey, {
      value:     serialized,
      expiresAt: toExpiresAt(effectiveTTL),
      createdAt: Date.now(),
      hitCount:  0,
    });

    logger.logSet({
      namespace:  this.namespace,
      key,
      ttl:        effectiveTTL,
      valueType:  typeof value,
      byteSize:   Buffer.byteLength(serialized, "utf8"),
      execTimeMs: Date.now() - start,
    });
    this.emitMetric("CACHE_SET", { key, ttl: effectiveTTL });
  }

  /**
   * Remove a key from the Map.
   *
   * @param {string} key
   * @returns {Promise<boolean>} - true if key existed
   */
  async deleteKey(key) {
    const start    = Date.now();
    const builtKey = this.buildKey(key);
    const existed  = this.store.has(builtKey);

    this.store.delete(builtKey);

    logger.logDelete({ namespace: this.namespace, key, existed, execTimeMs: Date.now() - start });
    this.emitMetric("CACHE_DELETE", { key, existed });

    return existed;
  }

  /**
   * Check if a key exists and is not expired.
   * Performs lazy eviction but does NOT increment hit counter.
   *
   * @param {string} key
   * @returns {Promise<boolean>}
   */
  async exists(key) {
    const builtKey = this.buildKey(key);
    const entry    = this.store.get(builtKey);

    if (!entry) return false;

    if (isExpired(entry.expiresAt)) {
      this.store.delete(builtKey);
      this.stats.expiredEvictions++;
      return false;
    }

    return true;
  }

  /**
   * Clear all keys in this namespace, or only keys matching a pattern.
   *
   * @param {string} [pattern] - Regex pattern string; omit to clear all
   * @returns {Promise<void>}
   */
  async clear(pattern) {
    const start = Date.now();

    if (!pattern) {
      const keysRemoved = this.store.size;
      this.store.clear();
      logger.logClear({ namespace: this.namespace, keysRemoved, execTimeMs: Date.now() - start });
      this.emitMetric("CACHE_CLEAR", { keysRemoved });
      return;
    }

    const regex = new RegExp(pattern);
    let keysRemoved = 0;

    for (const [k] of this.store) {
      if (regex.test(k)) {
        this.store.delete(k);
        keysRemoved++;
      }
    }

    logger.logClear({ namespace: this.namespace, pattern, keysRemoved, execTimeMs: Date.now() - start });
    this.emitMetric("CACHE_CLEAR", { pattern, keysRemoved });
  }

  /**
   * Get remaining TTL in seconds for a key.
   * Returns -1 (no expiry), 0 (gone/expired), or N (seconds remaining).
   *
   * @param {string} key
   * @returns {Promise<number>}
   */
  async getTTL(key) {
    const builtKey = this.buildKey(key);
    const entry    = this.store.get(builtKey);

    if (!entry) return 0;
    return remainingTTL(entry.expiresAt);
  }

  // ─── Additional Methods ────────────────────────────────────────────────────

  /**
   * List all non-expired keys in this namespace.
   * Strips the namespace prefix — returns clean raw key names.
   *
   * @param {string} [pattern] - Optional filter substring
   * @returns {Promise<string[]>}
   */
  async listAllKeys(pattern) {
    const prefix = `${this.namespace}:`;
    const now    = Date.now();
    const keys   = [];

    for (const [k, entry] of this.store) {
      if (entry.expiresAt !== null && now > entry.expiresAt) continue;
      if (!k.startsWith(prefix)) continue;
      const raw = k.slice(prefix.length);
      if (!pattern || raw.includes(pattern)) keys.push(raw);
    }

    return keys;
  }

  /**
   * Return memory and key statistics for this cache instance.
   * All values are O(1) thanks to Map.size.
   *
   * @returns {object}
   */
  getMemoryUsage() {
    const mem = process.memoryUsage();
    return {
      store:       "map",
      namespace:   this.namespace,
      keyCount:    this.store.size,
      heapUsed:    mem.heapUsed,
      heapUsedMB:  (mem.heapUsed / 1024 / 1024).toFixed(2),
      rss:         mem.rss,
      timestamp:   new Date().toISOString(),
    };
  }

  /**
   * Return hit/miss/eviction statistics for this cache instance.
   *
   * @returns {object}
   */
  showStats() {
    const { hits, misses, expiredEvictions } = this.stats;
    const total = hits + misses;
    return {
      namespace:         this.namespace,
      store:             "map",
      keyCount:          this.store.size,
      hits,
      misses,
      hitRatio:          total > 0 ? parseFloat((hits / total).toFixed(4)) : 0,
      expiredEvictions,
      timestamp:         new Date().toISOString(),
    };
  }

  /**
   * Inspect a single entry — full lifecycle info for CacheInspector.showCacheFlow().
   *
   * @param {string} key - Raw key (without namespace prefix)
   * @returns {object|null}
   */
  inspectEntry(key) {
    const builtKey = this.buildKey(key);
    const entry    = this.store.get(builtKey);
    if (!entry) return null;

    return {
      key,
      builtKey,
      exists:      true,
      ttlRemaining: remainingTTL(entry.expiresAt),
      expiresAt:   entry.expiresAt ? new Date(entry.expiresAt).toISOString() : null,
      createdAt:   new Date(entry.createdAt).toISOString(),
      hitCount:    entry.hitCount,
      value:       this.deserialize(entry.value),
    };
  }

  /**
   * Stop the background purge interval and clear the Map.
   * MUST be called on server shutdown and in test afterEach hooks.
   */
  destroy() {
    clearInterval(this._cleanupTimer);
    this.store.clear();
  }

  // ─── Private ───────────────────────────────────────────────────────────────

  /**
   * Background sweep — removes all expired entries from the Map.
   * Called automatically by setInterval. Not intended for direct use.
   */
  _purgeExpired() {
    const now = Date.now();
    for (const [k, entry] of this.store) {
      if (entry.expiresAt !== null && now > entry.expiresAt) {
        this.store.delete(k);
        this.stats.expiredEvictions++;
        logger.logExpire({
          namespace:  this.namespace,
          key:        k,
          expiredAt:  new Date(entry.expiresAt).toISOString(),
        });
      }
    }
  }
}

module.exports = ObjectCache;
