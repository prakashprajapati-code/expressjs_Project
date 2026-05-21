/**
 * Key Extractors
 *
 * Functions that extract a unique identifier from an Express request.
 * The identifier becomes part of the Redis key for rate limiting.
 *
 * Security note on IP extraction:
 *   X-Forwarded-For can be spoofed by clients if your server is NOT behind
 *   a trusted proxy. Only enable TRUST_PROXY=true in production when your
 *   app sits behind Nginx, AWS ALB, Cloudflare, etc.
 *
 * Extending for your use case:
 *   - Tenant-based:  (req) => req.user.tenantId
 *   - Role-based:    use the key + role in the rateLimit config
 *   - API gateway:   (req) => req.headers['x-api-key']
 *   - Composite:     (req) => `${req.user.id}:${req.route.path}`
 */

const { defaults } = require("../config/rateLimitConfig");

/**
 * Extract the real client IP address.
 * Handles proxies when TRUST_PROXY=true.
 *
 * @param {import('express').Request} req
 * @returns {string} IP address string
 */
function extractIp(req) {
  if (defaults.trustProxy) {
    /**
     * X-Forwarded-For contains a comma-separated list: client, proxy1, proxy2...
     * The leftmost IP is the original client.
     * Example: "203.0.113.1, 10.0.0.1, 172.16.0.1"
     *                           ↑ take this one
     */
    const forwarded = req.headers["x-forwarded-for"];
    if (forwarded) {
      const ips = forwarded.split(",").map((ip) => ip.trim());
      const clientIp = ips[0];
      if (isValidIp(clientIp)) return clientIp;
    }

    // Fallback to X-Real-IP (set by Nginx)
    const realIp = req.headers["x-real-ip"];
    if (realIp && isValidIp(realIp)) return realIp;
  }

  // Direct connection IP — safe when not behind a proxy
  return req.socket?.remoteAddress || req.ip || "unknown";
}

/**
 * Extract user ID from the JWT-decoded user object.
 * Assumes validatejWt middleware has already run and set req.UserData.
 *
 * @param {import('express').Request} req
 * @returns {string|null} User email (unique identifier) or null if not authenticated
 */
function extractUserId(req) {
  // req.UserData is set by validatejWt in util/index.js
  return req.UserData?.email || req.UserData?.id || null;
}

/**
 * Extract API key from the standard x-api-key header.
 *
 * @param {import('express').Request} req
 * @returns {string|null}
 */
function extractApiKey(req) {
  return req.headers["x-api-key"] || null;
}

/**
 * Default composite key: IP + route path.
 * Provides per-route IP limiting without needing a custom key function.
 *
 * @param {import('express').Request} req
 * @returns {string}
 */
function extractIpAndRoute(req) {
  const ip = extractIp(req);
  const route = req.baseUrl + (req.route?.path || req.path || "");
  return `${ip}:${route}`;
}

/**
 * Validate that a string looks like an IP address (v4 or v6).
 * Prevents attackers from injecting arbitrary strings via X-Forwarded-For.
 *
 * @param {string} ip
 * @returns {boolean}
 */
function isValidIp(ip) {
  if (!ip) return false;
  // IPv4
  const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
  // IPv6 (simplified — covers most common formats)
  const ipv6 = /^[0-9a-fA-F:]+$/;
  return ipv4.test(ip) || ipv6.test(ip);
}

module.exports = {
  extractIp,
  extractUserId,
  extractApiKey,
  extractIpAndRoute,
  isValidIp,
};
