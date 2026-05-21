/**
 * Rate Limit Logger
 *
 * Structured, console-based logging hooks for rate limiting events.
 * All logs are JSON-formatted for easy ingestion by log aggregators
 * (Datadog, Elastic, CloudWatch, etc.) without any extra library.
 *
 * How to extend:
 *   - Replace console.log with your logger (winston, pino) — same interface
 *   - Add metrics emission (Prometheus, StatsD) inside these hooks
 *   - Add alerting (PagerDuty, Slack webhook) inside onLimitReached hook
 *
 * Log levels:
 *   info  — normal rate limit check passed
 *   warn  — rate limit exceeded (client blocked)
 *   error — store/Redis error
 *   debug — verbose per-request tracing (only in development)
 */

/**
 * Log when a rate limit is exceeded (client blocked with 429).
 * Always logged in all environments.
 *
 * @param {object} params
 * @param {string} params.key       - Rate limit key (IP, userId, etc.)
 * @param {string} params.strategy  - Strategy used
 * @param {number} params.limit     - Configured limit
 * @param {number} params.count     - Current count
 * @param {string} params.path      - Request path
 * @param {string} params.method    - HTTP method
 * @param {string} [params.store]   - Store used (redis/memory)
 */
function logRateLimitExceeded({ key, strategy, limit, count, path, method, store }) {
  console.warn(
    JSON.stringify({
      level: "warn",
      service: "rate-limit",
      event: "limit_exceeded",
      key,
      strategy,
      limit,
      count,
      path,
      method,
      store: store || "redis",
      timestamp: new Date().toISOString(),
    })
  );
}

/**
 * Log when a rate limit check passes (request allowed).
 * Only logs in development to avoid production log noise.
 *
 * @param {object} params
 */
function logRateLimitCheck({ key, strategy, remaining, path, method }) {
  if (process.env.NODE_ENV !== "development") return;

  console.log(
    JSON.stringify({
      level: "debug",
      service: "rate-limit",
      event: "limit_check_passed",
      key,
      strategy,
      remaining,
      path,
      method,
      timestamp: new Date().toISOString(),
    })
  );
}

/**
 * Log when the primary store (Redis) fails and fallback is used.
 *
 * @param {object} params
 * @param {Error}  params.error
 * @param {string} params.fallback - The fallback store used
 */
function logStoreFallback({ error, fallback }) {
  console.warn(
    JSON.stringify({
      level: "warn",
      service: "rate-limit",
      event: "store_fallback",
      message: `Primary store unavailable. Falling back to ${fallback}.`,
      error: error.message,
      fallback,
      timestamp: new Date().toISOString(),
    })
  );
}

/**
 * Log a store error when no fallback is available.
 *
 * @param {object} params
 * @param {Error}  params.error
 * @param {string} params.path
 */
function logStoreError({ error, path }) {
  console.error(
    JSON.stringify({
      level: "error",
      service: "rate-limit",
      event: "store_error",
      message: "Rate limit store error — request passed through without limiting.",
      error: error.message,
      path,
      timestamp: new Date().toISOString(),
    })
  );
}

module.exports = {
  logRateLimitExceeded,
  logRateLimitCheck,
  logStoreFallback,
  logStoreError,
};
