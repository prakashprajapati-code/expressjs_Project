/**
 * RedisStore
 *
 * Primary backing store for all rate limiting strategies.
 * All operations use atomic Lua scripts to prevent race conditions
 * on distributed servers sharing the same Redis instance.
 *
 * Lua scripts run atomically on the Redis server — no other client
 * can read/modify the key between our read and write operations.
 */


const { defaults } = require("../config/rateLimitConfig");



// ─── Lua Scripts (loaded once, cached by Redis via SHA) ─────────────────────

/**
 * Fixed Window: Increment counter, set TTL only on first request.
 * KEYS[1] = rate limit key
 * ARGV[1] = window TTL in seconds
 * Returns: current request count (integer)
 */
const FIXED_WINDOW_SCRIPT = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end
  return count
`;

/**
 * Sliding Window: Sorted set approach.
 * Adds current timestamp as member+score, removes old entries outside window,
 * counts remaining entries.
 * KEYS[1] = rate limit key (sorted set)
 * ARGV[1] = current timestamp (milliseconds)
 * ARGV[2] = window size (milliseconds) — oldest allowed timestamp = now - window
 * ARGV[3] = window TTL in seconds (for key expiry)
 * Returns: current request count (integer)
 */
const SLIDING_WINDOW_SCRIPT = `
  local now = tonumber(ARGV[1])
  local window_ms = tonumber(ARGV[2])
  local ttl = tonumber(ARGV[3])
  local oldest = now - window_ms

  -- Remove entries outside the sliding window
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', oldest)

  -- Add current request (member = timestamp:random suffix to avoid collisions)
  redis.call('ZADD', KEYS[1], now, now .. ':' .. math.random(1, 1000000))

  -- Refresh TTL so key doesn't linger after all requests age out
  redis.call('EXPIRE', KEYS[1], ttl)

  -- Return current count in window
  return redis.call('ZCARD', KEYS[1])
`;

/**
 * Token Bucket: Refill tokens based on elapsed time, then try to consume one.
 * KEYS[1] = rate limit key (Redis hash: fields "tokens" and "lastRefill")
 * ARGV[1] = bucket capacity (max tokens)
 * ARGV[2] = refill rate (tokens per second)
 * ARGV[3] = current timestamp (milliseconds)
 * ARGV[4] = TTL in seconds
 * Returns: table [allowed (0|1), remaining_tokens]
 */
const TOKEN_BUCKET_SCRIPT = `
  local capacity = tonumber(ARGV[1])
  local refill_rate = tonumber(ARGV[2])
 cal now = tonumber(ARGV[3]) lo
  local ttl = tonumber(ARGV[4])

  local bucket = redis.call('HMGET', KEYS[1], 'tokens', 'lastRefill')
  local tokens = tonumber(bucket[1])
  local last_refill = tonumber(bucket[2])

  -- First request: initialize bucket to full capacity
  if tokens == nil then
    tokens = capacity
    last_refill = now
  else
    -- Calculate tokens to add based on elapsed time
    local elapsed_seconds = (now - last_refill) / 1000
    local tokens_to_add = elapsed_seconds * refill_rate
    tokens = math.min(capacity, tokens + tokens_to_add)
    last_refill = now
  end

  local allowed = 0
  if tokens >= 1 then
    tokens = tokens - 1
    allowed = 1
  end

  -- Store updated bucket state
  redis.call('HMSET', KEYS[1], 'tokens', tokens, 'lastRefill', last_refill)
  redis.call('EXPIRE', KEYS[1], ttl)

  return {allowed, math.floor(tokens)}
`;

/**
 * Leaky Bucket: Queue-based, constant-drain rate limiting.
 * Uses a Redis Hash to track queue state without storing individual timestamps.
 *
 * KEYS[1] = rate limit key (Redis hash: fields "queueSize" and "lastDrain")
 * ARGV[1] = bucket capacity (max queue depth — requests that can be buffered)
 * ARGV[2] = leak rate (requests drained per second = limit / window)
 * ARGV[3] = current timestamp (milliseconds)
 * ARGV[4] = TTL in seconds
 * Returns: table [allowed (0|1), current_queue_size]
 */
const LEAKY_BUCKET_SCRIPT = `
  local capacity   = tonumber(ARGV[1])
  local leak_rate  = tonumber(ARGV[2])
  local now        = tonumber(ARGV[3])
  local ttl        = tonumber(ARGV[4])

  local data       = redis.call('HMGET', KEYS[1], 'queueSize', 'lastDrain')
  local queue_size = tonumber(data[1]) or 0
  local last_drain = tonumber(data[2]) or now

  -- Drain: calculate how many requests have leaked since last check
  local elapsed_seconds = (now - last_drain) / 1000
  local leaked = math.floor(elapsed_seconds * leak_rate)

  if leaked > 0 then
    queue_size = math.max(0, queue_size - leaked)
    -- Advance lastDrain by the exact time the leaked items consumed
    last_drain = last_drain + math.floor((leaked / leak_rate) * 1000)
  end

  -- Enqueue: allow if queue has space
  local allowed = 0
  if queue_size < capacity then
    queue_size = queue_size + 1
    allowed = 1
  end

  redis.call('HMSET', KEYS[1], 'queueSize', queue_size, 'lastDrain', last_drain)
  redis.call('EXPIRE', KEYS[1], ttl)

  return {allowed, queue_size}
