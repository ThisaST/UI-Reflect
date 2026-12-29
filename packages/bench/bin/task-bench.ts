/**
 * task-bench — the LIVE task-success benchmark (Phase 4b, the second half of
 * the go/no-go gate). Runs Arm A (UI-Reflect IR) and Arm B (Playwright ARIA
 * snapshot) agents over the same self-launched managed browser, grades each
 * episode with an LLM judge, and writes the report + full transcripts.
 *
 * Costs REAL API usage. Needs the provider's key in the environment:
 * ANTHROPIC_API_KEY (--provider anthropic, Claude via the official SDK),
 * none (--provider claude-cli: the machine's Claude login, counts against the plan),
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
 * The large sweep (see docs/benchmark-harness.md, "The large sweep"): add
 * `--tasks ../tasks/sweep-tasks.json --resume`. With --resume, episodes whose
 * transcripts are in --out are kept and only the missing ones run, so the same
 * command continues a sweep that stopped. The agent and the judge may come from
 * different providers: --judge-provider, --judge-base-url, --judge-key-env,
 * --judge-price-in, --judge-price-out. `--provider compat --base-url <url>
 * --key-env <NAME>` is any other OpenAI-compatible endpoint.
 *
 * Imports the BUILT dist (runs under `node --experimental-strip-types`, which
 * does not rewrite relative .ts imports — same convention as token-table.ts).
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { launchBrowser } from "@ui-reflect/mcp-server";
import { chromium } from "playwright-core";
import {
  ArmADriver,
  ArmBDriver,
  BudgetGuard,
  makeLlmJudge,
  makeModel,
  PROVIDERS,
  renderTaskCsv,
  renderTaskMarkdown,
  runTask,
  summarizeTasks,
  SWEEP_STOP_RE,
  taskGate,
  type ArmDriver,
  type ArmId,
  type ClaudeEffort,
  type LivePage,
  type ProviderName,
  type Task,
  type TaskResult,
} from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function printSpend(budget: BudgetGuard): void {
  const s = budget.snapshot();
  console.log(
    `spend in this run: $${s.spentUsd.toFixed(4)} of $${s.capUsd.toFixed(2)} over ${s.calls} metered calls ` +
      `(${s.inputTokens} in / ${s.outputTokens} out tokens)`,
  );
}

async function main(): Promise<void> {
  const providerFlag = (name: string, fallback: string): ProviderName => {
    const p = (flag(name) ?? fallback).toLowerCase() as ProviderName;
    if (!PROVIDERS.includes(p)) throw new Error(`unknown ${name} "${p}" (expected: ${PROVIDERS.join(" | ")})`);
    return p;
  };
  const provider = providerFlag("--provider", "ollama");
  const judgeProvider = providerFlag("--judge-provider", provider);
  const KEY_ENV: Record<ProviderName, string | undefined> = {
    openai: "OPENAI_API_KEY",
    anthropic: "ANTHROPIC_API_KEY",
    ollama: "OLLAMA_API_KEY",
    "claude-cli": undefined, // the machine's Claude login
    compat: undefined, // named by --key-env
  };
  for (const keyEnv of [
    KEY_ENV[provider] ?? flag("--key-env"),
    KEY_ENV[judgeProvider] ?? flag("--judge-key-env") ?? (judgeProvider === provider ? flag("--key-env") : undefined),
  ]) {
    if (!keyEnv || process.env[keyEnv]) continue;
    console.error(`${keyEnv} is not set — refusing to start a paid run.`);
    console.error(`Set it in your shell (never in a file): export ${keyEnv}=...`);
    process.exit(1);
  }

  const defaults: Partial<Record<ProviderName, [string, string]>> = {
    openai: ["gpt-4o-mini", "gpt-4o-mini"],
    anthropic: ["claude-opus-5-5", "claude-opus-5-5"],
    "claude-cli": ["claude-sonnet-5-6", "claude-sonnet-5-6"],
    ollama: ["minimax-m3", "gpt-oss:120b"],
  };
  const modelId = flag("--model") ?? defaults[provider]?.[0];
  const judgeId = flag("--judge") ?? defaults[judgeProvider]?.[1];
  if (!modelId || !judgeId) throw new Error("--provider compat needs --model and --judge");
  const effort = (flag("--effort") ?? "medium") as ClaudeEffort;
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

  // One HARD spend ceiling shared by agent and judge, so that it bounds the whole
  // run. A breach stops the sweep on the same clean path as an empty quota.
  const price = (prefix: string): { input: number; output: number } | undefined => {
    const [i, o] = [flag(`--${prefix}price-in`), flag(`--${prefix}price-out`)];
    return i !== undefined && o !== undefined ? { input: Number(i), output: Number(o) } : undefined;
  };
  const budget = new BudgetGuard(Number(flag("--budget-usd") ?? 3));
  const agentPrice = price("");
  const model = makeModel(provider, modelId, {
    budget,
    effort,
    ...(agentPrice ? { price: agentPrice } : {}),
    ...(flag("--max-tokens") ? { maxTokens: Number(flag("--max-tokens")) } : {}),
    ...(flag("--base-url") ? { baseUrl: flag("--base-url")! } : {}),
    ...(flag("--key-env") ? { keyEnv: flag("--key-env")! } : {}),
  });
  const same = judgeProvider === provider;
  const judgePrice = price("judge-") ?? (same && judgeId === modelId ? agentPrice : undefined);
  const judgeUrl = flag("--judge-base-url") ?? (same ? flag("--base-url") : undefined);
  const judgeKey = flag("--judge-key-env") ?? (same ? flag("--key-env") : undefined);
  const judgeModel = makeModel(judgeProvider, judgeId, {
    budget,
    effort,
    ...(judgeProvider === "anthropic" || judgeProvider === "claude-cli" ? {} : { maxTokens: 4096 }),
    ...(judgePrice ? { price: judgePrice } : {}),
    ...(judgeUrl ? { baseUrl: judgeUrl } : {}),
    ...(judgeKey ? { keyEnv: judgeKey } : {}),
  });
  const usd = (m: typeof model): string => `$${m.pricePerMTokens.input}/$${m.pricePerMTokens.output}`;
  console.log(
    `budget: HARD cap $${budget.capUsd.toFixed(2)} shared by agent and judge | ` +
      `per 1M in/out: agent ${usd(model)}, judge ${usd(judgeModel)} (check these against today's price list)`,
  );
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

  // What this folder was measured with. Resuming with anything else would mix
  // two experiments in one table.
  const resume = process.argv.includes("--resume");
  const setup = { provider, model: modelId, judgeProvider, judge: judgeId, effort, maxSteps, settleMs, textMode, aria: "ai", tasks: basename(tasksPath) };
  const setupPath = join(outDir, "run.json");
  if (resume && existsSync(setupPath)) {
    const before = readFileSync(setupPath, "utf8").trim();
    if (before !== JSON.stringify(setup)) {
      await closeBrowser();
      throw new Error(`${setupPath} was made with other settings:\n  ${before}\nUse another --out.`);
    }
  }
  // Shards share this file. Renaming puts it there in one go, so that one that
  // starts at the same moment never reads it half-written.
  const setupTmp = `${setupPath}.${process.pid}`;
  writeFileSync(setupTmp, JSON.stringify(setup) + "\n");
  renameSync(setupTmp, setupPath);

  const results: TaskResult[] = [];
  const t0 = Date.now();
  let ran = 0;
  try {
    for (const task of tasks) {
      for (const arm of arms) {
        const saved = join(transcriptsDir, `${task.id}-${arm}.json`);
        if (resume && existsSync(saved)) {
          results.push(JSON.parse(readFileSync(saved, "utf8")) as TaskResult);
          continue;
        }
        const left = tasks.length * arms.length - results.length;
        const eta = ran > 0 ? ` | about ${Math.round((((Date.now() - t0) / ran) * left) / 60_000)} min left` : "";
        console.log(`\n▶ ${task.id} — arm ${arm} (${left} to go${eta})`);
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
          if (SWEEP_STOP_RE.test(msg) || /harness lost/.test(msg)) {
            // Provider quota ran out mid-sweep. Abort WITHOUT recording this
            // episode — a quota failure says nothing about either arm. Resume
            // from this task once the quota window resets, then rebuild the
            // report from transcripts.
            if (pwPage) await (pwPage as unknown as { close(): Promise<void> }).close().catch(() => {});
            console.error(`\n⛔ ${msg}`);
            console.error(`Stopped during ${task.id} (arm ${arm}); this episode was NOT recorded.`);
            printSpend(budget);
            console.error(`Finished episodes are on disk. Run the same command with --resume to go on.`);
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
        ran++;
        writeFileSync(saved, JSON.stringify(result, null, 2));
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
        : provider === "claude-cli"
          ? `provider: ${provider}, one \`claude -p\` call per step on a Claude plan (effort=${effort}, no tools, own system prompt; Claude Code adds about 500 tokens to each prompt in both arms). USD is the list price, not a bill`
        : provider === "ollama"
          ? "provider: Ollama cloud (subscription billing — USD column is 0; token counts are the cost signal)"
          : `provider: ${provider}${flag("--base-url") ? ` (${flag("--base-url")})` : ""}`,
      ...(judgeProvider !== provider ? [`judge provider: ${judgeProvider}`] : []),
      `tasks: ${basename(tasksPath)}, a hand-made or generated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation`,
      "Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here",
      textMode === "outline"
        ? "Arm A text mode: OUTLINE — long prose held back behind ` +<n>c #id`; the agent can `read <id>` (describe_element) and the read text is counted as perception tokens"
        : "Arm A text mode: bare (the get_ui_snapshot default)",
      'Arm B: Playwright `ariaSnapshot({ mode: "ai" })`, act by element reference',
      "Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B",
    ],
  };
  const md = renderTaskMarkdown(results, meta);
  const csv = renderTaskCsv(results);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "task-success.md"), md);
  writeFileSync(join(outDir, "task-success.csv"), csv);

  console.log(`\nwrote ${join(outDir, "task-success.md")} and .csv (+ transcripts/)`);
  printSpend(budget);
  const summaries = summarizeTasks(results);
  if (summaries.some((s) => s.arm === "A") && summaries.some((s) => s.arm === "B")) {
    console.log(`\nGATE: ${taskGate(summaries, results).detail}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
