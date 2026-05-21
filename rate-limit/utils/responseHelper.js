/**
 * Response Helper
 *
 * Centralized, standard HTTP response formatting for rate limiting events.
 * Ensures all rate limit responses across the application are consistent.
 *
 * Headers set on EVERY response (including allowed requests):
 *   X-RateLimit-Limit     — configured max requests
 *   X-RateLimit-Remaining — requests left in current window
 *   X-RateLimit-Reset     — Unix timestamp (seconds) when window resets
 *
 * Additional header on 429 responses:
 *   Retry-After — seconds to wait before retrying (RFC 7231 compliant)
 */

/**
 * Set standard rate limit headers on every response, whether allowed or not.
 * This lets clients show usage meters even before they're blocked.
 *
 * @param {import('express').Response} res
 * @param {import('../core/RateLimiter').RateLimitResult} result
 */
function setRateLimitHeaders(res, result) {
  res.setHeader("X-RateLimit-Limit", result.limit);
  res.setHeader("X-RateLimit-Remaining", result.remaining);
  res.setHeader(
    "X-RateLimit-Reset",
    Math.floor(result.resetAt.getTime() / 1000) // Unix seconds
  );
}

/**
 * Send a standardized 429 Too Many Requests response.
 *
 * Response body:
 * {
 *   "success": false,
 *   "error": "Too Many Requests",
 *   "message": "Rate limit exceeded. Please wait 30 seconds before retrying.",
 *   "rateLimitInfo": {
 *     "limit": 100,
 *     "remaining": 0,
 *     "retryAfter": 30,
 *     "resetAt": "2024-01-01T00:01:00.000Z"
 *   }
 * }
 *
 * @param {import('express').Response} res
 * @param {import('../core/RateLimiter').RateLimitResult} result
 * @param {number} statusCode - HTTP status (default: 429)
 */
function sendRateLimitExceeded(res, result, statusCode = 429) {
  // Retry-After header (RFC 7231 §7.1.3) — tells clients how long to wait
  res.setHeader("Retry-After", result.retryAfter);

  return res.status(statusCode).json({
    success: false,
    error: "Too Many Requests",
    message: `Rate limit exceeded. Please wait ${result.retryAfter} second${result.retryAfter === 1 ? "" : "s"} before retrying.`,
    rateLimitInfo: {
      limit: result.limit,
      remaining: result.remaining,
      retryAfter: result.retryAfter,
      resetAt: result.resetAt.toISOString(),
    },
  });
}

/**
 * Send a 503 Service Unavailable when the store (Redis) has an error
 * and no fallback is available.
 *
 * @param {import('express').Response} res
 * @param {Error} error
 */
function sendStoreError(res, error) {
  return res.status(503).json({
    success: false,
    error: "Service Unavailable",
    message: "Rate limiting is temporarily unavailable. Please try again shortly.",
    // Never expose internal error details to clients in production
    ...(process.env.NODE_ENV !== "production" && {
      debug: error.message,
    }),
  });
}

module.exports = {
  setRateLimitHeaders,
  sendRateLimitExceeded,
  sendStoreError,
};
