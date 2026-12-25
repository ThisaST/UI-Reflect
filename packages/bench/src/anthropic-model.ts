/**
 * AnthropicModel — AgentModel backed by the Claude Messages API, through the
 * official `@anthropic-ai/sdk` (not an OpenAI-compatible shim).
 *
 * Claude is METERED, so — like OpenAIModel — this provider refuses to run
 * without a BudgetGuard. The same invariants as OpenAICompatModel hold:
 *
 *   - The key comes from the environment (ANTHROPIC_API_KEY, or any credential
 *     the SDK resolves on its own); it is never logged, never put in an error
 *     message, and never written to a transcript.
 *   - BEFORE each request the worst case (prompt + the full max_tokens
 *     allowance) is checked against the cap, so an in-flight call cannot
 *     overshoot it. AFTER it, the billed usage is recorded.
 *   - Errors are classified: auth / malformed requests are permanent; credit
 *     exhaustion and persistent rate limiting abort the sweep cleanly (the
 *     harness's "quota exhausted" path, resumable with --offset) instead of
 *     being recorded as bogus episode failures. Transient 429/5xx are retried
 *     by the SDK itself.
 *
 * ── Model behaviour notes ───────────────────────────────────────────────────
 *   - Current Claude models think adaptively; on Claude Opus 5.5 thinking cannot
 *     be disabled at all, so depth is controlled with `output_config.effort`
 *     (default here: "medium", the model's own default, set explicitly so the
 *     run is reproducible). Thinking tokens are billed as output and are
 *     therefore inside `outputTokens`.
 *   - `temperature` is not sent: current models reject sampling parameters.
 *   - No server-side refusal fallback. A fallback re-runs the turn on a
 *     DIFFERENT model, which would silently mix two agents inside one arm and
 *     confound the A-vs-B comparison. A refusal is returned as an explicit
 *     `REFUSAL` step so it shows up in the transcript and grades as a failure.
 *
 * ── Token accounting ────────────────────────────────────────────────────────
 * The perception payload is the experimental variable, so its share of the
 * billed prompt is reported separately. Claude's tokenizer is not o200k, so the
 * split is PROPORTIONAL: perception gets (o200k perception / o200k prompt) of
 * the billed `input_tokens`. Perception + other therefore always equals what
 * was actually billed, and both arms are measured the same way.
 */

import Anthropic from "@anthropic-ai/sdk";
import { measureTokens } from "@ui-reflect/schema";
import { BudgetGuard, costUsd } from "./budget.js";
import type { AgentModel, ModelRequest, ModelStep } from "./task-runner.js";

export type ClaudeEffort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * USD per 1M input/output tokens (Anthropic first-party list prices, read
 * 2026-12-24). Claude Haiku 5.5's figures are its >100K-prompt tier, the higher of
 * its two — so the budget errs toward stopping early, never toward overspending.
 * `--price-in` / `--price-out` always override.
 */
export const ANTHROPIC_PRICE_TABLE: Record<string, { input: number; output: number }> = {
  "claude-opus-5-6": { input: 4, output: 20 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.5, output: 2.5 },
  "claude-fable-5-2": { input: 8, output: 40 },
};

/** The slice of the SDK client this class uses — injectable for unit tests. */
export interface MessagesClient {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
  };
}

export interface AnthropicModelOptions {
  /** REQUIRED: Claude is metered, so a sweep without a spend ceiling is not allowed. */
  budget: BudgetGuard;
  /** completion cap per step, thinking included (default 16000) */
  maxTokens?: number;
  /** default "medium" */
  effort?: ClaudeEffort;
  /** USD per 1M input/output tokens; defaults to ANTHROPIC_PRICE_TABLE */
  pricePerMTokens?: { input: number; output: number };
  /** SDK retries on 429/5xx/connection errors (default 4) */
  maxRetries?: number;
  /** per-request timeout in ms (default 600_000) */
  timeoutMs?: number;
  /** inject a client (tests); otherwise one is built from the environment */
  client?: MessagesClient;
}

export class AnthropicModel implements AgentModel {
  readonly id: string;
  readonly pricePerMTokens: { input: number; output: number };
  private readonly client: MessagesClient;
  private readonly budget: BudgetGuard;
  private readonly maxTokens: number;
  private readonly effort: ClaudeEffort;

