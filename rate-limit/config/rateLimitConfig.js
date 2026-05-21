/**
 * Rate Limit Configuration
 *
 * Centralized, environment-driven configuration for the rate limiting module.
 * Override any value via environment variables — no code changes needed.
 *
 * Environment Variables:
 *   RATE_LIMIT_STORE          - "redis" | "memory"  (default: "redis")
 *   RATE_LIMIT_STRATEGY       - "sliding-window" | "fixed-window" | "token-bucket" | "leaky-bucket" (default: "sliding-window")
 *   RATE_LIMIT_DEFAULT_LIMIT  - integer (default: 100)
 *   RATE_LIMIT_DEFAULT_WINDOW - seconds (default: 60)
 *   RATE_LIMIT_KEY_PREFIX     - Redis key namespace prefix (default: "rl")
 *   TRUST_PROXY               - "true" | "false"  (default: "false")
 *                               Set to "true" when behind Nginx/load balancer
 */

const STRATEGIES = Object.freeze({
  FIXED_WINDOW: "fixed-window",
  SLIDING_WINDOW: "sliding-window",
  TOKEN_BUCKET: "token-bucket",
  LEAKY_BUCKET: "leaky-bucket",
});

const STORES = Object.freeze({
  REDIS: "redis",
  MEMORY: "memory",
});

const defaults = Object.freeze({
  // Which backing store to use for rate limit counters
  store: process.env.RATE_LIMIT_STORE || STORES.REDIS,

  // Default rate limiting algorithm when none is specified in rateLimit()
  strategy: process.env.RATE_LIMIT_STRATEGY || STRATEGIES.SLIDING_WINDOW,

  // Maximum requests allowed within the window
  limit: parseInt(process.env.RATE_LIMIT_DEFAULT_LIMIT, 10) || 100,

  // Time window in seconds
  window: parseInt(process.env.RATE_LIMIT_DEFAULT_WINDOW, 10) || 60,

  // Redis key namespace — change this to isolate different app environments
  keyPrefix: process.env.RATE_LIMIT_KEY_PREFIX || "rl",

  /**
   * Trust X-Forwarded-For header for IP extraction.
   * Set to true ONLY when your app is behind a trusted reverse proxy (Nginx, AWS ALB, etc.).
   * If false, req.socket.remoteAddress is used directly.
   * Security risk: malicious clients can spoof X-Forwarded-For if proxy is not trusted.
   */
  trustProxy: process.env.TRUST_PROXY === "true",

  // HTTP status code returned when limit is exceeded
  statusCode: 429,

  // Custom message on rate limit exceeded
  message: "Too Many Requests",
});

module.exports = { defaults, STRATEGIES, STORES };
