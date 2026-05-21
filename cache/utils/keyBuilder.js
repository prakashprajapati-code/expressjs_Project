/**
 * Cache Key Builder
 *
 * Centralised key construction for the cache module.
 * All keys are namespaced and sanitized before storage to:
 *   - Prevent Redis key injection via crafted user inputs
 *   - Keep cache keys separated from rate-limit keys ("rl:" prefix)
 *   - Guarantee predictable, collision-free key names
 *
 * Key format:  "{namespace}:{sanitized_raw}"
 * Redis prefix added by RedisCache: "cache:{namespace}:{sanitized_raw}"
 *
 * Sanitization rule (mirrors RedisStore.buildKey):
 *   Characters NOT in [a-zA-Z0-9._@:-] are replaced with "_"
 */

/**
 * Build a namespaced, sanitized cache key.
 *
 * @param {string} namespace - Cache namespace (e.g. "user", "session")
 * @param {string} raw       - Raw key string (e.g. "profile:user-100")
 * @returns {string}         - e.g. "user:profile:user-100"
 *
 * @example
 * buildKey("user", "profile:user-100")  // → "user:profile:user-100"
 * buildKey("session", "sess abc/123")   // → "session:sess_abc_123"
 */
function buildKey(namespace, raw) {
  if (!namespace || typeof namespace !== "string") {
    throw new Error("buildKey: namespace must be a non-empty string");
  }
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    throw new Error("buildKey: key must be a non-empty string");
  }
  const sanitized = String(raw).replace(/[^a-zA-Z0-9._@:-]/g, "_");
  return `${namespace}:${sanitized}`;
}

/**
 * Build a Redis-prefixed key.
 * Used internally by RedisCache — includes the top-level "cache:" prefix.
 *
 * @param {string} cachePrefix - Top-level prefix (from cacheConfig: "cache")
 * @param {string} namespace   - Cache namespace
 * @param {string} raw         - Raw key string
 * @returns {string}           - e.g. "cache:user:profile:user-100"
 */
function buildRedisKey(cachePrefix, namespace, raw) {
  return `${cachePrefix}:${buildKey(namespace, raw)}`;
}

/**
 * Extract a namespace SCAN pattern for Redis.
 * Used in clear() and listAllKeys() — always cursor-based SCAN, never KEYS.
 *
 * @param {string} cachePrefix - "cache"
 * @param {string} namespace   - "user"
 * @param {string} [pattern]   - Optional sub-pattern (e.g. "profile:*")
 * @returns {string}           - e.g. "cache:user:*" or "cache:user:profile:*"
 */
function buildScanPattern(cachePrefix, namespace, pattern) {
  const base = `${cachePrefix}:${namespace}:`;
  return pattern ? `${base}${pattern}` : `${base}*`;
}

/**
 * Strip the full Redis prefix from a stored key to return the raw key name.
 * Used in listAllKeys() to return clean keys back to the caller.
 *
 * @param {string} cachePrefix - "cache"
 * @param {string} namespace   - "user"
 * @param {string} fullKey     - "cache:user:profile:user-100"
 * @returns {string}           - "profile:user-100"
 */
function stripPrefix(cachePrefix, namespace, fullKey) {
  const prefix = `${cachePrefix}:${namespace}:`;
  return fullKey.startsWith(prefix) ? fullKey.slice(prefix.length) : fullKey;
}

module.exports = { buildKey, buildRedisKey, buildScanPattern, stripPrefix };
