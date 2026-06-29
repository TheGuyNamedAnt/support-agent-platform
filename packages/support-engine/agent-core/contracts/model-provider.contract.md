# Model Provider Contract

The support-agent core should call models through a provider interface instead of hardcoding one vendor.

## Provider Responsibilities

- Accept normalized chat messages.
- Support model configuration by profile or environment.
- Return text output and raw metadata.
- Return token counts and latency when available.
- Normalize provider errors.
- Support retries and fallback policy outside the prompt.
- Preserve enough request/response metadata for replay.

## Required Request Fields

- `provider`
- `model`
- `messages`
- `temperature`
- `max_output_tokens`
- `response_format`
- `run_id`
- `trace_id`

## Required Response Fields

- `provider`
- `model`
- `output_text`
- `raw_response`
- `latency_ms`
- `prompt_tokens`
- `completion_tokens`
- `estimated_cost`
- `finish_reason`
- `error`

## Initial Providers

- Ollama native `/api/chat`.
- Ollama OpenAI-compatible chat completions if needed.
- OpenAI chat/responses later.
- Anthropic messages later.

## Production Rules

- Provider selection must be config-driven.
- Prompt version and model config must be logged on every run.
- Model fallbacks must be visible in observability.
- A model/provider can be disabled by incident mode.

