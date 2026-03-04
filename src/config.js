import 'dotenv/config';

const config = {
  // Server
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',

  // CORS
  corsOrigins: process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map(s => s.trim())
    : ['*'],

  // Providers
  defaultProvider: process.env.DEFAULT_PROVIDER || 'replicate',
  fallbackProvider: process.env.FALLBACK_PROVIDER || 'gemini',

  // Replicate
  replicate: {
    apiToken: process.env.REPLICATE_API_TOKEN || '',
    fluxSchnellModel: process.env.REPLICATE_FLUX_SCHNELL_MODEL
      || 'black-forest-labs/flux-schnell',
    fluxProModel: process.env.REPLICATE_FLUX_PRO_MODEL
      || 'black-forest-labs/flux-1.1-pro',
    pollIntervalMs: parseInt(process.env.REPLICATE_POLL_INTERVAL_MS || '1000', 10),
    timeoutMs: parseInt(process.env.REPLICATE_TIMEOUT_MS || '120000', 10),
  },

  // Gemini
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    defaultModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash-exp',
    models: {
      flash: 'gemini-2.0-flash-exp',
      pro: 'gemini-1.5-pro',
    },
  },

  // Rate limiting
  rateLimit: {
    freeLimitPerDay: parseInt(process.env.RATE_LIMIT_FREE || '5', 10),
    proLimitPerDay: parseInt(process.env.RATE_LIMIT_PRO || '0', 10), // 0 = unlimited
    windowMs: 24 * 60 * 60 * 1000, // 24 hours
  },

  // Auth
  auth: {
    // Comma-separated list of valid tokens with format token:tier
    // e.g. "abc123:pro,def456:free"
    tokens: parseTokens(process.env.AUTH_TOKENS || ''),
    requireAuth: process.env.REQUIRE_AUTH === 'true',
  },

  // Logging
  logLevel: process.env.LOG_LEVEL || 'info',
};

/**
 * Parse a token string like "token1:pro,token2:free" into a Map.
 */
function parseTokens(raw) {
  const map = new Map();
  if (!raw) return map;
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.lastIndexOf(':');
    if (colonIdx === -1) {
      map.set(trimmed, 'free');
    } else {
      const token = trimmed.slice(0, colonIdx);
      const tier = trimmed.slice(colonIdx + 1) || 'free';
      map.set(token, tier);
    }
  }
  return map;
}

/**
 * Validate that required provider keys are present.
 * Logs warnings on startup rather than crashing.
 */
export function validateConfig() {
  const warnings = [];

  if (!config.replicate.apiToken) {
    warnings.push('REPLICATE_API_TOKEN is not set — Replicate provider will fail');
  }
  if (!config.gemini.apiKey) {
    warnings.push('GEMINI_API_KEY is not set — Gemini provider will fail');
  }
  if (config.auth.requireAuth && config.auth.tokens.size === 0) {
    warnings.push('REQUIRE_AUTH is true but no AUTH_TOKENS are configured');
  }

  return warnings;
}

export default config;
