import config from '../config.js';

const REPLICATE_API = 'https://api.replicate.com/v1';

/**
 * Create a prediction on Replicate and poll until complete.
 *
 * @param {object} options
 * @param {string} options.prompt - The image generation prompt
 * @param {string} [options.model] - "schnell" or "pro" (default: schnell)
 * @param {number} [options.width] - Output width (default: 1024)
 * @param {number} [options.height] - Output height (default: 1024)
 * @param {number} [options.numInferenceSteps] - Inference steps (model-dependent)
 * @param {number} [options.guidanceScale] - CFG scale (model-dependent)
 * @returns {Promise<{imageUrl: string, metadata: object}>}
 */
export async function generate(options) {
  const {
    prompt,
    model = 'schnell',
    width = 1024,
    height = 1024,
    numInferenceSteps,
    guidanceScale,
  } = options;

  if (!config.replicate.apiToken) {
    throw new ProviderError('Replicate API token is not configured', 'replicate');
  }

  const modelVersion = model === 'pro'
    ? config.replicate.fluxProModel
    : config.replicate.fluxSchnellModel;

  const input = {
    prompt,
    width,
    height,
  };

  if (numInferenceSteps !== undefined) input.num_inference_steps = numInferenceSteps;
  if (guidanceScale !== undefined) input.guidance_scale = guidanceScale;

  // Create prediction
  const prediction = await replicateRequest('POST', '/models/' + modelVersion + '/predictions', {
    input,
  });

  if (!prediction.id) {
    throw new ProviderError(
      `Failed to create prediction: ${prediction.detail || 'unknown error'}`,
      'replicate'
    );
  }

  // Poll for completion
  const result = await pollPrediction(prediction.urls?.get || prediction.id);
  return {
    imageUrl: extractImageUrl(result.output),
    metadata: {
      predictionId: result.id,
      model: modelVersion,
      status: result.status,
      createdAt: result.created_at,
      completedAt: result.completed_at,
    },
  };
}

/**
 * Poll a Replicate prediction until it reaches a terminal state.
 */
async function pollPrediction(idOrUrl) {
  const isUrl = idOrUrl.startsWith('http');
  const startTime = Date.now();

  while (Date.now() - startTime < config.replicate.timeoutMs) {
    const prediction = isUrl
      ? await replicateRawGet(idOrUrl)
      : await replicateRequest('GET', `/predictions/${idOrUrl}`);

    switch (prediction.status) {
      case 'succeeded':
        return prediction;
      case 'failed':
        throw new ProviderError(
          `Prediction failed: ${prediction.error || 'unknown'}`,
          'replicate'
        );
      case 'canceled':
        throw new ProviderError('Prediction was canceled', 'replicate');
      default:
        // still processing — wait and retry
        await sleep(config.replicate.pollIntervalMs);
    }
  }

  throw new ProviderError(
    `Prediction timed out after ${config.replicate.timeoutMs}ms`,
    'replicate'
  );
}

/**
 * Extract the first image URL from Replicate output.
 * Output can be a string URL or an array of URLs.
 */
function extractImageUrl(output) {
  if (typeof output === 'string') return output;
  if (Array.isArray(output) && output.length > 0) return output[0];
  throw new ProviderError('No image URL in prediction output', 'replicate');
}

/**
 * Make an authenticated request to the Replicate API.
 */
async function replicateRequest(method, path, body) {
  const url = `${REPLICATE_API}${path}`;
  const headers = {
    'Authorization': `Bearer ${config.replicate.apiToken}`,
    'Content-Type': 'application/json',
    'Prefer': 'wait',
  };

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ProviderError(
      `Replicate API error ${res.status}: ${text || res.statusText}`,
      'replicate'
    );
  }

  return res.json();
}

/**
 * GET a full Replicate URL (used for polling via the prediction's get URL).
 */
async function replicateRawGet(url) {
  const res = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${config.replicate.apiToken}`,
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ProviderError(
      `Replicate poll error ${res.status}: ${text || res.statusText}`,
      'replicate'
    );
  }

  return res.json();
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Structured error for provider failures.
 */
export class ProviderError extends Error {
  constructor(message, provider) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
  }
}
