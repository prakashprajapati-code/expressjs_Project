/**
 * Rate Limiting Module — Public API
 *
 * This is the single import point for the entire rate limiting module.
 * Consumers should only import from this file, not from internal submodules.
 *
 * Usage:
 *   const { rateLimit, STRATEGIES, STORES } = require('./rate-limit');
 *
 *   // Apply to a route (IP-based, sliding window, 100 req/60s by default)
 *   router.get('/data', rateLimit(), handler);
 *
 *   // Strict login protection
 *   router.post('/login', rateLimit({
 *     limit: 5,
 *     window: 900,
 *     strategy: STRATEGIES.FIXED_WINDOW
 *   }), loginHandler);
 *
 *   // User-based (requires auth middleware to run before this)
 *   router.get('/profile', validatejWt, rateLimit({
 *     key: (req) => req.UserData.email,
 *     limit: 200,
 *     window: 60,
 *     strategy: STRATEGIES.SLIDING_WINDOW
 *   }), profileHandler);
 *
 *   // Token bucket for API-key based clients
 *   router.get('/export', rateLimit({
 *     key: (req) => req.headers['x-api-key'],
 *     limit: 50,
 *     window: 3600,
 *     strategy: STRATEGIES.TOKEN_BUCKET
 *   }), exportHandler);
 *
 *   // Leaky bucket for steady-rate job/webhook dispatch
 *   router.post('/webhook', rateLimit({
 *     key: (req) => req.headers['x-webhook-id'],
 *     limit: 10,
 *     window: 60,
 *     strategy: STRATEGIES.LEAKY_BUCKET
 *   }), webhookHandler);
 */

const { rateLimit } = require("./middleware/rateLimit");
const { STRATEGIES, STORES } = require("./config/rateLimitConfig");

module.exports = {
  /**
   * Express middleware factory — main function to use in routes.
   * See middleware/rateLimit.js for full option documentation.
   */
  rateLimit,

  /**
   * Strategy name constants — use these instead of raw strings
   * to get autocomplete and avoid typos.
   *
   * STRATEGIES.FIXED_WINDOW   → 'fixed-window'
   * STRATEGIES.SLIDING_WINDOW → 'sliding-window'
   * STRATEGIES.TOKEN_BUCKET   → 'token-bucket'
   * STRATEGIES.LEAKY_BUCKET   → 'leaky-bucket'
   */
  STRATEGIES,

  /**
   * Store name constants.
   *
   * STORES.REDIS   → 'redis'
   * STORES.MEMORY  → 'memory'
   */
  STORES,
};
