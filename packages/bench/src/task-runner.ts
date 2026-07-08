/**
 * ============================================================================
 * PHASE 4b STUB — task-success benchmark. INTERFACES ONLY.
 * ============================================================================
 *
 * This file defines the shape of the live, model-driven task-success run (the
 * OTHER half of the go/no-go gate) but deliberately does NOT call any model.
 * Running it for real needs an API key and a spend budget ($300–1,500, per
 * docs/benchmark-harness.md §Cost control) and is a separate, human-launched
 * task. `runTask` throws until that phase is built.
 *
 * The design constraints it must honor when implemented:
 *   - Same model, prompt template, action space, and max-steps across arms; ONLY
 *     the perception payload differs (that is the whole experiment).
 *   - Cap steps at 20/task.
 *   - Interleave arms per task (A,B,C,A,B,C…) so live-site drift doesn't bias one
 *     arm.
 *   - Per-task metrics: input tokens (perception-payload split out from the
 *     rest), output tokens, steps, success + judge rationale, wall-clock, USD.
 *   - Volume on a cheap model; exactly ONE frontier-model headline sweep.
 *   - Failed tasks stay in; report x/N with a 95% Wilson interval.
 */

import type { ArmId } from "./arms.js";

export type { ArmId };

/** A single benchmark task (e.g. an Online-Mind2Web login-free item). */
export interface Task {
  id: string;
  /** natural-language goal handed to the agent */
  goal: string;
  /** page the agent starts on */
  startUrl: string;
  /** rubric text the judge uses to grade success (WebJudge-style) */
  successRubric: string;
  /** optional cap; defaults to the harness max (20) */
  maxSteps?: number;
}

/** One turn's token accounting, with the perception payload split out. */
export interface TokenUsage {
  /** tokens spent on the perception payload specifically (the arm's contribution) */
  perceptionInputTokens: number;
  /** all other input tokens (system prompt, history, tool schemas) */
  otherInputTokens: number;
  outputTokens: number;
}

/** A model's response to one step. */
export interface ModelStep {
  /** raw assistant text / tool call the harness will parse into an action */
  text: string;
  usage: TokenUsage;
}

/** Messages passed to the model for one step (kept minimal/structural here). */
export interface ModelRequest {
  system: string;
  /** the arm-specific perception payload for this step */
  perception: string;
  /** prior turns, already serialized */
  history: string[];
}

/**
 * The model abstraction. The real implementation wraps a provider SDK; unit
 * tests use {@link MockModel}. `pricePerMTokens` lets the harness compute USD.
 */
export interface AgentModel {
  readonly id: string;
  /** USD per 1M input / output tokens, for cost accounting */
  readonly pricePerMTokens: { input: number; output: number };
  step(request: ModelRequest): Promise<ModelStep>;
}

/** WebJudge-style grading result. */
export interface JudgeResult {
  success: boolean;
  /** the judge's free-text justification (published in transcripts) */
  rationale: string;
}

/** Everything recorded for one (task, arm) run. */
export interface TaskResult {
  taskId: string;
  arm: ArmId;
  success: boolean;
  judgeRationale: string;
  steps: number;
  perceptionInputTokens: number;
  otherInputTokens: number;
  outputTokens: number;
  wallClockMs: number;
  usd: number;
  /** raw transcript for publication (redact API keys only) */
  transcript: string[];
}

export interface RunTaskDeps {
  model: AgentModel;
  /** produces the arm-specific perception payload for the current page state */
  perceive: (arm: ArmId) => Promise<string>;
  /** grades the final state against the rubric */
  judge: (task: Task, transcript: string[]) => Promise<JudgeResult>;
}

/**
 * Run ONE (task, arm) episode. PHASE 4b — not implemented. The signature is
 * fixed so callers and tests can compile against it today.
 *
 * @throws always, until the Phase 4b live runner is built.
 */
export async function runTask(_task: Task, _arm: ArmId, _deps: RunTaskDeps): Promise<TaskResult> {
  throw new Error(
    "runTask is a Phase 4b stub: the live model-driven task-success benchmark is not implemented. " +
      "It requires an API key and a spend budget and must be launched as a separate, human-approved run. " +
      "See docs/benchmark-harness.md §Cost control.",
  );
}

/**
 * A deterministic, offline model for wiring/tests — NEVER hits a network. It
 * replays a fixed script of responses and counts tokens with the real tokenizer
 * so the accounting path is exercised without spend.
 */
export class MockModel implements AgentModel {
  readonly id = "mock-model";
  readonly pricePerMTokens = { input: 0, output: 0 };
  private i = 0;

  constructor(private readonly script: string[] = ["done"]) {}

  async step(request: ModelRequest): Promise<ModelStep> {
    const text = this.script[Math.min(this.i, this.script.length - 1)] ?? "done";
    this.i++;
    // Lazy import to keep this stub file free of a hard schema coupling at the
    // top level; the real tokenizer is used, never a char count.
    const { measureTokens } = await import("@ui-reflect/schema");
    return {
      text,
      usage: {
        perceptionInputTokens: measureTokens(request.perception, "o200k_base"),
        otherInputTokens: measureTokens(request.system + request.history.join("\n"), "o200k_base"),
        outputTokens: measureTokens(text, "o200k_base"),
      },
    };
  }
}
