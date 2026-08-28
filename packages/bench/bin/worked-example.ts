/**
 * worked-example — an end-to-end agent session, costed step by step.
 *
 * Every other benchmark here measures ONE snapshot. An agent does not take one
 * snapshot: it perceives, acts, and re-perceives, several times per task. This
 * bin replays two realistic flows and records what each perception strategy
 * would have cost across the whole session:
 *
 *   B          Playwright ARIA snapshot after every action (the incumbent loop)
 *   A-full     our `bare` IR after every action
 *   A-outline  our `outline` IR after every action
 *   A-diff     our `bare` IR once, then `get_ui_diff` (falls back to a full
 *              snapshot whenever navigation resets the diff baseline)
 *
 * The two flows are chosen to separate effects that a single average hides:
 *
 *   navigate   cross-page clicks — every step is a new document, so the diff
 *              baseline resets and `A-diff` cannot beat `A-full`.
 *   form-fill  same-page mutation — the document persists, so a diff is a
 *              handful of changed nodes instead of a whole re-read.
 *
 * NO API spend: this costs perception payloads, it does not call a model.
 *
 * Prereq — a browser with remote debugging:
 *   chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/uir
 *
 * Usage:
 *   pnpm --filter @ui-reflect/bench worked-example [--port 9222]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { ReflectSession } from "@ui-reflect/mcp-server";
import { measureTokens } from "@ui-reflect/schema";
import { chromium } from "playwright-core";

const TOK = (s: string): number => measureTokens(s, "o200k_base");

/** One agent action, expressed once and interpreted by both arms. */
interface Step {
  label: string;
  action: "click" | "type";
  /** ARIA role (Arm B) — mapped to our short code for Arm A */
  role: "link" | "textbox" | "button";
  name: string;
  text?: string;
}

interface Flow {
  id: string;
  what: string;
  startUrl: string;
  /** true when steps navigate between documents (diff baseline resets) */
  navigates: boolean;
  steps: Step[];
}

const ROLE_CODE: Record<Step["role"], string> = { link: "lnk", textbox: "inp", button: "btn" };

const FLOWS: Flow[] = [
  {
    id: "navigate",
    what: "Storefront browse: home → Travel category → first product (cross-page)",
    startUrl: "http://books.toscrape.com/",
    navigates: true,
    steps: [
      { label: "open the Travel category", action: "click", role: "link", name: "Travel" },
      { label: "open the first book", action: "click", role: "link", name: "It's Only the Himalayas" },
      { label: "follow the breadcrumb back to Travel", action: "click", role: "link", name: "Travel" },
    ],
  },
  {
    id: "form-fill",
    what: "Form completion: fill four fields on one page (same-page mutation)",
    startUrl: "https://www.selenium.dev/selenium/web/web-form.html",
    navigates: false,
    steps: [
      { label: "type the name", action: "type", role: "textbox", name: "Text input", text: "Ada Lovelace" },
      { label: "type the password", action: "type", role: "textbox", name: "Password", text: "hunter2" },
      { label: "type the textarea", action: "type", role: "textbox", name: "Textarea", text: "benchmark run" },
      { label: "click submit", action: "click", role: "button", name: "Submit" },
    ],
  },
];

/** Find the ` #id` handle on the IR line that names this target. */
function findId(ir: string, step: Step): string | undefined {
  const code = ROLE_CODE[step.role];
  const lines = ir.split("\n");
  const withId = (l: string): string | undefined => /#(\S+)\s*$/.exec(l.trim())?.[1];
  // Prefer an exact role+name line, then fall back to any line naming the target.
  for (const l of lines) if (l.includes(`${code} "${step.name}`) ) { const id = withId(l); if (id) return id; }
  for (const l of lines) if (l.includes(step.name)) { const id = withId(l); if (id) return id; }
  return undefined;
}

