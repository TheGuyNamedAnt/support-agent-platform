import fs from 'fs';
import path from 'path';
import { structuredLog } from './rate-limiter.js';
import type { ChatMessage } from './types.js';

const SYSTEM_PROMPT_PATH = path.resolve(__dirname, '..', 'context', 'system-prompt.md');
const FAQ_PATH = path.resolve(__dirname, '..', 'context', 'faq.md');

// Timeout for API calls
const API_TIMEOUT_MS = 60_000;

// Retry config for rate limits (429)
const MAX_RETRIES = 3;
const RETRY_BASE_DELAY_MS = 2_000;

// Concurrency limiter — max parallel LLM calls
const MAX_CONCURRENT_CALLS = 3;
let activeCalls = 0;
const waitQueue: Array<() => void> = [];

async function acquireConcurrencySlot(): Promise<void> {
  if (activeCalls < MAX_CONCURRENT_CALLS) {
    activeCalls++;
    return;
  }
  return new Promise<void>((resolve) => {
    waitQueue.push(() => {
      activeCalls++;
      resolve();
    });
  });
}

function releaseConcurrencySlot(): void {
  activeCalls--;
  const next = waitQueue.shift();
  if (next) next();
}

// System prompt with 5-minute cache TTL (allows editing without restart)
const PROMPT_CACHE_TTL_MS = 5 * 60_000;
let cachedSystemPrompt: string | null = null;
let promptCachedAt = 0;

function getSystemPrompt(): string {
  const now = Date.now();
  if (!cachedSystemPrompt || now - promptCachedAt > PROMPT_CACHE_TTL_MS) {
    let prompt = fs.readFileSync(SYSTEM_PROMPT_PATH, 'utf-8');
    // Append FAQ if it exists (gives the LLM app knowledge)
    if (fs.existsSync(FAQ_PATH)) {
      prompt += '\n\n' + fs.readFileSync(FAQ_PATH, 'utf-8');
    }
    cachedSystemPrompt = prompt;
    promptCachedAt = now;
  }
  return cachedSystemPrompt;
}

// Supported API formats
type ApiFormat = 'anthropic' | 'openai' | 'ollama';

// API config — supports Anthropic, Ollama cloud, Ollama native, or any OpenAI-compatible endpoint
function getApiConfig() {
  const baseUrl = process.env.ANTHROPIC_BASE_URL || process.env.LLM_BASE_URL || 'https://api.anthropic.com';
  const apiKey = process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY || process.env.LLM_API_KEY || '';
  const model = process.env.LLM_MODEL || 'qwen3:14b';
  const visionModel = process.env.LLM_VISION_MODEL || '';
  const maxTokens = parseInt(process.env.LLM_MAX_TOKENS || '1024', 10);

  // Detect API format
  let format: ApiFormat = 'openai';
  if (process.env.LLM_API_FORMAT) {
    format = process.env.LLM_API_FORMAT as ApiFormat;
  } else if (baseUrl.includes('anthropic.com')) {
    format = 'anthropic';
  } else if (baseUrl.includes('localhost:11434') || process.env.LLM_API_FORMAT === 'ollama') {
    format = 'ollama';
  }

  return { baseUrl, apiKey, model, visionModel, maxTokens, format };
}

/**
 * Read an image file and return base64 + media type for API content blocks.
 */
function readImageAsBase64(imagePath: string): { base64: string; mediaType: string } | null {
  try {
    if (!fs.existsSync(imagePath)) return null;

    const buffer = fs.readFileSync(imagePath);
    const base64 = buffer.toString('base64');

    const ext = path.extname(imagePath).toLowerCase();
    const mediaTypeMap: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };
    const mediaType = mediaTypeMap[ext] || 'image/jpeg';

    return { base64, mediaType };
  } catch (err) {
    structuredLog('warn', 'image_read_failed', { imagePath, error: String(err) });
    return null;
  }
}

/**
 * Call the LLM via HTTP API with multi-turn conversation messages.
 * Supports: Anthropic Messages API, OpenAI-compatible (Ollama Cloud), Ollama native.
 * Automatically routes to vision model when an image is provided.
 *
 * @param messages - Alternating user/assistant messages (must start and end with 'user')
 * @param imagePath - Optional local path to image file, attached to the last user message
 */
export async function callClaude(messages: ChatMessage[], imagePath?: string): Promise<string> {
  const config = getApiConfig();
  const systemPrompt = getSystemPrompt();
  const startTime = Date.now();

  // Route to vision model when image is present
  const activeModel = (imagePath && config.visionModel) ? config.visionModel : config.model;

  await acquireConcurrencySlot();

  try {
    let responseText: string;

    if (config.format === 'anthropic') {
      responseText = await callAnthropicApi(config, activeModel, systemPrompt, messages, imagePath);
    } else if (config.format === 'ollama') {
      responseText = await callOllamaNativeApi(config, activeModel, systemPrompt, messages, imagePath);
    } else {
      responseText = await callOpenAiCompatibleApi(config, activeModel, systemPrompt, messages, imagePath);
    }

    const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
    const durationMs = Date.now() - startTime;
    structuredLog('info', 'llm_call', {
      durationMs,
      model: activeModel,
      promptLength: totalChars,
      messageCount: messages.length,
      hasImage: !!imagePath,
      format: config.format,
    });

    return responseText;
  } finally {
    releaseConcurrencySlot();
  }
}

/**
 * Anthropic Messages API format.
 * Sends multi-turn conversation with optional image on the last user message.
 */
