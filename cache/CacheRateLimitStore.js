/**
 * CacheRateLimitStore
 *
 * Adapter that lets the rate-limit module use the cache module's backing store
 * (ObjectCache or RedisCache) as its data store — driven by the same
 * CACHE_BACKEND env variable that controls caching.
 *
 * Result: one env var controls everything.
 *   CACHE_BACKEND=memory  → rate-limit counters stored in Map  (ObjectCache)
 *   CACHE_BACKEND=redis   → rate-limit counters stored in Redis (RedisCache)
 *
 * Interface matches RedisStore / MemoryStore so the rate-limit strategies
 * work without changes.
 *
 * Atomicity:
 *   - ObjectCache (Map): JS is single-threaded — no race conditions
 *   - RedisCache: Lua scripts run via cache.client — fully atomic
 */

// ─── Lua Scripts (same as RedisStore — copied here so this adapter is self-contained) ──

const FIXED_WINDOW_SCRIPT = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end
  return count
`;

const SLIDING_WINDOW_SCRIPT = `
  local now = tonumber(ARGV[1])
  local window_ms = tonumber(ARGV[2])
  local ttl = tonumber(ARGV[3])
  local oldest = now - window_ms
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', oldest)
  redis.call('ZADD', KEYS[1], now, now .. ':' .. math.random(1, 1000000))
  redis.call('EXPIRE', KEYS[1], ttl)
  return redis.call('ZCARD', KEYS[1])
`;

const TOKEN_BUCKET_SCRIPT = `
  local capacity   = tonumber(ARGV[1])
  local refill_rate = tonumber(ARGV[2])
  local now        = tonumber(ARGV[3])
  local ttl        = tonumber(ARGV[4])
  local bucket     = redis.call('HMGET', KEYS[1], 'tokens', 'lastRefill')
  local tokens     = tonumber(bucket[1])
  local last_refill = tonumber(bucket[2])
  if tokens == nil then
    tokens = capacity
    last_refill = now
  else
    local elapsed = (now - last_refill) / 1000
    tokens = math.min(capacity, tokens + elapsed * refill_rate)
    last_refill = now
  end
  local allowed = 0
  if tokens >= 1 then
    tokens = tokens - 1
    allowed = 1
  end
  redis.call('HMSET', KEYS[1], 'tokens', tokens, 'lastRefill', last_refill)
  redis.call('EXPIRE', KEYS[1], ttl)
  return {allowed, math.floor(tokens)}
`;

const LEAKY_BUCKET_SCRIPT = `
  local capacity  = tonumber(ARGV[1])
  local leak_rate = tonumber(ARGV[2])
  local now       = tonumber(ARGV[3])
  local ttl       = tonumber(ARGV[4])
  local data      = redis.call('HMGET', KEYS[1], 'queueSize', 'lastDrain')
  local queue_size = tonumber(data[1]) or 0
  local last_drain = tonumber(data[2]) or now
  local elapsed   = (now - last_drain) / 1000
  local leaked    = math.floor(elapsed * leak_rate)
  if leaked > 0 then
    queue_size = math.max(0, queue_size - leaked)
    last_drain = last_drain + math.floor((leaked / leak_rate) * 1000)
  end
  local allowed = 0
  if queue_size < capacity then
    queue_size = queue_size + 1
    allowed = 1
  end
  redis.call('HMSET', KEYS[1], 'queueSize', queue_size, 'lastDrain', last_drain)
  redis.call('EXPIRE', KEYS[1], ttl)
  return {allowed, queue_size}
