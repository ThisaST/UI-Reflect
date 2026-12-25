/**
 * OpenAIModel — AgentModel backed by OpenAI's /v1/chat/completions.
 *
 * Unlike the Ollama runs (subscription-billed, USD always 0), OpenAI is METERED:
 * every token is money, so this provider is always used with a BudgetGuard.
 *
 * ── On the price table ──────────────────────────────────────────────────────
 * Prices change, and a stale price silently weakens the budget cap. Two
 * deliberate choices follow from that:
 *
 *   1. The built-in figures are rounded UP from the last prices known to the
 *      author. The failure mode is therefore "the guard stops the sweep earlier
 *      than strictly necessary", never "the sweep quietly overspends".
 *   2. `--price-in` / `--price-out` always override, and `openai-preflight`
 *      prints the assumed prices next to the live model list so they can be
 *      checked against platform.openai.com/docs/pricing before a sweep starts.
 *
 * A model with no table entry has NO assumed price: the caller must pass one
 * explicitly rather than get a silent zero, because a zero price would disable
 * the budget cap entirely.
 */

import type { BudgetGuard } from "./budget.js";
import { OpenAICompatModel, type OpenAICompatOptions, type ProviderSpec } from "./openai-compat.js";

const OPENAI: ProviderSpec = {
  name: "OpenAI",
  defaultBaseUrl: "https://api.openai.com/v1",
  keyEnvVar: "OPENAI_API_KEY",
  // A plain 429 is rate limiting (retry); `insufficient_quota` means the
  // account is out of credit (permanent — abort so the operator can top up).
  isQuotaExhausted: (status, body) =>
    (status === 429 || status === 402) && /insufficient_quota|billing|exceeded your current quota/i.test(body),
  // `max_tokens` is deprecated and some models reject it; the new name works for
  // all. After the gpt-4 line, models may insist on the default temperature.
  tokenLimitField: "max_completion_tokens",
  takesTemperature: (id) => /^gpt-4/.test(id),
};

/**
 * USD per 1M tokens, rounded UP from last-known list prices (see header).
 * VERIFY against current pricing before trusting a budget projection.
 */
export const OPENAI_PRICE_TABLE: Record<string, { input: number; output: number }> = {
  "gpt-4o-mini": { input: 0.2, output: 0.7 },
  "gpt-4.1-nano": { input: 0.15, output: 0.5 },
  "gpt-4.1-mini": { input: 0.5, output: 1.8 },
  "gpt-4.1": { input: 2.5, output: 9.0 },
  "gpt-4o": { input: 3.0, output: 11.0 },
  "o4-mini": { input: 1.3, output: 5.0 },
  // Exact list prices, read on 2026-12-24 (developers.openai.com/api/docs/pricing),
  // for prompts up to 272K tokens.
  "gpt-6-luna": { input: 0.1, output: 0.5 },
  "gpt-6.1-terra": { input: 1.0, output: 5.0 },
  "gpt-6.2-sol": { input: 2.0, output: 10.0 },
};

export interface OpenAIModelOptions extends Omit<OpenAICompatOptions, "budget"> {
  /** REQUIRED: OpenAI is metered, so a sweep without a spend ceiling is not allowed. */
  budget: BudgetGuard;
}

export class OpenAIModel extends OpenAICompatModel {
  constructor(modelId: string, opts: OpenAIModelOptions) {
    const price = opts.pricePerMTokens ?? OPENAI_PRICE_TABLE[modelId];
    if (!price) {
      throw new Error(
        `OpenAIModel: no price known for "${modelId}". Pass pricePerMTokens explicitly ` +
          `(--price-in/--price-out) — defaulting to $0 would silently disable the budget cap. ` +
          `Known: ${Object.keys(OPENAI_PRICE_TABLE).join(", ")}.`,
      );
    }
    if (!opts.budget) {
      throw new Error("OpenAIModel: a BudgetGuard is required — OpenAI is metered.");
    }
    super(modelId, OPENAI, { ...opts, pricePerMTokens: price });
  }
}

/** List the models the key can actually reach. Free — /v1/models is not billed. */
export async function listOpenAIModels(apiKey = process.env.OPENAI_API_KEY): Promise<string[]> {
  if (!apiKey) throw new Error("listOpenAIModels: set OPENAI_API_KEY in your environment.");
  const res = await fetch("https://api.openai.com/v1/models", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    // Never echo the key, even on failure.
    throw new Error(`OpenAI /v1/models failed (${res.status}): ${detail}`);
  }
  const data = (await res.json()) as { data?: Array<{ id?: string }> };
  return (data.data ?? []).map((m) => m.id ?? "").filter(Boolean).sort();
}

/**
 * Project the worst-case cost of a sweep BEFORE spending anything, from the
 * perception-token distribution the token table already measured.
 *
 * Deliberately pessimistic: it assumes every episode runs to the step cap and
 * every completion fills the whole max_tokens allowance. Real sweeps come in
 * well under this — the point is that the number is an upper bound you can
 * safely compare against a budget.
 */
export function projectSweepCostUsd(args: {
  tasks: number;
  arms: number;
  maxSteps: number;
  /** median perception tokens per STEP for each arm (from the token table) */
  medianPerceptionTokensPerStep: number;
  /** system prompt + accumulated history per step */
  otherInputTokensPerStep: number;
  maxOutputTokensPerStep: number;
  agentPrice: { input: number; output: number };
  /** one judge call per episode, dominated by the final page + action log */
  judgeInputTokens: number;
  judgeOutputTokens: number;
  judgePrice: { input: number; output: number };
}): { agentUsd: number; judgeUsd: number; totalUsd: number; episodes: number } {
  const episodes = args.tasks * args.arms;
  const perStepIn = args.medianPerceptionTokensPerStep + args.otherInputTokensPerStep;
  const agentUsd =
    (episodes *
      args.maxSteps *
      (perStepIn * args.agentPrice.input + args.maxOutputTokensPerStep * args.agentPrice.output)) /
    1e6;
  const judgeUsd =
    (episodes * (args.judgeInputTokens * args.judgePrice.input + args.judgeOutputTokens * args.judgePrice.output)) /
    1e6;
  return { agentUsd, judgeUsd, totalUsd: agentUsd + judgeUsd, episodes };
}
