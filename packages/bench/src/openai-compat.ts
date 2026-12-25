/**
 * Shared client for OpenAI-compatible /v1/chat/completions providers.
 *
 * Ollama cloud and OpenAI speak the same wire protocol, so both providers are
 * thin configurations of this class (see ollama-model.ts, openai-model.ts)
 * rather than two copies of the same retry/accounting logic.
 *
 * Invariants this class holds:
 *   - The API key comes from the environment; it is NEVER logged, never included
 *     in an error message, and never written to a transcript.
 *   - Token accounting splits the perception payload out from everything else:
 *     totals come from the provider's `usage`, and the perception share is
 *     measured with the real tokenizer (o200k_base) and subtracted, because the
 *     perception payload IS the experimental variable.
 *   - Errors are classified, not blanket-retried: auth and malformed-request
 *     failures are permanent; rate limits and 5xx back off and retry; quota and
 *     budget exhaustion abort the sweep cleanly for later resumption.
 *   - When a BudgetGuard is attached, no request goes out that could breach the
 *     cap even if it returns the maximum completion length.
 */

import { measureTokens } from "@ui-reflect/schema";
import { BudgetGuard, costUsd } from "./budget.js";
import type { AgentModel, ModelRequest, ModelStep } from "./task-runner.js";

export interface OpenAICompatOptions {
  baseUrl?: string;
  apiKey?: string;
  /** completion cap per step (default 4096 — reasoning models need headroom) */
  maxTokens?: number;
  /** default 0 (determinism matters more than flair here) */
  temperature?: number;
  /** USD per 1M input/output tokens */
  pricePerMTokens?: { input: number; output: number };
  /** attempts per step on rate-limit/5xx/network errors (default 4) */
  maxRetries?: number;
  /** per-request abort timeout in ms (default 240_000) */
  timeoutMs?: number;
  /** shared hard spend ceiling (agent + judge share one guard) */
  budget?: BudgetGuard;
}

interface ChatResponse {
  choices?: Array<{
    message?: { content?: string | null; reasoning?: string | null };
    finish_reason?: string;
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface ProviderSpec {
  /** human name used in error messages, e.g. "OpenAI" */
  name: string;
  defaultBaseUrl: string;
  /** env var the key is read from */
  keyEnvVar: string;
  /**
   * Decide whether a 429/4xx body means the account's quota/credit is gone
   * (permanent, abort the sweep) rather than a transient rate limit (retry).
   */
  isQuotaExhausted(status: number, body: string): boolean;
  /** Name of the completion-cap field (default `max_tokens`). */
  tokenLimitField?: "max_tokens" | "max_completion_tokens";
  /** Whether this model takes a temperature (default yes). Reasoning models often reject it. */
  takesTemperature?(modelId: string): boolean;
}

export class OpenAICompatModel implements AgentModel {
  readonly id: string;
  readonly pricePerMTokens: { input: number; output: number };
  protected readonly baseUrl: string;
  private readonly apiKey: string;
  protected readonly maxTokens: number;
  protected readonly temperature: number;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly budget: BudgetGuard | undefined;
  private readonly spec: ProviderSpec;

  constructor(modelId: string, spec: ProviderSpec, opts: OpenAICompatOptions = {}) {
    this.id = modelId;
    this.spec = spec;
    this.baseUrl = (opts.baseUrl ?? spec.defaultBaseUrl).replace(/\/+$/, "");
    const key = opts.apiKey ?? process.env[spec.keyEnvVar];
    if (!key) {
      throw new Error(
        `${spec.name}: set ${spec.keyEnvVar} in your environment (or pass apiKey) — no key, no run.`,
      );
    }
    this.apiKey = key;
    this.maxTokens = opts.maxTokens ?? 4096;
    this.temperature = opts.temperature ?? 0;
    this.pricePerMTokens = opts.pricePerMTokens ?? { input: 0, output: 0 };
    this.maxRetries = opts.maxRetries ?? 4;
    this.timeoutMs = opts.timeoutMs ?? 240_000;
    this.budget = opts.budget;
  }

  async step(request: ModelRequest): Promise<ModelStep> {
    const user = [
      ...(request.history.length > 0 ? ["=== PREVIOUS STEPS ===", ...request.history, ""] : []),
      "=== CURRENT PAGE PERCEPTION ===",
      request.perception,
      "",
      "Your next action:",
    ].join("\n");

    const perceptionTok = measureTokens(request.perception, "o200k_base");
    const localPromptTok = measureTokens(request.system + user, "o200k_base"); // `user` has the perception in it

    // Hard cap: refuse a request whose worst case (full completion allowance)
    // would breach the budget. Checked BEFORE the request goes out.
    if (this.budget) {
      // Other tokenizers can count up to about 1.35x o200k.
      const worstCase = costUsd(Math.ceil(localPromptTok * 1.35), this.maxTokens, this.pricePerMTokens);
      this.budget.assertHeadroom(worstCase, `${this.id} step (~${localPromptTok} prompt tok)`);
    }

    const body = JSON.stringify({
      model: this.id,
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: user },
      ],
      [this.spec.tokenLimitField ?? "max_tokens"]: this.maxTokens,
      ...((this.spec.takesTemperature?.(this.id) ?? true) ? { temperature: this.temperature } : {}),
    });

    const data = await this.post(body);
    const msg = data.choices?.[0]?.message;
    // Reasoning models may put text in `reasoning` with an empty `content`.
    const text = (msg?.content?.trim() ? msg.content : (msg?.reasoning ?? "")) ?? "";

    const promptTok = data.usage?.prompt_tokens ?? localPromptTok;
    const completionTok = data.usage?.completion_tokens ?? measureTokens(text, "o200k_base");
    this.budget?.record(
      costUsd(promptTok, completionTok, this.pricePerMTokens),
      promptTok,
      completionTok,
    );

    // A local server with a small context window cuts the prompt without an
    // error. The arm with the longer pages would lose for that alone. Tokenizers
    // differ by far less than half, so this is a cut, not a different count.
    if (promptTok < localPromptTok / 2) {
      throw new Error(
        `${this.spec.name} model setup: the server read ${promptTok} of about ${localPromptTok} prompt tokens. ` +
          `Raise its context length (for Ollama: OLLAMA_CONTEXT_LENGTH).`,
      );
    }

    return {
      text,
      usage: {
        perceptionInputTokens: Math.min(perceptionTok, promptTok),
        otherInputTokens: Math.max(0, promptTok - perceptionTok),
        outputTokens: completionTok,
      },
    };
  }

