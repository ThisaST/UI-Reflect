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

export type { Proportion, PairedTable, PairedDifference } from "./stats.js";
export {
  wilsonInterval,
  mean,
  median,
  pctReduction,
  pairedTable,
  mcnemarExactP,
  pairedDifference,
  pairedHalfWidthAt,
  clusteredInterval,
} from "./stats.js";

export type { ReportMeta, TokenSummary } from "./report.js";
export {
  TOKEN_GATE_THRESHOLD,
  summarize,
  headlineSentence,
  renderMarkdown,
  renderCsv,
} from "./report.js";

// Phase 4b — the live task-success runner.
export type {
  Task,
  TokenUsage,
  ModelStep,
  ModelRequest,
  AgentModel,
  JudgeResult,
  TaskResult,
  RunTaskDeps,
  LiveAction,
  ArmDriver,
} from "./task-runner.js";
export {
  runTask,
  MockModel,
  parseAction,
  formatAction,
  buildSystemPrompt,
  MAX_STEPS_CAP,
  SWEEP_STOP_RE,
  containsAnswer,
} from "./task-runner.js";

export type { OllamaModelOptions } from "./ollama-model.js";
export { OllamaModel } from "./ollama-model.js";

export type { OpenAICompatOptions, ProviderSpec } from "./openai-compat.js";
export { OpenAICompatModel } from "./openai-compat.js";

export type { OpenAIModelOptions } from "./openai-model.js";
export {
  OpenAIModel,
  OPENAI_PRICE_TABLE,
  listOpenAIModels,
  projectSweepCostUsd,
} from "./openai-model.js";

export type { AnthropicModelOptions, ClaudeEffort, MessagesClient } from "./anthropic-model.js";
export { AnthropicModel, ANTHROPIC_PRICE_TABLE, classifyError } from "./anthropic-model.js";

export type { ClaudeCliModelOptions, CliReply, RunCli } from "./claude-cli-model.js";
export { ClaudeCliModel } from "./claude-cli-model.js";

export type { MakeModelOptions, ProviderName } from "./providers.js";
export { makeModel, PROVIDERS } from "./providers.js";

export type { BudgetSnapshot } from "./budget.js";
export { BudgetGuard, costUsd } from "./budget.js";

export type { LivePage, LiveLocator } from "./live-drivers.js";
export { ArmADriver, ArmBDriver, GROUND_TRUTH_EXPR } from "./live-drivers.js";

export { makeLlmJudge, parseJudgeReply } from "./judge.js";

export type { TaskBenchMeta, ArmTaskSummary, TaskGateVerdict, FailureKind } from "./task-report.js";
export {
  SUCCESS_GATE_MARGIN,
  TASK_TOKEN_GATE_THRESHOLD,
  summarizeTasks,
  taskGate,
  renderTaskMarkdown,
  renderTaskCsv,
  classifyFailure,
  rejectedTargetSteps,
  failureTaxonomy,
} from "./task-report.js";
export { openLists } from "./open-lists.js";