`;

// ─── CacheRateLimitStore ─────────────────────────────────────────────────────

class CacheRateLimitStore {
  /**
   * @param {import('../implementations/ObjectCache')|import('../implementations/RedisCache')} cacheInstance
   *   A cache instance created by createCache() factory.
   *   ObjectCache → in-memory rate limiting (Map-backed, single-process)
   *   RedisCache  → distributed rate limiting (Redis-backed, multi-process safe)
   */
  constructor(cacheInstance) {
    if (!cacheInstance) {
      throw new Error("CacheRateLimitStore requires a cache instance from createCache()");
    }
    this.cache   = cacheInstance;
    this.isRedis = cacheInstance.constructor.name === "RedisCache";
    this.keyPrefix = process.env.RATE_LIMIT_KEY_PREFIX || "rl";
  }

  /**
   * Build a namespaced key — same convention as RedisStore/MemoryStore.
   * e.g. "rl:fw:192.168.1.1"
   */
  buildKey(strategy, identifier) {
    const sanitized = String(identifier).replace(/[^a-zA-Z0-9._@:-]/g, "_");
    return `${this.keyPrefix}:${strategy}:${sanitized}`;
  }

  // ── Fixed Window ────────────────────────────────────────────────────────────

  async fixedWindowIncrement(identifier, windowSeconds) {
    const key = this.buildKey("fw", identifier);

    if (this.isRedis) {
      const count = await this.cache.client.eval(FIXED_WINDOW_SCRIPT, 1, key, windowSeconds);
      const ttl   = await this.cache.client.ttl(key);
      return { count, ttl: ttl > 0 ? ttl : windowSeconds };
    }

    // ObjectCache (Map) path
    let entry = await this.cache.getKey(key);
    if (!entry) entry = { count: 0, windowStart: Date.now() };
    entry.count += 1;
    await this.cache.setKey(key, entry, windowSeconds);
    const elapsed = Math.floor((Date.now() - entry.windowStart) / 1000);
    return { count: entry.count, ttl: Math.max(windowSeconds - elapsed, 1) };
  }

  // ── Sliding Window ──────────────────────────────────────────────────────────

  async slidingWindowIncrement(identifier, windowSeconds) {
    const key = this.buildKey("sw", identifier);

    if (this.isRedis) {
      const now      = Date.now();
      const windowMs = windowSeconds * 1000;
      const ttl      = windowSeconds + 5;
      const count    = await this.cache.client.eval(
        SLIDING_WINDOW_SCRIPT, 1, key, now, windowMs, ttl
      );
      return { count };
    }

    // ObjectCache (Map) path
    const now      = Date.now();
    const windowMs = windowSeconds * 1000;
    let timestamps = await this.cache.getKey(key) || [];
    timestamps = timestamps.filter((ts) => now - ts < windowMs);
    timestamps.push(now);
    await this.cache.setKey(key, timestamps, windowSeconds + 5);
    return { count: timestamps.length };
  }

  // ── Token Bucket ────────────────────────────────────────────────────────────

  async tokenBucketConsume(identifier, capacity, refillRate, windowSeconds) {
    const key = this.buildKey("tb", identifier);

    if (this.isRedis) {
      const now    = Date.now();
      const result = await this.cache.client.eval(
        TOKEN_BUCKET_SCRIPT, 1, key, capacity, refillRate, now, windowSeconds
      );
      return { allowed: result[0] === 1, remaining: result[1] };
    }

    // ObjectCache (Map) path
    const now = Date.now();
    let bucket = await this.cache.getKey(key);
    if (!bucket) {
      bucket = { tokens: capacity, lastRefill: now };
    } else {
      const elapsed = (now - bucket.lastRefill) / 1000;
      bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillRate);
      bucket.lastRefill = now;
    }
    let allowed = false;
    if (bucket.tokens >= 1) { bucket.tokens -= 1; allowed = true; }
    await this.cache.setKey(key, bucket, windowSeconds);
    return { allowed, remaining: Math.floor(bucket.tokens) };
  }

  // ── Leaky Bucket ────────────────────────────────────────────────────────────

  async leakyBucketQueue(identifier, capacity, leakRate, windowSeconds) {
    const key = this.buildKey("lb", identifier);

    if (this.isRedis) {
      const now    = Date.now();
      const result = await this.cache.client.eval(
        LEAKY_BUCKET_SCRIPT, 1, key, capacity, leakRate, now, windowSeconds
      );
      return { allowed: result[0] === 1, queueSize: result[1] };
    }

    // ObjectCache (Map) path
    const now = Date.now();
    let bucket = await this.cache.getKey(key);
    if (!bucket) {
      bucket = { queueSize: 0, lastDrain: now };
    } else {
      const elapsed = (now - bucket.lastDrain) / 1000;
      const leaked  = Math.floor(elapsed * leakRate);
      if (leaked > 0) {
        bucket.queueSize = Math.max(0, bucket.queueSize - leaked);
        bucket.lastDrain = bucket.lastDrain + Math.floor((leaked / leakRate) * 1000);
      }
    }
    let allowed = false;
    if (bucket.queueSize < capacity) { bucket.queueSize += 1; allowed = true; }
    await this.cache.setKey(key, bucket, windowSeconds);
    return { allowed, queueSize: bucket.queueSize };
  }

  // ── Connection check (mirrors RedisStore / MemoryStore interface) ───────────

  isConnected() {
    return this.isRedis ? this.cache.isConnected() : true;
  }
}

module.exports = CacheRateLimitStore;
