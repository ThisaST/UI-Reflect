/**
 * One place that turns "provider + model id" into an AgentModel, so that the
 * agent and the judge can come from different providers. Keeping one judge while
 * the agent's model family changes is what makes two sweeps comparable.
 *
 * `compat` is any other OpenAI-compatible endpoint, for example
 *   Gemini  --base-url https://generativelanguage.googleapis.com/v1beta/openai --key-env GEMINI_API_KEY
 *   Ollama  --base-url http://localhost:11434/v1   (on this machine: no key, no cost)
 */

import { AnthropicModel, type ClaudeEffort } from "./anthropic-model.js";
import type { BudgetGuard } from "./budget.js";
import { ClaudeCliModel } from "./claude-cli-model.js";
import { OllamaModel } from "./ollama-model.js";
import { OpenAICompatModel } from "./openai-compat.js";
import { OpenAIModel } from "./openai-model.js";
import type { AgentModel } from "./task-runner.js";

export const PROVIDERS = ["ollama", "openai", "anthropic", "claude-cli", "compat"] as const;
export type ProviderName = (typeof PROVIDERS)[number];

export interface MakeModelOptions {
  budget: BudgetGuard;
  price?: { input: number; output: number };
  /** anthropic and claude-cli only */
  effort?: ClaudeEffort;
  /** completion cap, reasoning included */
  maxTokens?: number;
  /** compat only */
  baseUrl?: string;
  /** compat only: NAME of the environment variable that holds the key */
  keyEnv?: string;
}

const isLocal = (url: string): boolean => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

export function makeModel(provider: ProviderName, id: string, o: MakeModelOptions): AgentModel {
  const common = {
    ...(o.price ? { pricePerMTokens: o.price } : {}),
    ...(o.maxTokens ? { maxTokens: o.maxTokens } : {}),
  };
  switch (provider) {
    case "anthropic":
      return new AnthropicModel(id, { ...common, budget: o.budget, ...(o.effort ? { effort: o.effort } : {}) });
    case "claude-cli": // the machine's Claude login; the budget counts list prices
      return new ClaudeCliModel(id, { budget: o.budget, ...(o.effort ? { effort: o.effort } : {}), ...(o.price ? { pricePerMTokens: o.price } : {}) });
    case "openai":
      return new OpenAIModel(id, { ...common, budget: o.budget });
    case "ollama":
      return new OllamaModel(id, common); // billed by subscription: nothing for the budget to count
    case "compat": {
      if (!o.baseUrl) throw new Error("--provider compat needs --base-url");
      const local = isLocal(o.baseUrl);
      if (!local && !o.keyEnv) throw new Error("--provider compat needs --key-env, the NAME of the variable with the key");
      // A price of zero would switch the spending cap off without a word.
      if (!local && !o.price) throw new Error(`no price known for "${id}": pass --price-in and --price-out`);
      return new OpenAICompatModel(
        id,
        {
          name: new URL(o.baseUrl).host,
          defaultBaseUrl: o.baseUrl,
          keyEnvVar: o.keyEnv ?? "(no key)",
          isQuotaExhausted: (status, body) =>
            status === 402 || (status === 429 && /quota|billing|credit|usage limit/i.test(body)),
        },
        { ...common, budget: o.budget, ...(local && !o.keyEnv ? { apiKey: "local" } : {}) },
      );
    }
  }
}
