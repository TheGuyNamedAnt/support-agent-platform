import type { ModelProviderResponse } from './triage-types.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  maxTokens: number;
  temperature: number;
}

export function getTriageModelConfig(): ModelProviderConfig {
  const baseUrl = process.env.TRIAGE_LLM_BASE_URL || process.env.LLM_BASE_URL || 'https://ollama.com';
  const apiKey = process.env.TRIAGE_LLM_API_KEY || process.env.LLM_API_KEY || process.env.OLLAMA_API_KEY || '';
  const model = process.env.TRIAGE_LLM_MODEL || process.env.LLM_MODEL || 'glm-5.1:cloud';
  const maxTokens = Number.parseInt(process.env.TRIAGE_LLM_MAX_TOKENS || process.env.LLM_MAX_TOKENS || '1800', 10);
  const temperature = Number.parseFloat(process.env.TRIAGE_LLM_TEMPERATURE || '0.1');

  if (!apiKey) {
    throw new Error('Missing TRIAGE_LLM_API_KEY, LLM_API_KEY, or OLLAMA_API_KEY in environment');
  }

  return {
    baseUrl: baseUrl.replace(/\/$/, ''),
    apiKey,
    model,
    maxTokens: Number.isFinite(maxTokens) ? maxTokens : 1800,
    temperature: Number.isFinite(temperature) ? temperature : 0.1,
  };
}

export async function callOllamaNativeChat(
  messages: ChatMessage[],
  config = getTriageModelConfig()
): Promise<ModelProviderResponse> {
  let lastEmptyContentError: Error | undefined;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const result = await callOllamaNativeChatOnce(messages, config);
    if (result.outputText) return result;
    lastEmptyContentError = new Error('Ollama response did not include message.content');
  }

  throw lastEmptyContentError || new Error('Ollama response did not include message.content');
}

async function callOllamaNativeChatOnce(
  messages: ChatMessage[],
  config: ModelProviderConfig
): Promise<ModelProviderResponse> {
  const startedAt = Date.now();
  const response = await fetch(`${config.baseUrl}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      stream: false,
      think: false,
      format: 'json',
      options: {
        temperature: config.temperature,
        num_predict: config.maxTokens,
      },
    }),
  });

  const latencyMs = Date.now() - startedAt;

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Ollama request failed (${response.status}): ${body.slice(0, 800)}`);
  }

  const data = await response.json() as {
    model?: string;
    message?: { content?: string };
    prompt_eval_count?: number;
    eval_count?: number;
    done_reason?: string;
  };

  const outputText = data.message?.content;
  if (!outputText) {
    return {
      provider: 'ollama_native',
      model: data.model || config.model,
      outputText: '',
      rawResponse: data,
      latencyMs,
      promptTokens: data.prompt_eval_count || 0,
      completionTokens: data.eval_count || 0,
      estimatedCost: 0,
      finishReason: data.done_reason || '',
    };
  }

  return {
    provider: 'ollama_native',
    model: data.model || config.model,
    outputText,
    rawResponse: data,
    latencyMs,
    promptTokens: data.prompt_eval_count || 0,
    completionTokens: data.eval_count || 0,
    estimatedCost: 0,
    finishReason: data.done_reason || '',
  };
}
