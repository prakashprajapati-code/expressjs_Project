/**
 * Application Cache Singletons
 *
 * Factory-driven: the backend (memory vs redis) is chosen automatically
 * from the CACHE_BACKEND environment variable — no code changes needed to swap.
 *
 * Usage in any controller/service:
 *   const { userCache, sessionCache } = require('../cache/cache');
 *
 *   await userCache.setKey('profile:100', data);
 *   const data = await userCache.getKey('profile:100');
 *
 * .env:
 *   CACHE_BACKEND=memory   → ObjectCache (Map, no Redis needed — for dev)
 *   CACHE_BACKEND=redis    → RedisCache  (distributed — for production)
 */

const { createCache, NAMESPACES, TTL } = require("./index");

// Redis client — only used when CACHE_BACKEND=redis
// Lazy require: won't crash on import if Redis is down when CACHE_BACKEND=memory
const getRedisClient = () => require("../db/redis");

const backend = process.env.CACHE_BACKEND || "memory";


// Shared options injected to every cache instance
const sharedOptions =
  backend === "redis"
    ? { client: getRedisClient() }  // Redis needs the ioredis client
    : {};                           // Memory needs nothing extra

// ── Cache Instances ──────────────────────────────────────────────────────────
// Each namespace is an isolated bucket — keys from userCache never collide
// with sessionCache even if the underlying backend is shared.

const userCache = createCache(backend, {
  ...sharedOptions,
  namespace: NAMESPACES.USER,
  defaultTTL: TTL.USER_PROFILE,   // 300s = 5 minutes
});

const sessionCache = createCache(backend, {
  ...sharedOptions,
  namespace: NAMESPACES.SESSION,
  defaultTTL: TTL.SESSION,        // 3600s = 1 hour
});

const searchCache = createCache(backend, {
  ...sharedOptions,
  namespace: NAMESPACES.SEARCH,
  defaultTTL: TTL.SEARCH_RESULTS, // 60s = 1 minute
});

const productCache = createCache(backend, {
  ...sharedOptions,
  namespace: NAMESPACES.PRODUCT,
  defaultTTL: TTL.AGGREGATES,     // 120s = 2 minutes (authors, books, lists)
});

module.exports = { userCache, sessionCache, searchCache, productCache };