  constructor(modelId: string, opts: AnthropicModelOptions) {
    const price = opts.pricePerMTokens ?? ANTHROPIC_PRICE_TABLE[modelId];
    if (!price) {
      throw new Error(
        `AnthropicModel: no price known for "${modelId}". Pass pricePerMTokens explicitly ` +
          `(--price-in/--price-out) — defaulting to $0 would silently disable the budget cap. ` +
          `Known: ${Object.keys(ANTHROPIC_PRICE_TABLE).join(", ")}.`,
      );
    }
    if (!opts.budget) {
      throw new Error("AnthropicModel: a BudgetGuard is required — Claude is metered.");
    }
    this.id = modelId;
    this.pricePerMTokens = price;
    this.budget = opts.budget;
    this.maxTokens = opts.maxTokens ?? 16_000;
    this.effort = opts.effort ?? "medium";
    this.client =
      opts.client ??
      new Anthropic({ maxRetries: opts.maxRetries ?? 4, timeout: opts.timeoutMs ?? 600_000 });
  }

  async step(request: ModelRequest): Promise<ModelStep> {
    const user = [
      ...(request.history.length > 0 ? ["=== PREVIOUS STEPS ===", ...request.history, ""] : []),
      "=== CURRENT PAGE PERCEPTION ===",
      request.perception,
      "",
      "Your next action:",
    ].join("\n");

    const perceptionLocal = measureTokens(request.perception, "o200k_base");
    const promptLocal = measureTokens(request.system + "\n" + user, "o200k_base");

    // Claude's tokenizer can count up to ~1.35x o200k; size the pre-flight
    // worst case with that margin so the cap holds.
    const worstCase = costUsd(Math.ceil(promptLocal * 1.35), this.maxTokens, this.pricePerMTokens);
    this.budget.assertHeadroom(worstCase, `${this.id} step (~${promptLocal} prompt tok)`);

    let msg: Anthropic.Message;
    try {
      msg = await this.client.messages.create({
        model: this.id,
        max_tokens: this.maxTokens,
        system: request.system,
        output_config: { effort: this.effort },
        messages: [{ role: "user", content: user }],
      });
    } catch (err) {
      throw classifyError(err);
    }

    const billedIn =
      msg.usage.input_tokens +
      (msg.usage.cache_creation_input_tokens ?? 0) +
      (msg.usage.cache_read_input_tokens ?? 0);
    const billedOut = msg.usage.output_tokens;
    this.budget.record(costUsd(billedIn, billedOut, this.pricePerMTokens), billedIn, billedOut);

    let text = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (msg.stop_reason === "refusal") {
      const category = msg.stop_details?.category ?? "unspecified";
      text = `REFUSAL (model declined, category: ${category})`;
    }

    const perceptionShare = promptLocal > 0 ? perceptionLocal / promptLocal : 0;
    const perceptionInputTokens = Math.round(billedIn * perceptionShare);
    return {
      text,
      usage: {
        perceptionInputTokens,
        otherInputTokens: billedIn - perceptionInputTokens,
        outputTokens: billedOut,
      },
    };
  }
}

/**
 * Map SDK errors onto the harness's message conventions (task-bench matches on
 * "quota exhausted" / "budget exhausted" to abort-and-resume). The key is never
 * part of any message.
 */
export function classifyError(err: unknown): Error {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new Error(`Anthropic API auth failed (${err.status}). Check ANTHROPIC_API_KEY.`);
  }
  if (err instanceof Anthropic.APIError) {
    const detail = String(err.message ?? "").slice(0, 300);
    // Out of credit comes back as 400 invalid_request_error or 402.
    if (err.status === 402 || /credit balance|billing|purchase credits/i.test(detail)) {
      return new Error(`Anthropic API quota exhausted (${err.status}): ${detail}`);
    }
    // The SDK has already retried; a 429 that survives that is not going to
    // clear mid-episode. Abort cleanly rather than record a fake failure.
    if (err instanceof Anthropic.RateLimitError) {
      return new Error(`Anthropic API quota exhausted (429 after retries): ${detail}`);
    }
    if (err instanceof Anthropic.NotFoundError) {
      return new Error(`Anthropic model setup: not found (404): ${detail}`);
    }
    if (err instanceof Anthropic.BadRequestError) {
      return new Error(`Anthropic API rejected the request (${err.status}): ${detail}`);
    }
    return new Error(`Anthropic API ${err.status ?? "error"}: ${detail}`);
  }
  return err instanceof Error ? err : new Error(String(err));
}
