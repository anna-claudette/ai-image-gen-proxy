import config from '../config.js';

/**
 * Paths that skip authentication even when REQUIRE_AUTH=true.
 */
const PUBLIC_PATHS = new Set([
  '/api/health',
]);

/**
 * Express middleware for Bearer token authentication.
 *
 * When REQUIRE_AUTH is true:
 *   - Requests without a valid token are rejected with 401
 *   - Health endpoint is always public
 *
 * When REQUIRE_AUTH is false (default):
 *   - Tokens are still parsed if present (to determine tier for rate limiting)
 *   - Requests without tokens are allowed through as "free" tier
 */
export function authMiddleware(req, res, next) {
  // Default tier
  req.authTier = 'free';
  req.authToken = null;

  // Public paths always pass through
  if (PUBLIC_PATHS.has(req.path)) {
    return next();
  }

  const authHeader = req.headers.authorization;
  const token = extractBearerToken(authHeader);

  if (token) {
    const tier = config.auth.tokens.get(token);
    if (tier) {
      req.authTier = tier;
      req.authToken = token;
      return next();
    }

    // Token was provided but is not valid
    if (config.auth.requireAuth) {
      return res.status(401).json({
        success: false,
        error: 'Invalid authentication token',
      });
    }
  } else if (config.auth.requireAuth) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required — provide a Bearer token in the Authorization header',
    });
  }

  // No token or invalid token but auth not required — proceed as free tier
  next();
}

/**
 * Verify a token and return its tier. Used by the /api/token/verify endpoint.
 *
 * @param {string} token
 * @returns {{ valid: boolean, tier?: string }}
 */
export function verifyToken(token) {
  if (!token || typeof token !== 'string') {
    return { valid: false };
  }

  const tier = config.auth.tokens.get(token.trim());
  if (tier) {
    return { valid: true, tier };
  }

  return { valid: false };
}

/**
 * Extract the token from a "Bearer <token>" header value.
 */
function extractBearerToken(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const parts = headerValue.split(' ');
  if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
    return parts[1].trim();
  }
  return null;
}
