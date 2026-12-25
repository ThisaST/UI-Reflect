/**
 * sweep-estimate — tokens, cost and hours of the large sweep, before it is paid
 * for. No model is called.
 *
 * Tokens per step come from the saved transcripts of an earlier sweep, by site
 * and arm. A site that sweep never visited is opened now in both formats and its
 * start page is measured. A sweep from before Arm B had element references read
 * Playwright's shorter plain snapshot; the start pages say how much longer the
 * form with references is. Steps per task are what each family needs plus one for
 * a mistake. So this is an estimate, not a bound: the bound is --budget-usd.
 *
 *   node --experimental-strip-types bin/sweep-estimate.ts \
 *     [--tasks ../tasks/sweep-tasks.json] [--from ../report/claude-opus-5-5-r2] [--out ../report/sweep-estimate.md]
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "@ui-reflect/mcp-server";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { measureTokens } from "@ui-reflect/schema";
import { chromium } from "playwright-core";
import { ArmADriver, ArmBDriver, costUsd, pairedHalfWidthAt, type LivePage, type Task, type TaskResult } from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const flag = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return resolve(here, i >= 0 ? process.argv[i + 1]! : fallback);
};
const tasksPath = flag("--tasks", "../tasks/sweep-tasks.json");
const from = flag("--from", "../report/claude-opus-5-5-r2");
const outPath = flag("--out", "../report/sweep-estimate.md");

/** USD per 1M tokens in/out, read from the providers' price pages on 2026-12-24. */
const PRICES: [string, number, number, string?][] = [
  ["claude-opus-5-6", 4, 20],
  ["claude-sonnet-5-6", 2, 10],
  ["claude-haiku-5-5", 0.1, 0.5, "0.50/2.50 for a prompt over 100K tokens; our cap counts every call at that rate"],
  ["gpt-6.1-terra", 1, 5],
  ["gpt-6-luna", 0.1, 0.5],
  ["gemini-3.8-flash", 0.75, 3.75, "doubles on 2027-01-01"],
];
/** One judge call per episode: at most 24,000 characters of page, the log, and a short reply. */
const JUDGE = { input: 6000, output: 300 };

/** Steps a family needs, `done` included. */
const STEPS: Record<string, number> = {
  "books-count": 2, "books-page2": 3, "books-price": 3, "books-stock": 3, "books-upc": 3,
  "countries-capital": 2, "countries-population": 2, "gutenberg-author": 2, "gutenberg-release": 1,
  "hockey-search": 3, "mdn-status": 2, "quotes-born": 2, "quotes-next": 2, "quotes-place": 2, "quotes-tag": 2,
  "rfc-date": 1, "shop-price": 3, todo: 8, widgets: 3, "wikt-pos": 3,
};
const steps = (t: Task): number => (STEPS[t.family ?? ""] ?? 3) + 1; // wiki-*: type, submit or click, done

type Arm = "A" | "B";
const ARMS: Arm[] = ["A", "B"];
const host = (url: string): string => new URL(url).hostname;
const tasks = JSON.parse(readFileSync(tasksPath, "utf8")) as Task[];