`;



class RedisStore {
  /**
   * @param {import('ioredis').Redis} client - Injected Redis client (singleton)
   */
  constructor(client) {
    if (!client) {
      throw new Error("RedisStore requires a Redis client instance");
    }
    this.client = client;   // ioredis instance — has .eval(), .ttl(), .status
    this.keyPrefix = defaults.keyPrefix;
  }

  /**
   * Build a namespaced Redis key to avoid collisions with other app data.
   * @param {string} strategy - Strategy short name (fw, sw, tb)
   * @param {string} identifier - The rate limit key (IP, userId, etc.)
   * @returns {string}
   */
  buildKey(strategy, identifier) {
    // Sanitize identifier to prevent Redis key injection via crafted user inputs
    const sanitized = String(identifier).replace(/[^a-zA-Z0-9._@:-]/g, "_");
    return `${this.keyPrefix}:${strategy}:${sanitized}`;
  }

  /**
   * Fixed Window: increment counter in current window.
   * @param {string} identifier
   * @param {number} windowSeconds
   * @returns {Promise<{count: number, ttl: number}>}
   */
  async fixedWindowIncrement(identifier, windowSeconds) {
    const key = this.buildKey("fw", identifier);
    const count = await this.client.eval(
      FIXED_WINDOW_SCRIPT,
      1,
      key,
      windowSeconds
    );
    // Get remaining TTL so we can tell clients when the window resets
    const ttl = await this.client.ttl(key);
    return { count, ttl: ttl > 0 ? ttl : windowSeconds };
  }

  /**
   * Sliding Window: add timestamp to sorted set, count entries in window.
   * @param {string} identifier
   * @param {number} windowSeconds
   * @returns {Promise<{count: number}>}
   */
  async slidingWindowIncrement(identifier, windowSeconds) {
    const key = this.buildKey("sw", identifier);
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    // TTL = window + small buffer so the set doesn't linger after entries expire
    const ttl = windowSeconds + 5;

    const count = await this.client.eval(
      SLIDING_WINDOW_SCRIPT,
      1,
      key,
      now,
      windowMs,
      ttl
    );
    return { count };
  }

  /**
   * Token Bucket: refill and consume a token.
   * @param {string} identifier
   * @param {number} capacity - Max tokens (= burst limit)
   * @param {number} refillRate - Tokens per second
   * @param {number} windowSeconds - TTL for the bucket key
   * @returns {Promise<{allowed: boolean, remaining: number}>}
   */
  async tokenBucketConsume(identifier, capacity, refillRate, windowSeconds) {
    const key = this.buildKey("tb", identifier);
    const now = Date.now();

    const result = await this.client.eval(
      TOKEN_BUCKET_SCRIPT,
      1,
      key,
      capacity,
      refillRate,
      now,
      windowSeconds
    );
    return {
      allowed: result[0] === 1,
      remaining: result[1],
    };
  }

  /**
   * Leaky Bucket: drain at constant rate, enqueue if space available.
   * @param {string} identifier
   * @param {number} capacity  - Max queue depth (= limit option)
   * @param {number} leakRate  - Requests drained per second (= limit / window)
   * @param {number} windowSeconds - TTL for the bucket key
   * @returns {Promise<{allowed: boolean, queueSize: number}>}
   */
  async leakyBucketQueue(identifier, capacity, leakRate, windowSeconds) {
    const key = this.buildKey("lb", identifier);
    const now = Date.now();

    const result = await this.client.eval(
      LEAKY_BUCKET_SCRIPT,
      1,
      key,
      capacity,
      leakRate,
      now,
      windowSeconds
    );
    return {
      allowed: result[0] === 1,
      queueSize: result[1],
    };
  }

  /**
   * Used by middleware to decide whether to fall back to MemoryStore.
   * @returns {boolean}
   */
  isConnected() {
    return this.client.status === "ready";
  }
}

module.exports = RedisStore;
