import config from '../config.js';
import * as replicate from './replicate.js';
import * as gemini from './gemini.js';

/**
 * Registry of available providers.
 */
const providers = {
  replicate,
  gemini,
};

/**
 * Generate an image using the configured provider chain.
 * Tries the primary provider first, falls back to the secondary on failure.
 *
 * @param {object} params
 * @param {string} params.prompt - The image generation prompt
 * @param {string} [params.provider] - Explicit provider override
 * @param {string} [params.model] - Model variant (provider-specific)
 * @param {number} [params.width] - Output width
 * @param {number} [params.height] - Output height
 * @param {number} [params.numInferenceSteps] - Inference steps (Replicate)
 * @param {number} [params.guidanceScale] - Guidance scale (Replicate)
 * @returns {Promise<{success: boolean, imageUrl: string, provider: string, duration: number, metadata?: object}>}
 */
export async function generateImage(params) {
  const {
    prompt,
    provider: requestedProvider,
    model,
    width,
    height,
    numInferenceSteps,
    guidanceScale,
  } = params;

  if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
    return {
      success: false,
      error: 'A non-empty "prompt" string is required',
      provider: null,
      duration: 0,
    };
  }

  const primaryName = requestedProvider || config.defaultProvider;
  const fallbackName = config.fallbackProvider;

  // Build ordered list: requested/default first, then fallback (if different)
  const chain = [primaryName];
  if (fallbackName && fallbackName !== primaryName) {
    chain.push(fallbackName);
  }

  const options = {
    prompt: prompt.trim(),
    model,
    width: width ? parseInt(width, 10) : undefined,
    height: height ? parseInt(height, 10) : undefined,
    numInferenceSteps: numInferenceSteps ? parseInt(numInferenceSteps, 10) : undefined,
    guidanceScale: guidanceScale ? parseFloat(guidanceScale) : undefined,
  };

  const errors = [];

  for (const providerName of chain) {
    const provider = providers[providerName];
    if (!provider) {
      errors.push({ provider: providerName, error: `Unknown provider: ${providerName}` });
      continue;
    }

    const startTime = Date.now();

    try {
      const result = await provider.generate(options);
      const duration = Date.now() - startTime;

      return {
        success: true,
        imageUrl: result.imageUrl,
        provider: providerName,
        duration,
        metadata: result.metadata,
      };
    } catch (err) {
      const duration = Date.now() - startTime;
      const errorMsg = err.message || String(err);

      console.error(`[provider:${providerName}] Failed after ${duration}ms: ${errorMsg}`);
      errors.push({ provider: providerName, error: errorMsg, duration });
    }
  }

  // All providers failed
  return {
    success: false,
    error: 'All providers failed',
    details: errors,
    provider: null,
    duration: errors.reduce((sum, e) => sum + (e.duration || 0), 0),
  };
}

/**
 * List available providers and their configuration status.
 */
export function listProviders() {
  return Object.keys(providers).map(name => ({
    name,
    configured: isProviderConfigured(name),
    isDefault: name === config.defaultProvider,
    isFallback: name === config.fallbackProvider,
  }));
}

function isProviderConfigured(name) {
  switch (name) {
    case 'replicate':
      return !!config.replicate.apiToken;
    case 'gemini':
      return !!config.gemini.apiKey;
    default:
      return false;
  }
}
