/**
 * Cache Module — Public API
 *
 * Single import point for the entire cache system.
 * Import only what you need — tree-shake unfriendly deps stay out of your bundle.
 *
 * ─── Quick Start ────────────────────────────────────────────────────────────
 *
 * // Map-based in-memory cache (no Redis required)
 * const { ObjectCache } = require('./cache');
 * const cache = new ObjectCache({ namespace: 'user', defaultTTL: 60 });
 * await cache.setKey('profile:100', { name: 'Alice' });
 * const data = await cache.getKey('profile:100');   // → { name: 'Alice' }
 *
 * // Redis-backed distributed cache
 * const { RedisCache } = require('./cache');
 * const redisClient = require('./db/redis');
 * const cache = new RedisCache({ namespace: 'user', client: redisClient });
 *
 * // Environment-driven factory (swap backend via CACHE_BACKEND env var)
 * const { createCache } = require('./cache');
 * const cache = createCache('redis', { namespace: 'user', client: redisClient });
 * // or: createCache('memory', { namespace: 'session' })
 *
 * // Debug inspection (works with both ObjectCache and RedisCache)
 * const { CacheInspector } = require('./cache');
 * const inspector = new CacheInspector(cache);
 * await inspector.showStats();
 * await inspector.listAllKeys();
 * await inspector.showCacheFlow('profile:100');
 * await inspector.showMemoryUsage();
 * await inspector.showRateLimitStatus('192.168.1.1');
 *
 * ────────────────────────────────────────────────────────────────────────────
 */

const ObjectCache      = require("./implementations/ObjectCache");
const RedisCache       = require("./implementations/RedisCache");
const BaseCache        = require("./core/BaseCache");
const CacheInspector   = require("./debug/CacheInspector");
const JsonSerializer   = require("./core/serializers/JsonSerializer");
const MsgPackSerializer = require("./core/serializers/MsgPackSerializer");
const { defaults, BACKENDS, NAMESPACES, TTL } = require("./config/cacheConfig");

/**
 * Factory function — creates the right cache backend based on type string.
 * Driven by the CACHE_BACKEND environment variable or explicit type argument.
 *
 * @param {string} [type]    - "memory" | "redis"  (default: from CACHE_BACKEND env or "memory")
 * @param {object} [options] - Constructor options passed to ObjectCache or RedisCache
 * @returns {ObjectCache|RedisCache}
 *
 * @example
 * // Always memory
 * createCache('memory', { namespace: 'user' })
 *
 * // Always Redis
 * createCache('redis', { namespace: 'user', client: redisClient })
 *
 * // Env-driven — switch between memory/redis without code changes
 * createCache(process.env.CACHE_BACKEND, { namespace: 'user', client: redisClient })
 */
function createCache(type, options = {}) {
  const backend = type || defaults.backend;


  if (backend === BACKENDS.REDIS) {
    options.client = require('../db/redis')
    return new RedisCache(options);
  }
  return new ObjectCache(options);
}

const CacheRateLimitStore = require("./CacheRateLimitStore");

module.exports = {
  // ── Core classes ──────────────────────────────────────────────────────────
  BaseCache,
  ObjectCache,
  RedisCache,

  // ── Inspection ────────────────────────────────────────────────────────────
  CacheInspector,

  // ── Rate-limit adapter ────────────────────────────────────────────────────
  CacheRateLimitStore,

  // ── Serializers ───────────────────────────────────────────────────────────
  JsonSerializer,
  MsgPackSerializer,

  // ── Factory ───────────────────────────────────────────────────────────────
  createCache,

  // ── Config constants ──────────────────────────────────────────────────────
  BACKENDS,
  NAMESPACES,
  TTL,
  defaults,
};
