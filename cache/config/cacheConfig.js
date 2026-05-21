/**
 * Cache Configuration
 *
 * Centralised, environment-driven configuration for the cache module.
 * Override any value via environment variables — no code changes needed.
 *
 * Environment Variables:
 *   CACHE_DEFAULT_TTL        - default TTL in seconds          (default: 60)
 *   CACHE_CLEANUP_PERIOD_MS  - ObjectCache sweep interval ms   (default: 60000)
 *   CACHE_KEY_PREFIX         - top-level Redis key prefix      (default: "cache")
 *   CACHE_BACKEND            - "memory" | "redis"              (default: "memory")
 *   CACHE_DEBUG              - "true" | "false"                (default: "false")
 *
 * Key prefix ownership (hard rule, never mixed):
 *   "cache:" → this module
 *   "rl:"    → rate-limit module (unchanged)
 */

const BACKENDS = Object.freeze({
  MEMORY: "memory",
  REDIS:  "redis",
});

/** Predefined namespace constants — use these instead of raw strings. */
const NAMESPACES = Object.freeze({
  USER:    "user",
  SESSION: "session",
  PRODUCT: "product",
  SEARCH:  "search",
  GENERIC: "generic",
});

/** Predefined TTL presets in seconds. */
const TTL = Object.freeze({
  USER_PROFILE:   300,   // 5 minutes
  SESSION:        3600,  // 1 hour — matches JWT expiry
  SEARCH_RESULTS: 60,    // 1 minute
  AGGREGATES:     120,   // 2 minutes
  NO_EXPIRY:      0,     // permanent — must be explicit, never accidental
});

const defaults = Object.freeze({
  // Default TTL when no ttl is passed to setKey()
  defaultTTL: parseInt(process.env.CACHE_DEFAULT_TTL, 10) || 60,

  // ObjectCache: interval between expired-entry sweep runs (milliseconds)
  cleanupPeriodMs: parseInt(process.env.CACHE_CLEANUP_PERIOD_MS, 10) || 60_000,

  // Top-level Redis key prefix — separates cache keys from "rl:" rate-limit keys
  keyPrefix: process.env.CACHE_KEY_PREFIX || "cache",

  // Default backing store when using the createCache() factory
  backend: process.env.CACHE_BACKEND || BACKENDS.MEMORY,

  // Enable verbose debug logging (CACHE_HIT, CACHE_GET suppressed in prod)
  debug: process.env.CACHE_DEBUG === "true",
});

module.exports = { defaults, BACKENDS, NAMESPACES, TTL };
