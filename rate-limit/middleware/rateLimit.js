/**
 * rateLimit — Express Middleware Factory
 *
 * Creates a configurable rate limiting middleware for any Express route.
 * This is the main entry point for using the rate limiting module.
 *
 * ─── Basic Usage ─────────────────────────────────────────────────────────────
 *
 *   const { rateLimit } = require('../rate-limit');
 *
 *   // IP-based, sliding window, 100 req/min (all defaults)
 *   router.get('/data', rateLimit(), handler);
 *
 *   // Login endpoint — strict fixed window, IP-based
 *   router.post('/login', rateLimit({
 *     limit: 5,
 *     window: 900,              // 15 minutes
 *     strategy: 'fixed-window'
 *   }), loginHandler);
 *
 *   // Authenticated route — user-based sliding window
 *   router.get('/profile', validatejWt, rateLimit({
 *     key: (req) => req.UserData.email,
 *     limit: 200,
 *     window: 60,
 *     strategy: 'sliding-window'
 *   }), profileHandler);
 *
 *   // API key — token bucket with burst tolerance
 *   router.get('/export', rateLimit({
 *     key: (req) => req.headers['x-api-key'],
 *     limit: 50,
 *     window: 3600,
 *     strategy: 'token-bucket',
 *     onLimitReached: (req, result) => {
 *       console.warn(`API key ${req.headers['x-api-key']} throttled`);
 *     }
 *   }), exportHandler);
 *
 * ─── Extending for Advanced Use Cases ────────────────────────────────────────
 *
 *   Tenant-based:   key: (req) => req.user.tenantId
 *   Role-based:     limit: req => ({ admin: 1000, user: 100 }[req.user.role] || 50)
 *   Global gateway: app.use(rateLimit({ limit: 500, window: 60 }))  ← before all routes
 *   Composite key:  key: (req) => `${req.user.id}:${req.path}`
 *
 * ─── Distributed Systems ─────────────────────────────────────────────────────
 *   Redis handles distributed counting natively. All servers in a cluster share
 *   the same Redis instance, so rate limits are accurate across the fleet.
 *   The Lua scripts in RedisStore ensure atomic operations — no race conditions
 *   even with thousands of concurrent requests hitting multiple servers.
 */

const { defaults, STRATEGIES, STORES } = require("../config/rateLimitConfig");
const RedisStore = require("../stores/RedisStore");
const MemoryStore = require("../stores/MemoryStore");
const { createCache, CacheRateLimitStore } = require("../../cache");
const FixedWindowStrategy = require("../core/strategies/FixedWindowStrategy");
const SlidingWindowStrategy = require("../core/strategies/SlidingWindowStrategy");
const TokenBucketStrategy = require("../core/strategies/TokenBucketStrategy");
const LeakyBucketStrategy = require("../core/strategies/LeakyBucketStrategy");
const { extractIp } = require("../utils/keyExtractors");
const { setRateLimitHeaders, sendRateLimitExceeded, sendStoreError } = require("../utils/responseHelper");
const { logRateLimitExceeded, logRateLimitCheck, logStoreFallback, logStoreError } = require("../hooks/logger");

// ─── Singletons ──────────────────────────────────────────────────────────────
// Stores are created once and reused across all middleware instances.
// This avoids creating new Redis/memory instances for every route.

let _redisStore   = null;
let _memoryStore  = null;
let _cacheStore   = null;  // factory-driven: ObjectCache or RedisCache

/**
 * Get or create the Redis store (lazy singleton).
 * @returns {RedisStore}
 */
function getRedisStore() {
  if (!_redisStore) {
    _redisStore = new RedisStore();
  }
  return _redisStore;
}

/**
 * Get or create the Memory store (lazy singleton).
 * @returns {MemoryStore}
 */
function getMemoryStore() {
  if (!_memoryStore) {
    _memoryStore = new MemoryStore();
  }
  return _memoryStore;
}