  private async post(body: string): Promise<ChatResponse> {
    let lastErr: Error = new Error("unreachable");
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
      try {
        const res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.apiKey}`,
          },
          body,
          signal: ctl.signal,
        });
        if (res.ok) {
          return (await res.json()) as ChatResponse;
        }
        const detail = (await res.text().catch(() => "")).slice(0, 300);

        // Permanent — never echo the key.
        if (res.status === 401 || res.status === 403) {
          throw new Error(`${this.spec.name} API auth failed (${res.status}). Check ${this.spec.keyEnvVar}.`);
        }
        if (res.status === 404) {
          throw new Error(`${this.spec.name} model setup: ${this.id} was not found (404): ${detail}`);
        }
        if (res.status === 400) {
          throw new Error(`${this.spec.name} API rejected the request (${res.status}): ${detail}`);
        }
        // Quota/credit exhaustion will not clear within retry backoff — surface
        // it so the harness aborts the sweep instead of recording bogus failures.
        if (this.spec.isQuotaExhausted(res.status, detail)) {
          throw new Error(`${this.spec.name} API quota exhausted (${res.status}): ${detail}`);
        }

        // A rate limit that outlasts the retries will not clear within the
        // episode either: worded so that the sweep stops and can be resumed.
        lastErr = new Error(
          res.status === 429
            ? `${this.spec.name} API quota exhausted (429 after retries): ${detail}`
            : `${this.spec.name} API ${res.status}: ${detail}`,
        );
        const retryAfter = Number(res.headers.get("retry-after"));
        const backoff =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 60_000)
            : Math.min(2000 * 2 ** (attempt - 1), 30_000);
        await sleep(backoff);
      } catch (err) {
        if (
          err instanceof Error &&
          /auth failed|model setup|rejected the request|quota exhausted|budget exhausted/.test(err.message)
        ) {
          throw err;
        }
        lastErr = err instanceof Error ? err : new Error(String(err));
        await sleep(Math.min(2000 * 2 ** (attempt - 1), 30_000));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }
}
