/**
 * task-report — assemble the Phase 4b task-success report from on-disk episode
 * transcripts (report/transcripts/<task>-<arm>.json).
 *
 * Why this exists: a sweep can span multiple provider-quota windows (task-bench
 * aborts cleanly on a quota-429 and is resumed with --offset). Each resumed run
 * writes per-episode transcripts; this tool merges the full set into the final
 * task-success.md/csv and prints the gate verdict. NO API spend.
 *
 * Usage:
 *   pnpm --filter @ui-reflect/bench task-report \
 *     [--model minimax-m3] [--judge gpt-oss:120b] \
 *     [--tasks tasks/live-tasks.json] [--arms A,B] [--out report] \
 *     [--provider ollama|openai|anthropic] [--effort medium] [--date YYYY-MM-DD] [--resumed] [--text bare|outline]
 *
 * Imports the BUILT dist (runs under `node --experimental-strip-types`, which
 * does not rewrite relative .ts imports — same convention as task-bench.ts).
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  renderTaskCsv,
  renderTaskMarkdown,
  summarizeTasks,
  taskGate,
  type ArmId,
  type Task,
  type TaskResult,
} from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main(): void {
  const modelId = flag("--model") ?? "minimax-m3";
  const judgeId = flag("--judge") ?? "gpt-oss:120b";
  const provider = (flag("--provider") ?? "ollama").toLowerCase();
  const effort = flag("--effort") ?? "medium";
  const resumed = process.argv.includes("--resumed") || provider === "ollama";
  const textMode = flag("--text") ?? "bare";
  const tasksPath = resolve(here, flag("--tasks") ?? "../tasks/live-tasks.json");
  const arms = (flag("--arms") ?? "A,B").split(",").map((s) => s.trim().toUpperCase()) as ArmId[];
  const outDir = resolve(here, "..", flag("--out") ?? "report");
  const transcriptsDir = join(outDir, "transcripts");

  const tasks = JSON.parse(readFileSync(tasksPath, "utf8")) as Task[];
  const results: TaskResult[] = [];
  const missing: string[] = [];
  const quotaTainted: string[] = [];

  for (const task of tasks) {
    for (const arm of arms) {
      const p = join(transcriptsDir, `${task.id}-${arm}.json`);
      if (!existsSync(p)) {
        missing.push(`${task.id}-${arm}`);
        continue;
      }
      const r = JSON.parse(readFileSync(p, "utf8")) as TaskResult;
      // A transcript recorded before the quota fail-fast fix may be a quota
      // artifact, not a graded episode — refuse to count it.
      if (/quota exhausted|usage limit/i.test(r.judgeRationale)) {
        quotaTainted.push(`${task.id}-${arm}`);
        continue;
      }
      results.push(r);
    }
  }

  if (missing.length > 0 || quotaTainted.length > 0) {
    if (missing.length > 0) console.error(`⛔ missing transcripts (${missing.length}): ${missing.join(", ")}`);
    if (quotaTainted.length > 0)
      console.error(`⛔ quota-tainted transcripts (${quotaTainted.length}) — re-run these tasks: ${quotaTainted.join(", ")}`);
    console.error("Refusing to write a partial report. Resume the sweep first (task-bench --offset N).");
    process.exit(1);
  }

  const meta = {
    model: modelId,
    judgeModel: judgeId,
    dateISO: flag("--date") ?? new Date().toISOString().slice(0, 10),
    maxSteps: 15,
    notes: [
      provider === "anthropic"
        ? `provider: Anthropic Messages API (metered; effort=${effort}; adaptive thinking; no refusal fallback, so one model per arm). Perception tokens are the o200k-proportional share of Claude's billed input`
        : provider === "openai"
          ? "provider: OpenAI (metered)"
          : "provider: Ollama cloud (subscription billing — USD column is 0; token counts are the cost signal)",
      "tasks: hand-curated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation",
      ...(resumed
        ? [
            "sweep ran in several parts: task-bench aborts without recording the episode on quota or budget exhaustion or a lost browser/API connection, and is resumed with --offset; this report is assembled from the merged transcripts",
          ]
        : ["report rebuilt from the run's saved transcripts (task-report); no episode was re-run"]),
      "Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here",
      textMode === "outline"
        ? "Arm A text mode: OUTLINE — long prose held back behind ` +<n>c #id`; the agent can `read <id>` (describe_element) and the read text is counted as perception tokens"
        : "Arm A text mode: bare (the get_ui_snapshot default)",
      "Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B",
    ],
  };

  writeFileSync(join(outDir, "task-success.md"), renderTaskMarkdown(results, meta));
  writeFileSync(join(outDir, "task-success.csv"), renderTaskCsv(results));
  console.log(`wrote ${join(outDir, "task-success.md")} and .csv from ${results.length} transcripts (${tasks.length} tasks × [${arms.join(",")}])`);

  const summaries = summarizeTasks(results);
  if (summaries.some((s) => s.arm === "A") && summaries.some((s) => s.arm === "B")) {
    console.log(`\nGATE: ${taskGate(summaries, results).detail}`);
  }
}

main();
