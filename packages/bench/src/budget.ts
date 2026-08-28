/**
 * BudgetGuard — a HARD spend ceiling for metered providers.
 *
 * The Ollama runs were subscription-billed (USD always 0), so the harness's cost
 * accounting was never load-bearing. On a metered provider (OpenAI) it is: a
 * 50-task × 2-arm sweep is ~100 episodes × up to 15 steps × two models (agent +
 * judge), and Wikipedia-sized perceptions run 45k–142k tokens per episode. That
 * is easy to misjudge by an order of magnitude, so the ceiling is enforced by
 * the code rather than by estimation.
 *
 * How the cap is enforced:
 *   - BEFORE each request, the caller declares the request's WORST-CASE cost
 *     (measured prompt tokens at the input price + the full max_tokens
 *     completion allowance at the output price). If that worst case would breach
 *     the cap, the call is refused — so the cap cannot be overshot by an
 *     in-flight request.
 *   - AFTER each request, actual usage is recorded and the running total tightens.
 *
 * A breach throws an Error containing "budget exhausted", which task-bench
 * already treats as a clean abort-and-resume signal (same path as provider quota
 * exhaustion) — completed episodes keep their transcripts and the sweep resumes
 * with --offset once the operator raises the cap.
 *
 * One guard instance is shared by the agent model AND the judge model so the cap
 * covers total sweep spend, not per-model spend.
 */

export interface BudgetSnapshot {
  capUsd: number;
  spentUsd: number;
  remainingUsd: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

export class BudgetGuard {
  private spent = 0;
  private calls = 0;
  private inputTokens = 0;
  private outputTokens = 0;

  /**
   * @param capUsd hard ceiling in USD. Must be finite and > 0 — an unbounded
   *   "budget" is not a budget, and defaulting to Infinity is exactly the
   *   footgun this class exists to prevent.
   */
  constructor(readonly capUsd: number) {
    if (!Number.isFinite(capUsd) || capUsd <= 0) {
      throw new RangeError(`BudgetGuard: capUsd must be a finite positive number (got ${capUsd})`);
    }
  }

  get spentUsd(): number {
    return this.spent;
  }

  get remainingUsd(): number {
    return Math.max(0, this.capUsd - this.spent);
  }

  snapshot(): BudgetSnapshot {
    return {
      capUsd: this.capUsd,
      spentUsd: this.spent,
      remainingUsd: this.remainingUsd,
      calls: this.calls,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
    };
  }

  /**
   * Refuse a request whose worst case would breach the cap. Called BEFORE the
   * request goes out, so the ceiling holds even for a request that returns the
   * maximum completion length.
   */
  assertHeadroom(worstCaseUsd: number, label: string): void {
    if (this.spent + worstCaseUsd > this.capUsd) {
      throw new Error(
        `budget exhausted: ${label} could cost up to $${worstCaseUsd.toFixed(4)}, ` +
          `but only $${this.remainingUsd.toFixed(4)} of the $${this.capUsd.toFixed(2)} cap remains ` +
          `(spent $${this.spent.toFixed(4)} over ${this.calls} calls). ` +
          `Raise --budget-usd to continue, then resume the sweep with --offset.`,
      );
    }
  }

  /** Record a completed request's ACTUAL cost and usage. */
  record(usd: number, inputTokens: number, outputTokens: number): void {
    this.spent += usd;
    this.calls += 1;
    this.inputTokens += inputTokens;
    this.outputTokens += outputTokens;
  }
}

/** USD for a request, given per-1M-token prices. */
export function costUsd(
  inputTokens: number,
  outputTokens: number,
  price: { input: number; output: number },
): number {
  return (inputTokens * price.input + outputTokens * price.output) / 1e6;
}