interface StepCost {
  label: string;
  aria: number;
  full: number;
  outline: number;
  /** what A-diff actually paid this step (a diff, or a forced full re-read) */
  diff: number;
  diffWasReset: boolean;
  note?: string;
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Strategy = "aria" | "full" | "outline" | "diff";

/**
 * Run the flow ONCE per strategy, on its own session.
 *
 * This matters: every capture bumps the snapshot version and only the last few
 * are retained, so perceiving the same step several different ways in one
 * session evicts the diff baseline and makes every diff look like a reset.
 * Measuring a strategy honestly means letting it perceive exactly the way it
 * would in production — once per step, and nothing else.
 */
async function runStrategy(flow: Flow, strategy: Strategy, port: number): Promise<StepCost[]> {
  const cdp = await connectCDP({ port });
  const pw = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const ctx = pw.contexts()[0] ?? (await pw.newContext());
  const page = await ctx.newPage();
  const session = new ReflectSession(cdp.transport);
  const out: StepCost[] = [];

  const zero = (): Omit<StepCost, "label"> => ({ aria: 0, full: 0, outline: 0, diff: 0, diffWasReset: false });

  try {
    let version = 0;
    // ---- initial perception: every strategy pays one full read ----
    const init = { ...zero() };
    if (strategy === "aria") {
      await page.goto(flow.startUrl, { waitUntil: "load" });
      init.aria = TOK(await page.locator("body").ariaSnapshot());
    } else {
      const mode = strategy === "outline" ? "outline" : "bare";
      const snap = await session.snapshot({ url: flow.startUrl, text: mode });
      version = snap.v;
      const t = TOK(snap.ir);
      if (strategy === "full") init.full = t;
      else if (strategy === "outline") init.outline = t;
      else { init.diff = t; init.diffWasReset = true; }
    }
    out.push({ label: "initial page load", ...init });

    for (const step of flow.steps) {
      let note: string | undefined;

      // ---- act ----
      if (strategy === "aria") {
        try {
          const loc = page.getByRole(step.role, { name: step.name }).first();
          if (step.action === "type") await loc.fill(step.text ?? "", { timeout: 5000 });
          else await loc.click({ timeout: 5000 });
        } catch { note = `could not address "${step.name}"`; }
      } else {
        // Look at the STORED snapshot to find the handle — no new capture, so
        // the diff baseline survives.
        const ir = session.render({ text: "bare" }) ?? "";
        const id = findId(ir, step);
        if (id) {
          try { await session.act(id, step.action, step.text); }
          catch (e) { note = `act failed: ${(e as Error).message.slice(0, 60)}`; }
        } else {
          note = `could not address "${step.name}"`;
        }
      }
      await new Promise((r) => setTimeout(r, 700));

      // ---- perceive, exactly once, the way this strategy would ----
      const c = { ...zero() };
      if (strategy === "aria") {
        c.aria = TOK(await page.locator("body").ariaSnapshot());
      } else if (strategy === "full") {
        c.full = TOK((await session.snapshot({ text: "bare" })).ir);
      } else if (strategy === "outline") {
        c.outline = TOK((await session.snapshot({ text: "outline" })).ir);
      } else {
        const d = await session.diff(version);
        version = d.v;
        // A reset diff is a full re-read and is charged as one.
        c.diff = d.reset ? TOK(session.render({ text: "bare" }) ?? "") : TOK(d.diff);
        c.diffWasReset = Boolean(d.reset);
      }
      out.push({ label: step.label, ...c, ...(note ? { note } : {}) });
    }
  } finally {
    await page.close().catch(() => {});
    await pw.close().catch(() => {});
    await cdp.close().catch(() => {});
  }
  return out;
}

/** Merge the four independent passes into one per-step cost table. */
async function runFlow(flow: Flow, port: number): Promise<StepCost[]> {
  const passes: Record<Strategy, StepCost[]> = {
    aria: await runStrategy(flow, "aria", port),
    full: await runStrategy(flow, "full", port),
    outline: await runStrategy(flow, "outline", port),
    diff: await runStrategy(flow, "diff", port),
  };
  const n = Math.max(...Object.values(passes).map((p) => p.length));
  const merged: StepCost[] = [];
  for (let i = 0; i < n; i++) {
    const notes = (["aria", "full", "outline", "diff"] as Strategy[])
      .map((k) => (passes[k][i]?.note ? `${k}: ${passes[k][i]!.note}` : ""))
      .filter(Boolean);
    merged.push({
      label: passes.full[i]?.label ?? passes.aria[i]?.label ?? `step ${i}`,
      aria: passes.aria[i]?.aria ?? 0,
      full: passes.full[i]?.full ?? 0,
      outline: passes.outline[i]?.outline ?? 0,
      diff: passes.diff[i]?.diff ?? 0,
      diffWasReset: passes.diff[i]?.diffWasReset ?? false,
      ...(notes.length ? { note: notes.join("; ") } : {}),
    });
  }
  return merged;
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}

async function main(): Promise<void> {
  const port = Number(flag("--port") ?? 9222);
  const lines: string[] = [
    "# Worked example — a full agent session, costed step by step",
    "",
    `- date: ${new Date().toISOString().slice(0, 10)}`,
    "- tokenizer: `o200k_base`; no model calls (perception payloads only)",
    "- `A-diff` charges a RESET diff as a full snapshot, because that is what it costs",
    "",
  ];

  for (const flow of FLOWS) {
    console.log(`\n=== ${flow.id}: ${flow.what} ===`);
    const costs = await runFlow(flow, port);
    const tot = {
      aria: sum(costs.map((c) => c.aria)),
      full: sum(costs.map((c) => c.full)),
      outline: sum(costs.map((c) => c.outline)),
      diff: sum(costs.map((c) => c.diff)),
    };
    const red = (x: number): string => `${(((tot.aria - x) / tot.aria) * 100).toFixed(1)}%`;

    console.log("step".padEnd(42), "B aria".padStart(8), "A full".padStart(8), "A outline".padStart(10), "A diff".padStart(8));
    for (const c of costs) {
      console.log(
        c.label.slice(0, 42).padEnd(42),
        String(c.aria).padStart(8), String(c.full).padStart(8),
        String(c.outline).padStart(10), (String(c.diff) + (c.diffWasReset ? "*" : "")).padStart(8),
      );
    }
    console.log("TOTAL".padEnd(42), String(tot.aria).padStart(8), String(tot.full).padStart(8), String(tot.outline).padStart(10), String(tot.diff).padStart(8));
    console.log(`vs Playwright ARIA: full ${red(tot.full)} | outline ${red(tot.outline)} | diff ${red(tot.diff)}`);

    lines.push(
      `## ${flow.id} — ${flow.what}`,
      "",
      `Start: \`${flow.startUrl}\` · ${flow.navigates ? "**cross-page**: the diff baseline resets on every navigation" : "**same-page**: the document persists, so diffs stay small"}`,
      "",
      "| Step | Playwright ARIA | A `bare` | A `outline` | A `diff` | note |",
      "|---|---:|---:|---:|---:|---|",
    );
    for (const c of costs) {
      lines.push(
        `| ${c.label} | ${c.aria} | ${c.full} | ${c.outline} | ${c.diff}${c.diffWasReset ? " *(reset → full read)*" : ""} | ${c.note ?? ""} |`,
      );
    }
    lines.push(
      `| **session total** | **${tot.aria}** | **${tot.full}** | **${tot.outline}** | **${tot.diff}** | |`,
      "",
      `Reduction vs Playwright ARIA over the whole session: \`bare\` **${red(tot.full)}**, ` +
        `\`outline\` **${red(tot.outline)}**, \`diff\` **${red(tot.diff)}**.`,
      "",
    );
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const dir = resolve(here, "..", "report");
  mkdirSync(dir, { recursive: true });
  const out = resolve(dir, "worked-example.md");
  writeFileSync(out, lines.join("\n"));
  console.log(`\nWrote ${out}`);
}

main().catch((err) => {
  console.error("worked-example failed:", err?.message ?? err);
  process.exit(1);
});
