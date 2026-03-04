import express from 'express';
import cors from 'cors';
import config, { validateConfig } from './config.js';
import { authMiddleware, verifyToken } from './middleware/auth.js';
import { rateLimitMiddleware, getRateLimitStats } from './middleware/rate-limit.js';
import { generateImage, listProviders } from './providers/index.js';

const app = express();

// ---------------------------------------------------------------------------
// Core middleware
// ---------------------------------------------------------------------------

app.set('trust proxy', 1);

app.use(cors({
  origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json({ limit: '1mb' }));

// Auth runs on every request (sets req.authTier even when not required)
app.use(authMiddleware);

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * GET /api/health
 * Health check — always public, no rate limit.
 */
app.get('/api/health', (_req, res) => {
  const providers = listProviders();
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    providers,
    rateLimiting: getRateLimitStats(),
  });
});

/**
 * POST /api/generate
 * Generate an image from a text prompt.
 *
 * Body:
 *   prompt    (string, required) — The image generation prompt
 *   provider  (string, optional) — "replicate" or "gemini"
 *   model     (string, optional) — Provider-specific model variant
 *   width     (number, optional) — Output width in pixels
 *   height    (number, optional) — Output height in pixels
 *   options   (object, optional) — Extra provider-specific options
 */
app.post('/api/generate', rateLimitMiddleware, async (req, res, next) => {
  try {
    const {
      prompt,
      provider,
      model,
      width,
      height,
      options: extraOptions,
    } = req.body;

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'A non-empty "prompt" field is required in the request body',
      });
    }

    const result = await generateImage({
      prompt,
      provider,
      model,
      width,
      height,
      ...extraOptions,
    });

    if (!result.success) {
      const status = result.error === 'All providers failed' ? 502 : 400;
      return res.status(status).json(result);
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/token/verify
 * Verify whether a token is valid and return its tier.
 *
 * Body:
 *   token (string, required) — The token to verify
 */
app.post('/api/token/verify', (req, res) => {
  const { token } = req.body;

  if (!token || typeof token !== 'string') {
    return res.status(400).json({
      success: false,
      error: 'A "token" field is required in the request body',
    });
  }

  const result = verifyToken(token);
  res.json({
    success: true,
    ...result,
  });
});

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

// 404 for unmatched routes
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: 'Not found',
    hint: 'Available endpoints: GET /api/health, POST /api/generate, POST /api/token/verify',
  });
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('[error]', err.stack || err.message || err);

  const status = err.status || err.statusCode || 500;
  const message = config.nodeEnv === 'production'
    ? 'Internal server error'
    : err.message || 'Internal server error';

  res.status(status).json({
    success: false,
    error: message,
  });
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

const server = app.listen(config.port, config.host, () => {
  console.log(`\n  AI Image Generation Proxy`);
  console.log(`  ========================`);
  console.log(`  Listening on http://${config.host}:${config.port}`);
  console.log(`  Environment: ${config.nodeEnv}`);
  console.log(`  Auth required: ${config.auth.requireAuth}`);
  console.log(`  Default provider: ${config.defaultProvider}`);
  console.log(`  Fallback provider: ${config.fallbackProvider}`);
  console.log();

  const warnings = validateConfig();
  if (warnings.length > 0) {
    console.log('  Warnings:');
    for (const w of warnings) {
      console.log(`    - ${w}`);
    }
    console.log();
  }

  const providers = listProviders();
  console.log('  Providers:');
  for (const p of providers) {
    const flags = [
      p.isDefault ? 'default' : null,
      p.isFallback ? 'fallback' : null,
      p.configured ? 'configured' : 'NOT configured',
    ].filter(Boolean).join(', ');
    console.log(`    - ${p.name} (${flags})`);
  }
  console.log();
});

// Graceful shutdown
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`\n  Received ${signal}, shutting down...`);
    server.close(() => {
      console.log('  Server closed.');
      process.exit(0);
    });
  });
}

export default app;