async function callAnthropicApi(
  config: ReturnType<typeof getApiConfig>,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  imagePath?: string
): Promise<string> {
  const url = `${config.baseUrl}/v1/messages`;

  const apiMessages: any[] = messages.map((msg, idx) => {
    const isLastUser = msg.role === 'user' && idx === messages.length - 1;

    if (isLastUser && imagePath) {
      const contentBlocks: any[] = [];
      const imageData = readImageAsBase64(imagePath);
      if (imageData) {
        contentBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: imageData.mediaType,
            data: imageData.base64,
          },
        });
        structuredLog('info', 'image_attached', { format: 'anthropic', mediaType: imageData.mediaType });
      }
      contentBlocks.push({ type: 'text', text: msg.content });
      return { role: msg.role, content: contentBlocks };
    }

    return { role: msg.role, content: msg.content };
  });

  const body = {
    model,
    max_tokens: config.maxTokens,
    system: systemPrompt,
    messages: apiMessages,
  };

  const data = await fetchWithRetry(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });

  const textBlocks = (data.content || [])
    .filter((block: any) => block.type === 'text')
    .map((block: any) => block.text);

  if (textBlocks.length === 0) {
    throw new Error('No text content in Anthropic API response');
  }

  return textBlocks.join('\n');
}

/**
 * OpenAI-compatible Chat Completions API format.
 * Works with Ollama Cloud, LiteLLM, vLLM, Together, Groq, etc.
 * Sends multi-turn conversation with optional image on the last user message.
 */
async function callOpenAiCompatibleApi(
  config: ReturnType<typeof getApiConfig>,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  imagePath?: string
): Promise<string> {
  const url = `${config.baseUrl}/v1/chat/completions`;

  const apiMessages: any[] = [
    { role: 'system', content: systemPrompt },
  ];

  for (let idx = 0; idx < messages.length; idx++) {
    const msg = messages[idx];
    const isLastUser = msg.role === 'user' && idx === messages.length - 1;

    if (isLastUser && imagePath) {
      const imageData = readImageAsBase64(imagePath);
      if (imageData) {
        apiMessages.push({
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${imageData.mediaType};base64,${imageData.base64}` } },
            { type: 'text', text: msg.content },
          ],
        });
        structuredLog('info', 'image_attached', { format: 'openai', mediaType: imageData.mediaType });
        continue;
      }
    }

    apiMessages.push({ role: msg.role, content: msg.content });
  }

  const body = {
    model,
    max_tokens: config.maxTokens,
    messages: apiMessages,
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey) {
    headers['Authorization'] = `Bearer ${config.apiKey}`;
  }

  const data = await fetchWithRetry(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const text = data.choices?.[0]?.message?.content;

  if (!text) {
    throw new Error('No content in LLM API response');
  }

  return text;
}

/**
 * Ollama native API format (/api/chat).
 * Used when running Ollama locally. Supports images via `images` field.
 * Sends multi-turn conversation with optional image on the last user message.
 */
async function callOllamaNativeApi(
  config: ReturnType<typeof getApiConfig>,
  model: string,
  systemPrompt: string,
  messages: ChatMessage[],
  imagePath?: string
): Promise<string> {
  const url = `${config.baseUrl}/api/chat`;

  const apiMessages: any[] = [
    { role: 'system', content: systemPrompt },
  ];

  for (let idx = 0; idx < messages.length; idx++) {
    const msg = messages[idx];
    const isLastUser = msg.role === 'user' && idx === messages.length - 1;
    const apiMsg: any = { role: msg.role, content: msg.content };

    if (isLastUser && imagePath) {
      const imageData = readImageAsBase64(imagePath);
      if (imageData) {
        apiMsg.images = [imageData.base64];
        structuredLog('info', 'image_attached', { format: 'ollama', mediaType: imageData.mediaType });
      }
    }

    apiMessages.push(apiMsg);
  }

  const body = {
    model,
    messages: apiMessages,
    stream: false,
    options: {
      num_predict: config.maxTokens,
    },
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey) {
    headers['Authorization'] = `Bearer ${config.apiKey}`;
  }

  const data = await fetchWithRetry(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const text = data.message?.content;

  if (!text) {
    throw new Error('No content in Ollama API response');
  }

  return text;
}

/**
 * Fetch with timeout + retry on 429 (rate limit) and 503 (overloaded).
 * Returns parsed JSON response body.
 */
async function fetchWithRetry(url: string, init: RequestInit): Promise<any> {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });

      if (response.status === 429 || response.status === 503) {
        clearTimeout(timeout);
        if (attempt < MAX_RETRIES) {
          // Use Retry-After header if available, otherwise exponential backoff
          const retryAfter = response.headers.get('retry-after');
          const delayMs = retryAfter
            ? parseInt(retryAfter, 10) * 1000
            : RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
          structuredLog('warn', 'llm_rate_limited', { status: response.status, attempt, delayMs });
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
      }

      if (!response.ok) {
        clearTimeout(timeout);
        const errorBody = await response.text();
        throw new Error(`LLM API error ${response.status}: ${errorBody.substring(0, 500)}`);
      }

      clearTimeout(timeout);
      return await response.json();
    } catch (err: any) {
      clearTimeout(timeout);
      if (err.name === 'AbortError') {
        throw new Error(`LLM API timed out after ${API_TIMEOUT_MS / 1000}s`);
      }
      // Retry on network errors too
      if (attempt < MAX_RETRIES && (err.code === 'ECONNRESET' || err.code === 'ECONNREFUSED')) {
        const delayMs = RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
        structuredLog('warn', 'llm_network_error', { error: err.code, attempt, delayMs });
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }

  throw new Error(`LLM API failed after ${MAX_RETRIES + 1} attempts`);
}
