/**
 * CacheLogger
 *
 * Structured, console-based logging for all cache events.
 * All logs are JSON-formatted — drop-in compatible with log aggregators
 * (Datadog, Elastic, CloudWatch) without any extra library dependency.
 *
 * 12 log event types:
 *   CACHE_CREATE  CACHE_GET     CACHE_SET     CACHE_DELETE
 *   CACHE_EXPIRE  CACHE_HIT     CACHE_MISS    CACHE_CLEAR
 *   RATE_LIMIT_ALLOW  RATE_LIMIT_BLOCK
 *   REDIS_SAVE    REDIS_DELETE
 *
 * Log levels:
 *   debug  → CACHE_GET, CACHE_HIT, REDIS_SAVE, REDIS_DELETE  (dev only)
 *   info   → CACHE_CREATE, CACHE_SET, CACHE_DELETE, CACHE_CLEAR, RATE_LIMIT_ALLOW
 *   warn   → CACHE_MISS, CACHE_EXPIRE, RATE_LIMIT_BLOCK
 *   error  → Redis errors, serialization failures, connection failures
 *
 * How to extend:
 *   Replace console.* calls with your logger (winston, pino) — same interface.
 *   Add Prometheus/StatsD counters inside any of these hooks.
 */

const isDev = process.env.NODE_ENV !== "production";

/**
 * Emit a structured JSON log entry.
 * @param {string} level     - "debug" | "info" | "warn" | "error"
 * @param {string} operation - One of the 12 CACHE_* / REDIS_* / RATE_LIMIT_* events
 * @param {object} fields    - Additional fields to include in the log
 */
function emit(level, operation, fields) {
  const entry = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    service:   "cache",
    operation,
    ...fields,
  });

  if (level === "error")      console.error(entry);
  else if (level === "warn")  console.warn(entry);
  else if (level === "debug") { if (isDev) console.log(entry); }
  else                        console.log(entry);
}

// ─── 12 Log Event Functions ──────────────────────────────────────────────────

/**
 * CACHE_CREATE — emitted once when a cache instance is constructed.
 * @param {object} p
 * @param {string} p.namespace
 * @param {number} p.defaultTTL
 * @param {string} p.store     - "map" | "redis"
 */
function logCreate({ namespace, defaultTTL, store }) {
  emit("info", "CACHE_CREATE", { namespace, defaultTTL, store, result: "success" });
}

/**
 * CACHE_GET — emitted at the start of every getKey() call (debug only).
 * @param {object} p
 * @param {string} p.namespace
 * @param {string} p.key
 */
function logGet({ namespace, key }) {
  emit("debug", "CACHE_GET", { namespace, key, result: "pending" });
}

/**
 * CACHE_SET — emitted after a value is successfully stored.
 * @param {object} p
 * @param {string} p.namespace
 * @param {string} p.key
 * @param {number} p.ttl       - Effective TTL in seconds (0 = no expiry)
 * @param {string} p.valueType - typeof value
 * @param {number} p.byteSize  - Serialized byte length
 * @param {number} p.execTimeMs
 */
function logSet({ namespace, key, ttl, valueType, byteSize, execTimeMs }) {
  emit("info", "CACHE_SET", {
    namespace, key, ttl, valueType, byteSize,
    execTimeMs: execTimeMs || 0, result: "success",
  });
}

/**
 * CACHE_DELETE — emitted after deleteKey().
 * @param {object} p
 * @param {string}  p.namespace
 * @param {string}  p.key
 * @param {boolean} p.existed  - Was the key actually present?
 * @param {number}  p.execTimeMs
 */
function logDelete({ namespace, key, existed, execTimeMs }) {
  emit("info", "CACHE_DELETE", {
    namespace, key, existed,
    execTimeMs: execTimeMs || 0,
    result: existed ? "success" : "noop",
  });
}

/**
 * CACHE_EXPIRE — emitted when getKey() / exists() finds an expired entry.
 * @param {object} p
 * @param {string} p.namespace
 * @param {string} p.key
 * @param {string} p.expiredAt - ISO string of expiry time
 */
