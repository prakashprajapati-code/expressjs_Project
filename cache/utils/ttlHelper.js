/**
 * TTL Helper
 *
 * Utility functions for TTL calculations used by ObjectCache and RedisCache.
 * Centralises all Date.now() arithmetic to keep implementation classes clean.
 */

/**
 * Calculate the absolute expiry timestamp (ms) from a TTL in seconds.
 * Returns null when ttl is 0 or falsy — meaning no expiry.
 *
 * @param {number} ttlSeconds - TTL in seconds; 0 = no expiry
 * @returns {number|null}     - Unix ms timestamp, or null
 *
 * @example
 * toExpiresAt(60)   // → Date.now() + 60000
 * toExpiresAt(0)    // → null  (permanent)
 * toExpiresAt(null) // → null  (permanent)
 */
function toExpiresAt(ttlSeconds) {
  if (!ttlSeconds || ttlSeconds <= 0) return null;
  return Date.now() + ttlSeconds * 1000;
}

/**
 * Calculate remaining TTL in seconds from an absolute expiry timestamp.
 *
 * Return values follow Redis TTL semantics:
 *   -1 → key exists with no expiry (expiresAt === null)
 *    0 → key does not exist OR has expired
 *    N → positive seconds remaining
 *
 * @param {number|null} expiresAt - Unix ms timestamp or null
 * @returns {number}
 */
function remainingTTL(expiresAt) {
  if (expiresAt === null) return -1;
  const remaining = Math.ceil((expiresAt - Date.now()) / 1000);
  return remaining > 0 ? remaining : 0;
}

/**
 * Check whether an entry is expired.
 *
 * @param {number|null} expiresAt - Unix ms timestamp or null
 * @returns {boolean} - true if the entry has expired and should be evicted
 */
function isExpired(expiresAt) {
  if (expiresAt === null) return false;
  return Date.now() > expiresAt;
}

/**
 * Resolve the effective TTL for a setKey() call.
 * Priority: explicit ttl arg → instance defaultTTL → config default
 *
 * @param {number|undefined} ttl        - Caller-provided TTL (may be undefined)
 * @param {number}           defaultTTL - Instance default (from constructor options)
 * @returns {number}                    - Resolved TTL in seconds (0 = no expiry)
 */
function resolveTTL(ttl, defaultTTL) {
  if (ttl !== undefined && ttl !== null) return ttl;
  return defaultTTL;
}

module.exports = { toExpiresAt, remainingTTL, isExpired, resolveTTL };