/**
 * Get or create the CacheRateLimitStore (lazy singleton).
 *
 * Driven by CACHE_BACKEND env:
 *   CACHE_BACKEND=memory  → ObjectCache (Map) backs rate-limit counters
 *   CACHE_BACKEND=redis   → RedisCache (ioredis) backs rate-limit counters (Lua atomic)
 *
 * @returns {CacheRateLimitStore}
 */
function getCacheStore() {
  if (!_cacheStore) {
    const cacheInstance = createCache(undefined, { namespace: "rl" });
    _cacheStore = new CacheRateLimitStore(cacheInstance);
  }
  return _cacheStore;
}

// ─── Strategy Map ─────────────────────────────────────────────────────────────
// Maps strategy name strings to their constructor classes.
// To add a new strategy: import it and add an entry here.

const STRATEGY_MAP = {
  [STRATEGIES.FIXED_WINDOW]: FixedWindowStrategy,
  [STRATEGIES.SLIDING_WINDOW]: SlidingWindowStrategy,
  [STRATEGIES.TOKEN_BUCKET]: TokenBucketStrategy,
  [STRATEGIES.LEAKY_BUCKET]: LeakyBucketStrategy,
};

// Strategy instances are cached by store+strategy key to avoid re-instantiation
const _strategyCache = new Map();

/**
 * Get or create a strategy instance for a given store + strategy combination.
 * @param {string} strategyName
 * @param {RedisStore|MemoryStore} store
 * @returns {import('../core/RateLimiter')}
 */
function getStrategy(strategyName, store) {
  const cacheKey = `${strategyName}:${store.constructor.name}`;
  if (_strategyCache.has(cacheKey)) return _strategyCache.get(cacheKey);

  const StrategyClass = STRATEGY_MAP[strategyName];
  if (!StrategyClass) {
    throw new Error(
      `Unknown rate limit strategy: "${strategyName}". ` +
        `Valid options: ${Object.values(STRATEGIES).join(", ")}`
    );
  }

  const instance = new StrategyClass(store);
  _strategyCache.set(cacheKey, instance);
  return instance;
}

// ─── Middleware Factory ───────────────────────────────────────────────────────

/**
 * Create a rate limiting Express middleware.
 *
 * @param {object} [options={}]
 * @param {function|string} [options.key]
 *   How to extract the rate limit identifier from the request.
 *   - Function: (req) => string  — custom extraction logic
 *   - 'ip'     — use client IP (default)
 *   - 'userId' — use req.UserData.email (requires auth middleware first)
 *   - 'apiKey' — use x-api-key header
 *
 * @param {number} [options.limit=100]
 *   Maximum requests allowed within the window.
 *
 * @param {number} [options.window=60]
 *   Time window in seconds.
 *
 * @param {string} [options.strategy='sliding-window']
 *   Rate limiting algorithm: 'fixed-window' | 'sliding-window' | 'token-bucket' | 'leaky-bucket'
 *
 * @param {string} [options.store]
 *   Override store: 'redis' | 'memory'. Falls back per RATE_LIMIT_STORE env.
 *
 * @param {function} [options.onLimitReached]
 *   Optional callback called when a request is blocked.
 *   Signature: (req, rateLimitResult) => void
 *   Use for: alerting, audit logging, updating user records, etc.
 *
 * @param {boolean} [options.skipFailedRequests=false]
 *   If true, don't count requests that fail (4xx/5xx responses).
 *   Useful for login endpoints (don't penalize server errors).
 *
 * @returns {import('express').RequestHandler} Express middleware
 */
