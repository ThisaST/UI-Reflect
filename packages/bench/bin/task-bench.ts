/**
 * task-bench — the LIVE task-success benchmark (Phase 4b, the second half of
 * the go/no-go gate). Runs Arm A (UI-Reflect IR) and Arm B (Playwright ARIA
 * snapshot) agents over the same self-launched managed browser, grades each
 * episode with an LLM judge, and writes the report + full transcripts.
 *
 * Costs REAL API usage. Needs the provider's key in the environment:
 * ANTHROPIC_API_KEY (--provider anthropic, Claude via the official SDK),
 * OPENAI_API_KEY (--provider openai) or OLLAMA_API_KEY (default, Ollama cloud).
 * Metered providers (anthropic, openai) run under a hard --budget-usd cap. Arms are interleaved per task (A,B per task, not all-A then all-B)
 * so live-site drift doesn't bias one arm.
 *
 * Usage:
 *   OLLAMA_API_KEY=... pnpm --filter @ui-reflect/bench task-bench \
 *     [--model deepseek-v4-flash] [--judge deepseek-v4-pro] \
 *     [--tasks tasks/live-tasks.json] [--arms A,B] [--limit N] [--offset N] \
 *     [--max-steps 15] [--settle-ms 800] [--text bare|outline] [--out report]
 *   ANTHROPIC_API_KEY=... pnpm --filter @ui-reflect/bench task-bench \
 *     --provider anthropic --model claude-opus-5-5 --judge claude-opus-5-5 \
 *     --budget-usd 60 [--effort medium] --out report/claude-opus-5-5
 *
 * Imports the BUILT dist (runs under `node --experimental-strip-types`, which
 * does not rewrite relative .ts imports — same convention as token-table.ts).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { launchBrowser } from "@ui-reflect/mcp-server";
import { chromium } from "playwright-core";
import {
  AnthropicModel,
  ArmADriver,
  ArmBDriver,
  BudgetGuard,
  makeLlmJudge,
  OllamaModel,
  OpenAIModel,
  renderTaskCsv,
  renderTaskMarkdown,
  runTask,
  summarizeTasks,
  taskGate,
  type ArmDriver,
  type ArmId,
  type LivePage,
  type Task,
  type TaskResult,
} from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const provider = (flag("--provider") ?? "ollama").toLowerCase();
  if (provider !== "ollama" && provider !== "openai" && provider !== "anthropic") {
    console.error(`unknown --provider "${provider}" (expected: ollama | openai | anthropic)`);
    process.exit(1);
  }
  const keyEnv =
    provider === "openai" ? "OPENAI_API_KEY" : provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OLLAMA_API_KEY";
  if (!process.env[keyEnv]) {
    console.error(`${keyEnv} is not set — refusing to start a paid run.`);
    console.error(`Set it in your shell (never in a file): export ${keyEnv}=...`);
    process.exit(1);
  }

  const defaults: Record<string, [string, string]> = {
    openai: ["gpt-4o-mini", "gpt-4o-mini"],
    anthropic: ["claude-opus-5-5", "claude-opus-5-5"],
    ollama: ["minimax-m3", "gpt-oss:120b"],
  };
  const modelId = flag("--model") ?? defaults[provider]![0];
  const judgeId = flag("--judge") ?? defaults[provider]![1];
  const effort = (flag("--effort") ?? "medium") as "low" | "medium" | "high" | "xhigh" | "max";
  const tasksPath = resolve(here, flag("--tasks") ?? "../tasks/live-tasks.json");
  const arms = (flag("--arms") ?? "A,B").split(",").map((s) => s.trim().toUpperCase()) as ArmId[];
  const limit = Number(flag("--limit") ?? Infinity);
  const offset = Number(flag("--offset") ?? 0);
  const maxSteps = Number(flag("--max-steps") ?? 15);
  const textMode = (flag("--text") ?? "bare") as "bare" | "outline";
  if (textMode !== "bare" && textMode !== "outline") throw new Error(`--text must be bare or outline, got ${textMode}`);
  const settleMs = Number(flag("--settle-ms") ?? 800);
  const outDir = resolve(here, "..", flag("--out") ?? "report");

  const allTasks = JSON.parse(readFileSync(tasksPath, "utf8")) as Task[];
  const tasks = allTasks.slice(offset, offset + (Number.isFinite(limit) ? limit : allTasks.length));

  console.log(
    `task-bench: ${tasks.length} task(s) × arms [${arms.join(",")}] | agent=${modelId} judge=${judgeId} | maxSteps=${maxSteps}`,
  );

  // Metered providers get a HARD spend ceiling shared by agent + judge, so the
  // cap bounds total sweep spend rather than per-model spend. A breach aborts
  // the sweep on the same clean abort/resume path as provider quota exhaustion.
  let model;
  let judgeModel;
  let budget: BudgetGuard | undefined;
  const priceIn = flag("--price-in");
  const priceOut = flag("--price-out");
  const priceOverride =
    priceIn !== undefined && priceOut !== undefined
      ? { input: Number(priceIn), output: Number(priceOut) }
      : undefined;
  if (provider === "anthropic") {
    const budgetUsd = Number(flag("--budget-usd") ?? 3);
    budget = new BudgetGuard(budgetUsd);
    model = new AnthropicModel(modelId, {
      budget,
      effort,
      ...(priceOverride ? { pricePerMTokens: priceOverride } : {}),
    });
    judgeModel = new AnthropicModel(judgeId, {
      budget,
      effort,
      ...(priceOverride ? { pricePerMTokens: priceOverride } : {}),
    });
    console.log(
      `budget: HARD cap $${budgetUsd.toFixed(2)} shared by agent+judge | effort=${effort} | ` +
        `agent $${model.pricePerMTokens.input}/$${model.pricePerMTokens.output} per 1M in/out`,
    );
  } else if (provider === "openai") {
    const budgetUsd = Number(flag("--budget-usd") ?? 3);
    budget = new BudgetGuard(budgetUsd);
    model = new OpenAIModel(modelId, { budget, ...(priceOverride ? { pricePerMTokens: priceOverride } : {}) });
    judgeModel = new OpenAIModel(judgeId, {
      budget,
      maxTokens: 2048,
      ...(priceOverride ? { pricePerMTokens: priceOverride } : {}),
    });
    console.log(
      `budget: HARD cap $${budgetUsd.toFixed(2)} shared by agent+judge | ` +
        `agent $${model.pricePerMTokens.input}/$${model.pricePerMTokens.output} per 1M in/out ` +
        `(verify prices; run openai-preflight first)`,
    );
  } else {
    model = new OllamaModel(modelId);
    judgeModel = new OllamaModel(judgeId, { maxTokens: 2048 });
  }
  const judge = makeLlmJudge(judgeModel);

  // One managed browser (UIR_* env vars respected), relaunched if it dies.
  type Browser = Awaited<ReturnType<typeof launchBrowser>>;
  let browser!: Browser;
  let cdp!: Awaited<ReturnType<typeof connectCDP>>;
  let pw!: Awaited<ReturnType<typeof chromium.connectOverCDP>>;
  let pwContext!: Awaited<ReturnType<typeof pw.newContext>>;
  const openBrowser = async (): Promise<void> => {
    browser = await launchBrowser();
    cdp = await connectCDP({ port: browser.port });
    pw = await chromium.connectOverCDP(`http://127.0.0.1:${browser.port}`);
    pwContext = pw.contexts()[0] ?? (await pw.newContext());
  };
  const closeBrowser = async (): Promise<void> => {
    await pw.close().catch(() => {});
    await cdp.close().catch(() => {});
    await browser.close().catch(() => {});
  };
  await openBrowser();
  /** Relaunches allowed per episode after the harness (browser/API link) dies. */
  const MAX_HARNESS_RETRIES = 2;

  const transcriptsDir = join(outDir, "transcripts");
  mkdirSync(transcriptsDir, { recursive: true });

  const results: TaskResult[] = [];
  try {
    for (const task of tasks) {
      for (const arm of arms) {
        console.log(`\n▶ ${task.id} — arm ${arm}`);
        let result!: TaskResult;
        let pwPage: LivePage | undefined;
        for (let attempt = 0; ; attempt++) {
        try {
          let driver: ArmDriver;
          if (arm === "A") {
            driver = new ArmADriver(cdp.transport, textMode);
          } else if (arm === "B") {
            const page = await pwContext.newPage();
            pwPage = page as unknown as LivePage;
            driver = new ArmBDriver(pwPage);
          } else {
            throw new Error(`arm ${arm} has no task driver (C is a token-table strawman)`);
          }
          result = await runTask(task, arm, {
            model,
            driver,
            judge,
            maxSteps,
            settleMs,
            log: (l) => console.log(l),
          });
          if (pwPage) await (pwPage as unknown as { close(): Promise<void> }).close().catch(() => {});
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/harness lost/.test(msg) && attempt < MAX_HARNESS_RETRIES) {
            // The browser or API link died mid-episode. Nothing from this
            // attempt is recorded: relaunch and run the episode again from
            // scratch. (Spend on the lost attempt still counts against the cap.)
            if (pwPage) await (pwPage as unknown as { close(): Promise<void> }).close().catch(() => {});
            pwPage = undefined;
            console.error(`  ⚠ ${msg.slice(0, 160)} — relaunching the browser and retrying ${task.id} (attempt ${attempt + 2})`);
            await closeBrowser();
            await new Promise((r) => setTimeout(r, 5000));
            await openBrowser();
            continue;
          }
          if (/quota exhausted|budget exhausted|harness lost/.test(msg)) {
            // Provider quota ran out mid-sweep. Abort WITHOUT recording this
            // episode — a quota failure says nothing about either arm. Resume
            // from this task once the quota window resets, then rebuild the
            // report from transcripts.
            if (pwPage) await (pwPage as unknown as { close(): Promise<void> }).close().catch(() => {});
            const idx = offset + tasks.indexOf(task);
            console.error(`\n⛔ ${msg}`);
            console.error(`Aborted during ${task.id} (arm ${arm}) — this episode was NOT recorded.`);
            if (budget) {
              const s = budget.snapshot();
              console.error(
                `Spend: $${s.spentUsd.toFixed(4)} of $${s.capUsd.toFixed(2)} over ${s.calls} calls ` +
                  `(${s.inputTokens} in / ${s.outputTokens} out tokens).`,
              );
            }
            console.error(`Completed episodes' transcripts are on disk. When quota resets, resume with:`);
            console.error(`  ... task-bench --offset ${idx}`);
            console.error(`then assemble the final report:  pnpm --filter @ui-reflect/bench task-report`);
            process.exitCode = 2;
            return;
          }
          // An episode-level crash stays in the report as a failure — no cherry-picking.
          console.error(`  episode crashed: ${msg}`);
          result = {
            taskId: task.id,
            arm,
            success: false,
            judgeRationale: `episode crashed before grading: ${msg.slice(0, 300)}`,
            steps: 0,
            perceptionInputTokens: 0,
            otherInputTokens: 0,
            outputTokens: 0,
            wallClockMs: 0,
            usd: 0,
            transcript: [`CRASH: ${msg}`],
          };
        }
        break;
        }
        results.push(result);
        writeFileSync(
          join(transcriptsDir, `${task.id}-${arm}.json`),
          JSON.stringify(result, null, 2),
        );
        console.log(
          `  ${result.success ? "✅ success" : "❌ failure"} | steps=${result.steps} | perception tok=${result.perceptionInputTokens} | ${result.judgeRationale.slice(0, 120)}`,
        );
      }
    }
  } finally {
    await closeBrowser();
  }

  const meta = {
    model: modelId,
    judgeModel: judgeId,
    dateISO: new Date().toISOString().slice(0, 10),
    maxSteps,
    notes: [
      provider === "anthropic"
        ? `provider: Anthropic Messages API (metered; effort=${effort}; adaptive thinking; no refusal fallback, so one model per arm). Perception tokens are the o200k-proportional share of Claude's billed input`
        : provider === "openai"
          ? "provider: OpenAI (metered)"
          : "provider: Ollama cloud (subscription billing — USD column is 0; token counts are the cost signal)",
      "tasks: hand-curated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation",
      "Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here",
      textMode === "outline"
        ? "Arm A text mode: OUTLINE — long prose held back behind ` +<n>c #id`; the agent can `read <id>` (describe_element) and the read text is counted as perception tokens"
        : "Arm A text mode: bare (the get_ui_snapshot default)",
      "Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B",
    ],
  };
  const md = renderTaskMarkdown(results, meta);
  const csv = renderTaskCsv(results);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "task-success.md"), md);
  writeFileSync(join(outDir, "task-success.csv"), csv);

  console.log(`\nwrote ${join(outDir, "task-success.md")} and .csv (+ transcripts/)`);
  if (budget) {
    const s = budget.snapshot();
    console.log(
      `spend: $${s.spentUsd.toFixed(4)} of $${s.capUsd.toFixed(2)} cap over ${s.calls} calls ` +
        `(${s.inputTokens} in / ${s.outputTokens} out tokens)`,
    );
  }
  const summaries = summarizeTasks(results);
  if (summaries.some((s) => s.arm === "A") && summaries.some((s) => s.arm === "B")) {
    console.log(`\nGATE: ${taskGate(summaries, results).detail}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
