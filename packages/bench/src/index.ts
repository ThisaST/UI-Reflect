/**
 * @ui-reflect/bench — Phase 4 benchmark harness.
 *
 * Two halves:
 *   1. Token comparison (this build) — no API spend, publishable now. Arm A
 *      (UI-Reflect IR) vs Arm B (Playwright ARIA snapshot, the incumbent) vs
 *      Arm C (raw AXTree, a strawman).
 *   2. Task success (task-runner.ts) — interfaces only; the live, model-driven
 *      run is a separate, budgeted, human-launched Phase 4b task.
 *
 * See docs/benchmark-harness.md for the go/no-go gate.
 */

export type { ArmId, ArmTokens, ArmResult, AriaSnapshotPage, ReflectArmOptions } from "./arms.js";
export { ARM_LABELS, reflectArm, ariaSnapshotArm, rawAxArm, rawAxResult } from "./arms.js";

export type {
  Reduction,
  TokenRow,
  TokenTable,
  TokenTableMeta,
  RunTokenTableOptions,
} from "./token-table.js";
export { assembleRow, runTokenTable } from "./token-table.js";

export type { Proportion } from "./stats.js";
export { wilsonInterval, mean, median, pctReduction } from "./stats.js";

export type { ReportMeta, TokenSummary } from "./report.js";
export {
  TOKEN_GATE_THRESHOLD,
  summarize,
  headlineSentence,
  renderMarkdown,
  renderCsv,
} from "./report.js";

// Phase 4b (stub — interfaces only, no model calls).
export type {
  Task,
  TokenUsage,
  ModelStep,
  ModelRequest,
  AgentModel,
  JudgeResult,
  TaskResult,
  RunTaskDeps,
} from "./task-runner.js";
export { runTask, MockModel } from "./task-runner.js";
