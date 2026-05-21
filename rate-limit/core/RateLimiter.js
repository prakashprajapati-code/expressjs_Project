/**
 * RateLimiter — Abstract Base Class
 *
 * Defines the contract that every rate limiting strategy must fulfill.
 * Enforces the Dependency Injection pattern: strategies receive a store
 * (Redis or Memory) through their constructor rather than creating one.
 *
 * This makes strategies:
 *   - Independently testable (inject a mock store)
 *   - Store-agnostic (same strategy code works with Redis or Memory)
 *   - Easily swappable (swap Redis → Memory without touching strategy logic)
 *
 * To add a new strategy:
 *   1. Create a file in core/strategies/
 *   2. Extend RateLimiter
 *   3. Implement the check() method
 *   4. Register it in middleware/rateLimit.js strategy map
 */

class RateLimiter {
  /**
   * @param {import('../stores/RedisStore')|import('../stores/MemoryStore')} store
   *   Injected store instance. Strategy uses this for all data operations.
   */
  constructor(store) {
    if (new.target === RateLimiter) {
      throw new Error(
        "RateLimiter is an abstract class and cannot be instantiated directly. " +
          "Use a concrete strategy like SlidingWindowStrategy."
      );
    }
    if (!store) {
      throw new Error("RateLimiter requires a store (RedisStore or MemoryStore)");
    }
    this.store = store;
  }

  /**
   * Check whether the given key has exceeded its rate limit.
   * Every strategy MUST implement this method.
   *
   * @param {string} key - The unique rate limit key (IP, userId, apiKey, etc.)
   * @param {object} config - Rate limit config for this check
   * @param {number} config.limit   - Maximum allowed requests
   * @param {number} config.window  - Time window in seconds
   * @returns {Promise<RateLimitResult>}
   */
  // eslint-disable-next-line no-unused-vars
  async check(key, config) {
    throw new Error(
      `Strategy "${this.constructor.name}" must implement the check(key, config) method.`
    );
  }
}

/**
 * @typedef {Object} RateLimitResult
 * @property {boolean} allowed     - Whether the request is allowed
 * @property {number}  count       - Current request count in window
 * @property {number}  remaining   - Remaining requests before limit
 * @property {number}  limit       - The configured limit
 * @property {number}  retryAfter  - Seconds to wait before next allowed request (0 if allowed)
 * @property {Date}    resetAt     - When the window/bucket resets
 */

module.exports = RateLimiter;