function logExpire({ namespace, key, expiredAt }) {
  emit("warn", "CACHE_EXPIRE", { namespace, key, expiredAt, result: "evicted" });
}

/**
 * CACHE_HIT — emitted when getKey() returns a valid cached value (debug only).
 * @param {object} p
 * @param {string} p.namespace
 * @param {string} p.key
 * @param {number} p.ttlRemaining - Seconds remaining (-1 = no expiry)
 * @param {number} p.execTimeMs
 */
function logHit({ namespace, key, ttlRemaining, execTimeMs }) {
  emit("debug", "CACHE_HIT", {
    namespace, key, ttlRemaining,
    execTimeMs: execTimeMs || 0, result: "hit",
  });
}

/**
 * CACHE_MISS — emitted when getKey() returns null (key not found).
 * @param {object} p
 * @param {string} p.namespace
 * @param {string} p.key
 * @param {number} p.execTimeMs
 */
function logMiss({ namespace, key, execTimeMs }) {
  emit("warn", "CACHE_MISS", {
    namespace, key,
    execTimeMs: execTimeMs || 0, result: "miss",
  });
}

/**
 * CACHE_CLEAR — emitted after clear() completes.
 * @param {object} p
 * @param {string}  p.namespace
 * @param {string}  [p.pattern]    - Sub-pattern used, if any
 * @param {number}  p.keysRemoved
 * @param {number}  p.execTimeMs
 */
function logClear({ namespace, pattern, keysRemoved, execTimeMs }) {
  emit("info", "CACHE_CLEAR", {
    namespace, pattern: pattern || null, keysRemoved,
    execTimeMs: execTimeMs || 0, result: "success",
  });
}

/**
 * RATE_LIMIT_ALLOW — emitted when a rate limit check passes.
 * @param {object} p
 * @param {string} p.strategy
 * @param {string} p.key
 * @param {number} p.remaining
 * @param {number} p.limit
 */
function logRateLimitAllow({ strategy, key, remaining, limit }) {
  emit("info", "RATE_LIMIT_ALLOW", { strategy, key, remaining, limit, result: "allowed" });
}

/**
 * RATE_LIMIT_BLOCK — emitted when a rate limit check blocks a request.
 * @param {object} p
 * @param {string} p.strategy
 * @param {string} p.key
 * @param {number} p.count
 * @param {number} p.limit
 * @param {number} p.retryAfter
 */
function logRateLimitBlock({ strategy, key, count, limit, retryAfter }) {
  emit("warn", "RATE_LIMIT_BLOCK", { strategy, key, count, limit, retryAfter, result: "blocked" });
}

/**
 * REDIS_SAVE — emitted after a successful client.set() in RedisCache (debug only).
 * @param {object} p
 * @param {string} p.namespace
 * @param {string} p.key
 * @param {number} p.ttl
 * @param {number} p.byteSize
 */
function logRedisSave({ namespace, key, ttl, byteSize }) {
  emit("debug", "REDIS_SAVE", { namespace, key, ttl, byteSize, result: "success" });
}

/**
 * REDIS_DELETE — emitted after client.del() in RedisCache (debug only).
 * @param {object} p
 * @param {string}  p.namespace
 * @param {string}  p.key
 * @param {boolean} p.existed
 */
function logRedisDelete({ namespace, key, existed }) {
  emit("debug", "REDIS_DELETE", { namespace, key, existed, result: existed ? "success" : "noop" });
}

/**
 * Log a cache/store error.
 * @param {object} p
 * @param {string} p.operation - Which operation failed
 * @param {string} p.key
 * @param {Error}  p.error
 */
function logError({ operation, key, error }) {
  emit("error", operation, { key, error: error.message, result: "error" });
}

module.exports = {
  logCreate,
  logGet,
  logSet,
  logDelete,
  logExpire,
  logHit,
  logMiss,
  logClear,
  logRateLimitAllow,
  logRateLimitBlock,
  logRedisSave,
  logRedisDelete,
  logError,
};