/* What the earlier sweep used per step, by site and arm. */
interface Use { steps: number; perception: number; other: number; output: number; ms: number; local: number }
const zero = (): Use => ({ steps: 0, perception: 0, other: 0, output: 0, ms: 0, local: 0 });
const bySite = new Map<string, Use>();
/** The earlier sweep read the plain snapshot (no episode has a count of its own for it). */
let plainSweep = true;
const total: Record<Arm, Use> = { A: zero(), B: zero() };
for (const f of readdirSync(join(from, "transcripts")).filter((n) => /-[AB]\.json$/.test(n))) {
  const r = JSON.parse(readFileSync(join(from, "transcripts", f), "utf8")) as TaskResult;
  if (r.plainPerceptionTokens !== undefined) plainSweep = false;
  const start = r.transcript.find((l) => l.startsWith("START: "))!.slice(7);
  const local = r.transcript.reduce((n, l) => n + Number(/^--- step \d+: perception \((\d+) o200k/.exec(l)?.[1] ?? 0), 0);
  const key = `${host(start)} ${r.arm}`;
  if (!bySite.has(key)) bySite.set(key, zero());
  for (const u of [bySite.get(key)!, total[r.arm as Arm]]) {
    u.steps += r.steps; u.perception += r.perceptionInputTokens; u.other += r.otherInputTokens;
    u.output += r.outputTokens; u.ms += r.wallClockMs; u.local += local;
  }
}
const sum = (k: keyof Use): number => total.A[k] + total.B[k];
/** billed tokens for each o200k token */
const ratio = sum("perception") / sum("local");

/* Sites it never visited: measure one start page each. Others: how much longer references make it. */
const measured = new Map<string, number>();
const unseen = new Map<string, string>();
const longer = new Map<string, number>();
for (const t of tasks) {
  if (!bySite.has(`${host(t.startUrl)} A`)) unseen.set(t.family!, t.startUrl);
  else if (plainSweep) longer.set(host(t.startUrl), 1);
}
if (unseen.size + longer.size > 0) {
  const browser = await launchBrowser();
  try {
    const cdp = await connectCDP({ port: browser.port });
    const pw = await chromium.connectOverCDP(`http://127.0.0.1:${browser.port}`);
    for (const [family, url] of unseen) {
      measured.set(`${family} A`, measureTokens(await new ArmADriver(cdp.transport).start(url), "o200k_base") * ratio);
      const page = await pw.contexts()[0]!.newPage();
      measured.set(`${family} B`, measureTokens(await new ArmBDriver(page as unknown as LivePage).start(url), "o200k_base") * ratio);
      await page.close();
    }
    for (const site of longer.keys()) {
      const page = await pw.contexts()[0]!.newPage();
      const driver = new ArmBDriver(page as unknown as LivePage);
      const tokens = measureTokens(await driver.start(tasks.find((t) => host(t.startUrl) === site)!.startUrl), "o200k_base");
      longer.set(site, tokens / (driver.plainTokens() ?? tokens));
      await page.close();
    }
    await pw.close();
    await cdp.close();
  } finally {
    await browser.close();
  }
}

const est: Record<Arm, { input: number; output: number; steps: number }> = { A: { input: 0, output: 0, steps: 0 }, B: { input: 0, output: 0, steps: 0 } };
const families = new Map<string, { n: number; A: number; B: number }>();
for (const t of tasks) {
  const f = families.get(t.family!) ?? { n: 0, A: 0, B: 0 };
  f.n++;
  for (const arm of ARMS) {
    const u = bySite.get(`${host(t.startUrl)} ${arm}`);
    const n = steps(t);
    const perception = u ? (u.perception / u.steps) * (arm === "B" ? (longer.get(host(t.startUrl)) ?? 1) : 1) : measured.get(`${t.family} ${arm}`)!;
    est[arm].input += n * (perception + total[arm].other / total[arm].steps);
    est[arm].output += n * (total[arm].output / total[arm].steps);
    est[arm].steps += n;
    f[arm] += n * perception;
  }
  families.set(t.family!, f);
}

const episodes = tasks.length * 2;
const hours = ((est.A.steps + est.B.steps) * (sum("ms") / sum("steps"))) / 3.6e6;
const M = (n: number): string => (n / 1e6).toFixed(1);
const agent = (p: [string, number, number, string?]): number => costUsd(est.A.input + est.B.input, est.A.output + est.B.output, { input: p[1], output: p[2] });
const judge = (p: [string, number, number, string?]): number => costUsd(episodes * JUDGE.input, episodes * JUDGE.output, { input: p[1], output: p[2] });
const opus = PRICES[0]!;

/** Chance that the 95% interval clears −3 points if the arms are equally good (normal approximation). */
const clears = (n: number, disagree: number): number => {
  const se = Math.sqrt(disagree / n);
  const z = (0.03 - 1.96 * se) / se;
  return 0.5 * (1 + Math.sign(z) * Math.sqrt(1 - Math.exp((-2 * z * z) / Math.PI)));
};

const md = [
  "# Cost of the large sweep (estimate)",
  "",
  `Made by \`bin/sweep-estimate.ts\` on ${new Date().toISOString().slice(0, 10)}. No model was called.`,
  "",
  `- **${tasks.length} tasks** in ${families.size} families (\`tasks/${basename(tasksPath)}\`), two arms: **${episodes} episodes**, about ${est.A.steps + est.B.steps} steps`,
  `- agent input: **${M(est.A.input + est.B.input)}M tokens** (Arm A ${M(est.A.input)}M, Arm B ${M(est.B.input)}M); output ${M(est.A.output + est.B.output)}M`,
  `- judge: ${M(episodes * JUDGE.input)}M in, ${M(episodes * JUDGE.output)}M out (assumed ${JUDGE.input} and ${JUDGE.output} for each episode)`,
  `- time: **about ${hours.toFixed(1)} hours**, one episode after another, at the pace of ${basename(from)}`,
  "",
  "| Agent model | $ per 1M in / out | Agent | Judge: same model | Judge: claude-opus-5-6 | Total with the Opus judge |",
  "|---|---:|---:|---:|---:|---:|",
  ...PRICES.map((p) => `| ${p[0]}${p[3] ? ` (${p[3]})` : ""} | ${p[1]} / ${p[2]} | $${agent(p).toFixed(0)} | $${judge(p).toFixed(0)} | $${judge(opus).toFixed(0)} | **$${(agent(p) + judge(opus)).toFixed(0)}** |`),
  "",
  "Token counts are Claude's. Other models count text differently and may think more or less, so allow 50% either way,",
  "run 20 tasks first (`--limit 20`), and set `--budget-usd`: that is the real limit.",
  "",
  "## Is it large enough?",
  "",
  "The gate needs the 95% interval to stay above −3 points. In the two 50-task Claude sweeps the arms disagreed on",
  "5 and 3 tasks, 10% and 6%. If the two arms are in truth equally good, the chance that a sweep shows it:",
  "",
  "| Tasks | arms disagree on 6% | on 10% |",
  "|---:|---:|---:|",
  ...[tasks.length, 600, 800].map((n) => `| ${n} | ±${(pairedHalfWidthAt(n, 0.06) * 100).toFixed(1)} pts, ${(clears(n, 0.06) * 100).toFixed(0)}% | ±${(pairedHalfWidthAt(n, 0.1) * 100).toFixed(1)} pts, ${(clears(n, 0.1) * 100).toFixed(0)}% |`),
  "",
  "The interval that allows for task families can be wider than this.",
  "",
  "## Where the tokens go",
  "",
  "The countries page folds its 250 entries for Arm A, and the agent has to unfold them; the figure here is before that,",
  "so Arm A will use more on those tasks than shown.",
  "",
  ...(longer.size > 0
    ? [
        "The earlier sweep read Playwright's plain snapshot. Arm B now reads the form with element references, so its figures are",
        `multiplied by what that adds on each site's start page: ${[...longer].map(([s, x]) => `${s} ${x.toFixed(2)}`).join(", ")}.`,
        "",
      ]
    : []),
  "| Family | Tasks | Arm A perception, tokens per task | Arm B | From |",
  "|---|---:|---:|---:|---|",
  ...[...families].sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, x]) => `| ${f} | ${x.n} | ${Math.round(x.A / x.n)} | ${Math.round(x.B / x.n)} | ${measured.has(`${f} A`) ? "start page, measured now" : "earlier sweep"} |`),
  "",
].join("\n");
writeFileSync(outPath, md);
console.log(md);
