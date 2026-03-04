# AI Image Generation Proxy

A production-ready Node.js proxy for AI image generation APIs with rate limiting, provider fallback, and token auth.

Deploy a single endpoint that routes image generation requests to Replicate (FLUX) or Google Gemini, with automatic failover, per-IP rate limiting, and tiered token authentication.

## Architecture

```
                         +------------------+
                         |   Your Client    |
                         | (app, CLI, web)  |
                         +--------+---------+
                                  |
                            POST /api/generate
                            Authorization: Bearer <token>
                                  |
                         +--------v---------+
                         |    Auth Layer    |
                         |  (Bearer token)  |
                         +--------+---------+
                                  |
                         +--------v---------+
                         |   Rate Limiter   |
                         | (IP hash + tier) |
                         +--------+---------+
                                  |
                         +--------v---------+
                         |  Provider Router  |
                         |                  |
                         |  primary ---+--> fallback
                         +------+------+----+
                                |      |
                    +-----------+      +-----------+
                    |                              |
            +-------v--------+            +--------v-------+
            |   Replicate    |            |    Gemini      |
            |  (FLUX Schnell |            | (Flash / Pro)  |
            |   / FLUX Pro)  |            |                |
            +----------------+            +----------------+
```

## Features

- **Provider fallback** -- Primary provider fails? Automatically retries with the secondary.
- **Replicate integration** -- FLUX Schnell (fast) and FLUX Pro (quality) via Replicate's API.
- **Gemini integration** -- Google Gemini Flash and Pro image generation.
- **IP-based rate limiting** -- SHA-256 hashed IPs, configurable per-tier limits, daily reset at midnight UTC.
- **Token authentication** -- Bearer tokens with free/pro tiers. Optional (can run open or locked down).
- **Privacy-preserving** -- IPs are hashed before storage; no PII logged.
- **Docker-ready** -- Multi-stage Dockerfile, non-root user, health checks.
- **Zero external dependencies for state** -- Everything in-memory, no Redis required.

## Quick Start

### Local

```bash
# Clone
git clone https://github.com/anna-claudette/ai-image-gen-proxy.git
cd ai-image-gen-proxy

# Configure
cp .env.example .env
# Edit .env -- add at least one provider API key

# Install and run
npm install
npm start

# Or with auto-reload for development
npm run dev
```

### Docker

```bash
cp .env.example .env
# Edit .env with your API keys

docker compose up -d
```

### Test it

```bash
# Health check
curl http://localhost:3000/api/health

# Generate an image
curl -X POST http://localhost:3000/api/generate \
  -H "Content-Type: application/json" \
  -d '{"prompt": "a sunset over mountains, digital art"}'

# With auth token
curl -X POST http://localhost:3000/api/generate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer your-token-here" \
  -d '{"prompt": "a cat wearing a space helmet", "provider": "replicate", "model": "schnell"}'
```

## API Reference

### `GET /api/health`

