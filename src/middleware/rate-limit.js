import { createHash } from 'node:crypto';
import config from '../config.js';

/**
 * In-memory rate limit store.
 * Keys are hashed IPs (SHA-256, privacy-preserving).
 * Values are { count: number, resetAt: number }.
 */
const store = new Map();

/**
 * Prune expired entries periodically to prevent unbounded memory growth.
 */
const PRUNE_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store) {
    if (now >= entry.resetAt) {
      store.delete(key);
    }
  }
}, PRUNE_INTERVAL_MS).unref(); // unref so the timer doesn't prevent process exit

/**
 * Hash an IP address for privacy-preserving storage.
 */
function hashIp(ip) {
  return createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

/**
 * Calculate the next midnight UTC timestamp for daily reset.
 */
function nextMidnightUtc() {
  const now = new Date();
  const tomorrow = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0, 0, 0, 0
  ));
  return tomorrow.getTime();
}

/**
 * Express middleware for IP-based rate limiting.
 * Respects token tiers: "pro" users get higher (or unlimited) limits.
 */
export function rateLimitMiddleware(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const hashedIp = hashIp(ip);

  // Determine the user's tier from auth (set by auth middleware)
  const tier = req.authTier || 'free';

  const limit = tier === 'pro'
    ? config.rateLimit.proLimitPerDay
    : config.rateLimit.freeLimitPerDay;

  // 0 means unlimited
  if (limit === 0) {
    return next();
  }

  const now = Date.now();
  let entry = store.get(hashedIp);

  // Reset if the window has expired
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: nextMidnightUtc() };
    store.set(hashedIp, entry);
  }

  entry.count += 1;

  // Set rate limit headers (draft RFC 7231 style)
  const remaining = Math.max(0, limit - entry.count);
  const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

  res.set('X-RateLimit-Limit', String(limit));
  res.set('X-RateLimit-Remaining', String(remaining));
  res.set('X-RateLimit-Reset', String(entry.resetAt));

  if (entry.count > limit) {
    res.set('Retry-After', String(resetSeconds));
    return res.status(429).json({
      success: false,
      error: 'Rate limit exceeded',
      limit,
      remaining: 0,
      resetsAt: new Date(entry.resetAt).toISOString(),
      retryAfterSeconds: resetSeconds,
    });
  }

  next();
}

/**
 * Get current rate limit stats (useful for debugging / admin).
 */
export function getRateLimitStats() {
  return {
    trackedClients: store.size,
    config: {
      freeLimitPerDay: config.rateLimit.freeLimitPerDay,
      proLimitPerDay: config.rateLimit.proLimitPerDay,
    },
  };
}
