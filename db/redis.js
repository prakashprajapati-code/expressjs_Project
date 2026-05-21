const Redis = require("ioredis");

/**
 * Redis Singleton
 *
 * A single shared Redis client instance for the entire application.
 * Exported so it can be reused by any module (rate limiting, caching, sessions, etc.)
 * without opening multiple connections to Redis.
 *
 * Usage anywhere in the project:
 *   const redisClient = require('./db/redis');
 *   await redisClient.get('some-key');
 */
let redisClient = null;

function getRedisClient() {
  if (redisClient) return redisClient;

  redisClient = new Redis({
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT, 10) || 6379,
    // Retry strategy: exponential back-off, give up after 10 attempts
    retryStrategy(times) {
      if (times > 10) {
        console.error(
          JSON.stringify({
            level: "error",
            service: "redis",
            message: "Redis connection failed after 10 retries. Giving up.",
            timestamp: new Date().toISOString(),
          })
        );
        return null; // stop retrying
      }
      return Math.min(times * 100, 3000); // wait up to 3s between retries
    },
  });

  redisClient.on("connect", () => {
    console.log(
      JSON.stringify({
        level: "info",
        service: "redis",
        message: "Redis connected successfully",
        host: process.env.REDIS_HOST || "localhost",
        port: process.env.REDIS_PORT || 6379,
        timestamp: new Date().toISOString(),
      })
    );
  });

  redisClient.on("error", (err) => {
    console.error(
      JSON.stringify({
        level: "error",
        service: "redis",
        message: "Redis client error",
        error: err.message,
        timestamp: new Date().toISOString(),
      })
    );
  });

  redisClient.on("close", () => {
    console.warn(
      JSON.stringify({
        level: "warn",
        service: "redis",
        message: "Redis connection closed",
        timestamp: new Date().toISOString(),
      })
    );
  });

  return redisClient;
}

module.exports = getRedisClient();