Health check. Always public, not rate-limited.

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2026-03-04T12:00:00.000Z",
  "version": "1.0.0",
  "providers": [
    { "name": "replicate", "configured": true, "isDefault": true, "isFallback": false },
    { "name": "gemini", "configured": true, "isDefault": false, "isFallback": true }
  ],
  "rateLimiting": { "trackedClients": 0, "config": { "freeLimitPerDay": 5, "proLimitPerDay": 0 } }
}
```

### `POST /api/generate`

Generate an image from a text prompt.

**Request body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `prompt` | string | yes | The image generation prompt |
| `provider` | string | no | `"replicate"` or `"gemini"` (overrides default) |
| `model` | string | no | Provider-specific model: `"schnell"`, `"pro"`, `"flash"` |
| `width` | number | no | Output width in pixels (default: 1024) |
| `height` | number | no | Output height in pixels (default: 1024) |
| `options` | object | no | Extra provider options (`numInferenceSteps`, `guidanceScale`) |

**Success response (200):**
```json
{
  "success": true,
  "imageUrl": "https://replicate.delivery/...",
  "provider": "replicate",
  "duration": 4523,
  "metadata": {
    "predictionId": "abc123",
    "model": "black-forest-labs/flux-schnell",
    "status": "succeeded"
  }
}
```

**Rate limit exceeded (429):**
```json
{
  "success": false,
  "error": "Rate limit exceeded",
  "limit": 5,
  "remaining": 0,
  "resetsAt": "2026-03-05T00:00:00.000Z",
  "retryAfterSeconds": 3600
}
```

**All providers failed (502):**
```json
{
  "success": false,
  "error": "All providers failed",
  "details": [
    { "provider": "replicate", "error": "Replicate API error 401: ...", "duration": 234 },
    { "provider": "gemini", "error": "Gemini API error 403: ...", "duration": 189 }
  ]
}
```

### `POST /api/token/verify`

Check whether a token is valid and its tier.

**Request body:**
```json
{ "token": "your-token-here" }
```

**Response:**
```json
{ "success": true, "valid": true, "tier": "pro" }
```

## Configuration

All configuration is via environment variables. See `.env.example` for the full list.

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Server port |
| `HOST` | `0.0.0.0` | Bind address |
| `NODE_ENV` | `development` | Environment (`development`, `production`) |
| `CORS_ORIGINS` | `*` | Comma-separated allowed origins |
| `DEFAULT_PROVIDER` | `replicate` | Primary provider: `replicate` or `gemini` |
| `FALLBACK_PROVIDER` | `gemini` | Secondary provider for automatic fallback |
| `REPLICATE_API_TOKEN` | -- | Replicate API token ([get one](https://replicate.com/account/api-tokens)) |
| `REPLICATE_FLUX_SCHNELL_MODEL` | `black-forest-labs/flux-schnell` | Schnell model identifier |
| `REPLICATE_FLUX_PRO_MODEL` | `black-forest-labs/flux-1.1-pro` | Pro model identifier |
| `REPLICATE_POLL_INTERVAL_MS` | `1000` | Prediction poll interval |
| `REPLICATE_TIMEOUT_MS` | `120000` | Max wait time for a prediction |
| `GEMINI_API_KEY` | -- | Google AI API key ([get one](https://aistudio.google.com/app/apikey)) |
| `GEMINI_MODEL` | `gemini-2.0-flash-exp` | Default Gemini model |
| `RATE_LIMIT_FREE` | `5` | Free-tier requests per day (0 = unlimited) |
| `RATE_LIMIT_PRO` | `0` | Pro-tier requests per day (0 = unlimited) |
| `REQUIRE_AUTH` | `false` | Require Bearer token on all requests |
| `AUTH_TOKENS` | -- | Token list: `token1:pro,token2:free` |
| `LOG_LEVEL` | `info` | Log verbosity |

## Deployment

### Railway

1. Fork this repo
2. Connect to [Railway](https://railway.app)
3. Add environment variables in the Railway dashboard
4. Deploy -- Railway auto-detects the Dockerfile

### Fly.io

```bash
fly launch --name ai-image-proxy
fly secrets set REPLICATE_API_TOKEN=your-token
fly secrets set GEMINI_API_KEY=your-key
fly deploy
```

### Docker (any host)

```bash
docker build -t ai-image-proxy .
docker run -d \
  --name ai-image-proxy \
  -p 3000:3000 \
  -e REPLICATE_API_TOKEN=your-token \
  -e GEMINI_API_KEY=your-key \
  ai-image-proxy
```

## Rate Limit Headers

Every `/api/generate` response includes these headers:

| Header | Description |
|--------|-------------|
| `X-RateLimit-Limit` | Max requests allowed in the window |
| `X-RateLimit-Remaining` | Requests remaining |
| `X-RateLimit-Reset` | Unix timestamp (ms) when the window resets |

## Adding a Provider

1. Create `src/providers/your-provider.js` exporting an async `generate(options)` function
2. Return `{ imageUrl: string, metadata: object }`
3. Register it in `src/providers/index.js`
4. Add config entries in `src/config.js`

## License

MIT -- see [LICENSE](LICENSE).

Built by [Colossus Forge Studios](https://github.com/anna-claudette).
