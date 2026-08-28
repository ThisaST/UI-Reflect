/**
 * OllamaModel — AgentModel backed by Ollama's cloud API (OpenAI-compatible
 * /v1/chat/completions endpoint at https://ollama.com).
 *
 * All transport, retry, budget, and token-accounting behavior lives in
 * OpenAICompatModel; this file is the Ollama-specific configuration.
 *
 * Ollama cloud is subscription-billed, so the default pricePerMTokens is 0/0 —
 * token counts, not dollars, are the cost signal there. Pass real prices if you
 * point this at a metered Ollama-compatible endpoint.
 *
 * Free-tier note: Ollama enforces a per-session usage limit that returns 429
 * with "session usage limit" once exceeded. That is quota exhaustion, not a
 * transient rate limit, so it aborts the sweep for clean resumption rather than
 * being retried into a wall of bogus episode failures.
 */

import { OpenAICompatModel, type OpenAICompatOptions } from "./openai-compat.js";

export type OllamaModelOptions = OpenAICompatOptions;

const OLLAMA: import("./openai-compat.js").ProviderSpec = {
  name: "Ollama",
  defaultBaseUrl: "https://ollama.com/v1",
  keyEnvVar: "OLLAMA_API_KEY",
  isQuotaExhausted: (status, body) => status === 429 && /usage limit|quota/i.test(body),
};

export class OllamaModel extends OpenAICompatModel {
  constructor(modelId: string, opts: OllamaModelOptions = {}) {
    super(modelId, OLLAMA, opts);
  }
}