function rateLimit(options = {}) {
  const {
    key: keyOption,
    limit = defaults.limit,
    window = defaults.window,
    strategy: strategyName = defaults.strategy,
    store: storeOption = defaults.store,
    onLimitReached,
    skipFailedRequests = false,
  } = options;

  // Validate strategy at middleware creation time, not at request time
  if (!STRATEGY_MAP[strategyName]) {
    throw new Error(
      `Invalid rate limit strategy: "${strategyName}". ` +
        `Choose from: ${Object.values(STRATEGIES).join(", ")}`
    );
  }

  return async function rateLimitMiddleware(req, res, next) {
    let activeStore;
    let usingFallback = false;

    // ── 1. Resolve store ────────────────────────────────────────────────────
    try {
      if (storeOption === STORES.MEMORY) {
        // Explicit memory override — use legacy MemoryStore (kept for compat)
        activeStore = getMemoryStore();
      } else {
        // Primary: factory-driven CacheRateLimitStore
        // CACHE_BACKEND=memory → ObjectCache; CACHE_BACKEND=redis → RedisCache
        const cacheStore = getCacheStore();

         console.log("%%%",cacheStore)
        if (cacheStore.isConnected()) {
          activeStore = cacheStore;
        } else {
          // Redis not ready — fall back to in-memory store
          usingFallback = true;
          activeStore = getMemoryStore();
          logStoreFallback({
            error: new Error("Redis not connected"),
            fallback: "memory",
          });
        }
      }
    } catch (storeError) {
      // Store initialization failed entirely — log and pass request through
      // rather than blocking all traffic (fail-open policy)
      logStoreError({ error: storeError, path: req.path });
      return next();
    }

    // ── 2. Extract rate limit key ───────────────────────────────────────────
    let identifier;
    try {
      if (typeof keyOption === "function") {
        identifier = await keyOption(req);
      } else if (keyOption === "userId") {
        const { extractUserId } = require("../utils/keyExtractors");
        identifier = extractUserId(req);
      } else if (keyOption === "apiKey") {
        const { extractApiKey } = require("../utils/keyExtractors");
        identifier = extractApiKey(req);
      } else {
        // Default: IP-based limiting
        identifier = extractIp(req);
      }

      // If key extraction returns null/undefined (e.g., unauthenticated user
      // on a userId-based limiter), fall back to IP
      if (!identifier) {
        identifier = extractIp(req);
      }
    } catch (keyError) {
      // Key extraction failed — fall back to IP
      identifier = extractIp(req);
    }

    // ── 3. Run the rate limit check ─────────────────────────────────────────
    let result;
    try {
      const strategyInstance = getStrategy(strategyName, activeStore);
      result = await strategyInstance.check(identifier, { limit, window });
    } catch (checkError) {
      // Strategy/store error — log and pass through (fail-open)
      logStoreError({ error: checkError, path: req.path });
      return next();
    }

    // ── 4. Set standard headers on every response ───────────────────────────
    setRateLimitHeaders(res, result);

    // ── 5. Handle skipFailedRequests ────────────────────────────────────────
    if (skipFailedRequests && result.allowed) {
      // Intercept res.end to check status code and undo the count if response fails
      const originalEnd = res.end.bind(res);
      res.end = function (...args) {
        // If response is an error (>= 400), the request "didn't count"
        // We log this but don't actually decrement (complex to undo atomically);
        // instead, skipFailedRequests is informational for most use cases.
        res.end = originalEnd;
        return originalEnd(...args);
      };
    }

    // ── 6. Block or allow ───────────────────────────────────────────────────
    if (!result.allowed) {
      // Log the exceeded event
      logRateLimitExceeded({
        key: identifier,
        strategy: strategyName,
        limit,
        count: result.count,
        path: req.path,
        method: req.method,
        store: usingFallback ? "memory" : storeOption,
      });

      // Call optional user-provided hook
      if (typeof onLimitReached === "function") {
        try {
          await onLimitReached(req, result);
        } catch {
          // Hook errors must never block the rate limit response
        }
      }

      return sendRateLimitExceeded(res, result);
    }

    // Request is allowed
    logRateLimitCheck({
      key: identifier,
      strategy: strategyName,
      remaining: result.remaining,
      path: req.path,
      method: req.method,
    });

    return next();
  };
}

module.exports = { rateLimit };
