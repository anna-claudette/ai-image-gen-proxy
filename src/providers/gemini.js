import config from '../config.js';

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Generate an image using Google Gemini's image generation capabilities.
 *
 * @param {object} options
 * @param {string} options.prompt - The image generation prompt
 * @param {string} [options.model] - "flash" or "pro" (default: flash)
 * @param {number} [options.width] - Desired width (advisory, Gemini picks closest)
 * @param {number} [options.height] - Desired height (advisory, Gemini picks closest)
 * @returns {Promise<{imageUrl: string, metadata: object}>}
 */
export async function generate(options) {
  const {
    prompt,
    model = 'flash',
    width,
    height,
  } = options;

  if (!config.gemini.apiKey) {
    throw new ProviderError('Gemini API key is not configured', 'gemini');
  }

  const modelId = config.gemini.models[model] || config.gemini.defaultModel;

  const requestBody = {
    contents: [
      {
        parts: [
          {
            text: buildImagePrompt(prompt, width, height),
          },
        ],
      },
    ],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
    },
  };

  const url = `${GEMINI_API}/models/${modelId}:generateContent?key=${config.gemini.apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ProviderError(
      `Gemini API error ${res.status}: ${text || res.statusText}`,
      'gemini'
    );
  }

  const data = await res.json();
  const imageData = extractImage(data);

  return {
    imageUrl: imageData.url,
    metadata: {
      model: modelId,
      mimeType: imageData.mimeType,
      isBase64: imageData.isBase64,
    },
  };
}

/**
 * Build an image generation prompt with optional size hints.
 */
function buildImagePrompt(prompt, width, height) {
  let sizeHint = '';
  if (width && height) {
    const aspect = width > height ? 'landscape' : width < height ? 'portrait' : 'square';
    sizeHint = ` Generate a ${aspect} image (approximately ${width}x${height}).`;
  }
  return `Generate an image: ${prompt}${sizeHint}`;
}

/**
 * Extract the first image from a Gemini response.
 * Gemini returns images as inline base64 data in the response parts.
 */
function extractImage(data) {
  const candidates = data.candidates;
  if (!candidates || candidates.length === 0) {
    throw new ProviderError('No candidates in Gemini response', 'gemini');
  }

  const parts = candidates[0].content?.parts;
  if (!parts || parts.length === 0) {
    throw new ProviderError('No parts in Gemini response', 'gemini');
  }

  // Look for an inline image part
  for (const part of parts) {
    if (part.inlineData) {
      const { mimeType, data: b64data } = part.inlineData;
      return {
        url: `data:${mimeType};base64,${b64data}`,
        mimeType,
        isBase64: true,
      };
    }
  }

  // Some Gemini responses might include a file URI
  for (const part of parts) {
    if (part.fileData?.fileUri) {
      return {
        url: part.fileData.fileUri,
        mimeType: part.fileData.mimeType || 'image/png',
        isBase64: false,
      };
    }
  }

  throw new ProviderError(
    'No image data found in Gemini response — the model may have returned text only',
    'gemini'
  );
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
