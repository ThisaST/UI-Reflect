/**
 * session-bench — a rigorous multi-turn perception benchmark.
 *
 * WHAT THIS MEASURES
 *   The cumulative PERCEPTION cost of driving a real page through a realistic
 *   multi-step flow, under four strategies. No model is called: this is the
 *   payload an agent's context would absorb, not an end-to-end task result.
 *
 *     B          Playwright ARIA snapshot after every action (the incumbent)
 *     A-bare     our IR, `bare` prose mode, after every action
 *     A-outline  our IR, `outline` prose mode, after every action
 *     A-diff     our IR once, then `get_ui_diff` (a RESET diff is charged as
 *                the full re-read it actually is)
 *
 * WHY MULTI-TURN
 *   A single snapshot is not the unit of cost an agent pays. Whether the IR
 *   wins depends on the shape of the flow — cross-page navigation resets the
 *   diff baseline, while same-page mutation is where diffing pays. Averaging
 *   those together produces a number that describes no real workload, so the
 *   flows are reported separately and labelled by archetype.
 *
 * METHOD
 *   - Each strategy runs the flow as an INDEPENDENT pass on its own session.
 *     Perceiving one step several ways inside a single session consumes
 *     snapshot versions and perturbs the diff baseline.
 *   - Each (flow, strategy) pair is repeated `--reps` times; we report the
 *     median with min/max, because live pages drift (ads, counters, A/B tests).
 *   - Both arms drive their own tab and address elements the way that arm
 *     naturally would: ours by ` #id` handle, Playwright's by role+name.
 *   - Tokens are counted with the real tokenizer (o200k_base), never estimated.
 *   - A step whose target cannot be addressed is recorded, not silently
 *     dropped, and the flow continues.
 *
 * Prereq — a browser with remote debugging:
 *   chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/uir
 *
 * Usage:
 *   pnpm --filter @ui-reflect/bench session-bench [--port 9222] [--reps 3] [--flow <id>]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { ReflectSession } from "@ui-reflect/mcp-server";
import { measureTokens } from "@ui-reflect/schema";
import { chromium } from "playwright-core";
import { median } from "../dist/index.js";

const TOK = (s: string): number => measureTokens(s, "o200k_base");

type Role = "link" | "textbox" | "searchbox" | "button" | "checkbox";
const ROLE_CODE: Record<Role, string> = {
  link: "lnk", textbox: "inp", searchbox: "inp", button: "btn", checkbox: "chk",
};

interface Step {
  label: string;
  action: "click" | "type";
  role: Role;
  name: string;
  text?: string;
}

type Archetype = "cross-page navigation" | "same-page mutation" | "text-heavy read";

interface Flow {
  id: string;
  archetype: Archetype;
  what: string;
  startUrl: string;
  steps: Step[];
}

const FLOWS: Flow[] = [
  {
    id: "storefront-browse",
    archetype: "cross-page navigation",
    what: "Bookstore: category → product → back via breadcrumb",
    startUrl: "http://books.toscrape.com/",
    steps: [
      { label: "open Travel category", action: "click", role: "link", name: "Travel" },
      { label: "open a product", action: "click", role: "link", name: "It's Only the Himalayas" },
      { label: "breadcrumb back to Travel", action: "click", role: "link", name: "Travel" },
    ],
  },
  {
    id: "quotes-paginate",
    archetype: "cross-page navigation",
    what: "Quote listing: page forward three times",
    startUrl: "https://quotes.toscrape.com/",
    steps: [
      { label: "next page (1→2)", action: "click", role: "link", name: "Next" },
      { label: "next page (2→3)", action: "click", role: "link", name: "Next" },
      { label: "next page (3→4)", action: "click", role: "link", name: "Next" },
    ],
  },
  {
    id: "form-fill",
    archetype: "same-page mutation",
    what: "Web form: three fields then submit",
    startUrl: "https://www.selenium.dev/selenium/web/web-form.html",
    steps: [
      { label: "type name", action: "type", role: "textbox", name: "Text input", text: "Ada Lovelace" },
      { label: "type password", action: "type", role: "textbox", name: "Password", text: "hunter2" },
      { label: "type textarea", action: "type", role: "textbox", name: "Textarea", text: "benchmark run" },
      { label: "submit", action: "click", role: "button", name: "Submit" },
    ],
  },
  {
    id: "incremental-dom",
    archetype: "same-page mutation",
    what: "Add Element clicked four times — purely additive DOM change",
    startUrl: "https://the-internet.herokuapp.com/add_remove_elements/",
    steps: [
      { label: "add element 1", action: "click", role: "button", name: "Add Element" },
      { label: "add element 2", action: "click", role: "button", name: "Add Element" },
      { label: "add element 3", action: "click", role: "button", name: "Add Element" },
      { label: "add element 4", action: "click", role: "button", name: "Add Element" },
    ],
  },
  {
    id: "checkbox-toggle",
    archetype: "same-page mutation",
    what: "Toggle both checkboxes — the smallest possible state change",
    startUrl: "https://the-internet.herokuapp.com/checkboxes",
    steps: [
      { label: "toggle first checkbox", action: "click", role: "checkbox", name: "" },
      { label: "toggle it back", action: "click", role: "checkbox", name: "" },
    ],
  },
  {
    id: "wiki-read",
    archetype: "text-heavy read",
    what: "Wikipedia article: follow two in-article links",
    startUrl: "https://en.wikipedia.org/wiki/Alan_Turing",
    steps: [
      { label: "follow link to Turing machine", action: "click", role: "link", name: "Turing machine" },
      { label: "follow link to Algorithm", action: "click", role: "link", name: "Algorithm" },
    ],
  },
];

type Strategy = "aria" | "bare" | "outline" | "diff";
const STRATEGIES: Strategy[] = ["aria", "bare", "outline", "diff"];

interface StepCost { label: string; tokens: number; wasReset: boolean; note?: string }

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Find the ` #id` handle on the IR line naming this target. */
function findId(ir: string, step: Step): string | undefined {
  const code = ROLE_CODE[step.role];
  const idOf = (l: string): string | undefined => /#(\S+)\s*$/.exec(l.trim())?.[1];
  if (step.name) {
    for (const l of ir.split("\n")) if (l.includes(`${code} "${step.name}`)) { const id = idOf(l); if (id) return id; }
    for (const l of ir.split("\n")) if (l.includes(step.name)) { const id = idOf(l); if (id) return id; }
    // A NAMED target that is not present must fail loudly. Falling through to
    // "first node of this role" would click an arbitrary element, produce no
    // page change, and let the resulting empty diffs masquerade as a win.
    return undefined;
  }
  // Unnamed target (e.g. a bare checkbox): first node of that role code.
  for (const l of ir.split("\n")) if (l.trim().startsWith(code + " ") || l.trim().startsWith(code + " #")) {
    const id = idOf(l); if (id) return id;
  }
  return undefined;
}

async function runPass(flow: Flow, strategy: Strategy, port: number, settleMs: number): Promise<StepCost[]> {
  const cdp = await connectCDP({ port });
  const pw = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const ctx = pw.contexts()[0] ?? (await pw.newContext());
  const page = await ctx.newPage();
  const session = new ReflectSession(cdp.transport);
  const out: StepCost[] = [];

  try {
    let version = 0;
    let prevFingerprint: string | undefined;
    // Initial perception — every strategy pays one full read to begin.
    if (strategy === "aria") {
      await page.goto(flow.startUrl, { waitUntil: "load", timeout: 30_000 });
      out.push({ label: "initial load", tokens: TOK(await page.locator("body").ariaSnapshot()), wasReset: true });
    } else {
      const mode = strategy === "outline" ? "outline" : "bare";
      const snap = await session.snapshot({ url: flow.startUrl, text: mode });
      version = snap.v;
      out.push({ label: "initial load", tokens: TOK(snap.ir), wasReset: true });
    }
    prevFingerprint = strategy === "aria"
      ? await page.locator("body").ariaSnapshot()
      : (session.render({ text: "bare" }) ?? "");

    for (const step of flow.steps) {
      let note: string | undefined;

      if (strategy === "aria") {
        try {
          const loc = step.name
            ? page.getByRole(step.role, { name: step.name }).first()
            : page.getByRole(step.role).first();
          if (step.action === "type") await loc.fill(step.text ?? "", { timeout: 5000 });
          else await loc.click({ timeout: 5000 });
        } catch { note = `unaddressable: ${step.name || step.role}`; }
      } else {
        // Read the STORED snapshot for the handle — no capture, so the diff
        // baseline is not disturbed by the act step.
        const id = findId(session.render({ text: "bare" }) ?? "", step);
        if (!id) note = `unaddressable: ${step.name || step.role}`;
        else {
          try { await session.act(id, step.action, step.text); }
          catch (e) { note = `act failed: ${(e as Error).message.slice(0, 50)}`; }
        }
      }
      await new Promise((r) => setTimeout(r, settleMs));

      // Perceive exactly once, the way this strategy would in production.
      let tokens = 0;
      let wasReset = false;
      if (strategy === "aria") {
        tokens = TOK(await page.locator("body").ariaSnapshot());
      } else if (strategy === "diff") {
        const d = await session.diff(version);
        version = d.v;
        wasReset = Boolean(d.reset);
        tokens = wasReset ? TOK(session.render({ text: "bare" }) ?? "") : TOK(d.diff);
        if (wasReset && d.resetReason) note = (note ? note + "; " : "") + `reset: ${d.resetReason}`;
      } else {
        tokens = TOK((await session.snapshot({ text: strategy === "outline" ? "outline" : "bare" })).ir);
      }
      // Integrity guard: an action that changes nothing yields a tiny diff that
      // looks like a spectacular saving. Compare the page state before and
      // after and say so, rather than banking a no-op as a result.
      const fingerprint = strategy === "aria"
        ? await page.locator("body").ariaSnapshot()
        : (session.render({ text: "bare" }) ?? "");
      if (prevFingerprint !== undefined && fingerprint === prevFingerprint) {
        note = (note ? note + "; " : "") + "NO OBSERVABLE CHANGE (action had no effect)";
      }
      prevFingerprint = fingerprint;

      out.push({ label: step.label, tokens, wasReset, ...(note ? { note } : {}) });
    }
  } finally {
    await page.close().catch(() => {});
    await pw.close().catch(() => {});
    await cdp.close().catch(() => {});
  }
  return out;
}

async function main(): Promise<void> {
  const port = Number(flag("--port") ?? 9222);
  const reps = Number(flag("--reps") ?? 3);
  const only = flag("--flow");
  const settleMs = Number(flag("--settle-ms") ?? 1500);
  const flows = only ? FLOWS.filter((f) => f.id === only) : FLOWS;

  const started = new Date().toISOString();
  let chromeVersion = "unknown";
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`);
    chromeVersion = ((await r.json()) as { Browser?: string }).Browser ?? "unknown";
  } catch { /* environment capture is best-effort */ }

  const lines: string[] = [
    "# Multi-turn session benchmark",
    "",
    "## What this measures",
    "",
    "Cumulative **perception cost** of driving a live page through a realistic",
    "multi-step flow. No model is called — this is the payload an agent's context",
    "would absorb, not an end-to-end task-success result. Task success is measured",
    "separately by `task-bench` and is **not** established by these numbers.",
    "",
    "| Strategy | Perception after each action |",
    "|---|---|",
    "| `ARIA` | Playwright `locator('body').ariaSnapshot()` — the incumbent |",
    "| `bare` | our IR, prose inline without the `txt \"…\"` wrapper (default) |",
    "| `outline` | our IR, prose deferred behind ` +<n>c #id` markers |",
    "| `diff` | our IR once, then `get_ui_diff`; a RESET diff is charged as the full re-read it is |",
    "",
    "## Method",
    "",
    "- Each strategy runs each flow as an **independent pass on its own session**.",
    "  Perceiving one step several ways in a single session consumes snapshot",
    "  versions and perturbs the diff baseline.",
    `- Each (flow, strategy) pair is repeated **${reps}×**; tables report the median,`,
    "  with min–max shown where the spread is non-trivial. Live pages drift.",
    "- Each arm addresses elements the way it naturally would: ours by ` #id`",
    "  handle, Playwright's by role+name. Each arm drives its own tab.",
    "- Tokens counted with the real tokenizer (`o200k_base`), never estimated.",
    "- Unaddressable steps are recorded in the notes column, never dropped.",
    "",
    "## Environment",
    "",
    `- run started: ${started}`,
    `- browser: ${chromeVersion}`,
    `- node: ${process.version}`,
    `- tokenizer: o200k_base`,
    `- repetitions: ${reps}`,
    `- settle after each action: ${settleMs}ms`,
    "",
    "## Results by flow",
    "",
  ];

  interface Summary { flow: Flow; totals: Record<Strategy, number[]>; steps: Record<Strategy, StepCost[]> }
  const summaries: Summary[] = [];

  for (const flow of flows) {
    console.log(`\n=== ${flow.id} (${flow.archetype}) ===`);
    const totals = {} as Record<Strategy, number[]>;
    const lastSteps = {} as Record<Strategy, StepCost[]>;
    for (const s of STRATEGIES) {
      totals[s] = [];
      for (let r = 0; r < reps; r++) {
        const costs = await runPass(flow, s, port, settleMs);
        totals[s].push(costs.reduce((a, c) => a + c.tokens, 0));
        lastSteps[s] = costs;
      }
      const t = totals[s];
      console.log(`  ${s.padEnd(8)} median ${String(Math.round(median(t))).padStart(7)}  (min ${Math.min(...t)}, max ${Math.max(...t)})`);
    }
    summaries.push({ flow, totals, steps: lastSteps });

    const medAria = median(totals.aria);
    const red = (s: Strategy): string => `${(((medAria - median(totals[s])) / medAria) * 100).toFixed(1)}%`;

    lines.push(
      `### \`${flow.id}\` — ${flow.what}`,
      "",
      `**Archetype: ${flow.archetype}.** Start: \`${flow.startUrl}\``,
      "",
      "| Strategy | Session total (median) | min–max | vs ARIA |",
      "|---|---:|---:|---:|",
    );
    for (const s of STRATEGIES) {
      const t = totals[s];
      lines.push(
        `| ${s === "aria" ? "Playwright ARIA" : "`" + s + "`"} | ${Math.round(median(t))} | ${Math.min(...t)}–${Math.max(...t)} | ${s === "aria" ? "—" : red(s)} |`,
      );
    }
    lines.push("", "Per-step detail (last repetition):", "", "| Step | ARIA | `bare` | `outline` | `diff` | notes |", "|---|---:|---:|---:|---:|---|");
    const n = Math.max(...STRATEGIES.map((s) => lastSteps[s]?.length ?? 0));
    for (let i = 0; i < n; i++) {
      const notes = STRATEGIES.map((s) => (lastSteps[s]?.[i]?.note ? `${s}: ${lastSteps[s]![i]!.note}` : "")).filter(Boolean).join("; ");
      const d = lastSteps.diff?.[i];
      lines.push(
        `| ${lastSteps.bare?.[i]?.label ?? lastSteps.aria?.[i]?.label ?? i} | ${lastSteps.aria?.[i]?.tokens ?? "-"} | ${lastSteps.bare?.[i]?.tokens ?? "-"} | ${lastSteps.outline?.[i]?.tokens ?? "-"} | ${d ? d.tokens + (d.wasReset ? " *(full re-read)*" : "") : "-"} | ${notes} |`,
      );
    }
    lines.push("");
  }

  // Cross-flow summary, grouped by archetype — deliberately NOT one grand mean.
  lines.push("## Summary by archetype", "", "| Flow | Archetype | ARIA | `bare` | `outline` | `diff` | best |", "|---|---|---:|---:|---:|---:|---|");
  for (const { flow, totals } of summaries) {
    const m = (s: Strategy): number => Math.round(median(totals[s]));
    const best = STRATEGIES.filter((s) => s !== "aria").reduce((a, b) => (m(a) <= m(b) ? a : b));
    const pct = (((m("aria") - m(best)) / m("aria")) * 100).toFixed(1);
    lines.push(`| \`${flow.id}\` | ${flow.archetype} | ${m("aria")} | ${m("bare")} | ${m("outline")} | ${m("diff")} | **\`${best}\`** (${pct}%) |`);
  }
  lines.push(
    "",
    "> There is deliberately no single headline average across flows. The",
    "> archetypes behave differently on purpose — cross-page navigation resets the",
    "> diff baseline, same-page mutation is where diffing pays — and a mean over",
    "> them would describe no real workload.",
    "",
    "## Limitations",
    "",
    "- **Perception cost only.** No model was called; this says nothing about",
    "  whether an agent succeeds as often under each strategy.",
    "- **Live pages drift.** Repetitions capture run-to-run spread, not",
    "  week-to-week site changes.",
    "- **Flows are hand-written**, not sampled from a task distribution; they were",
    "  chosen to separate archetypes, not to represent typical agent traffic.",
    "- `outline` savings depend on prose volume, so control-dense pages show",
    "  little difference from `bare`.",
    "",
    "## Reproducing",
    "",
    "```bash",
    "chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/uir",
    "pnpm --filter @ui-reflect/bench session-bench --port 9222 --reps 3",
    "```",
    "",
  );

  const here = dirname(fileURLToPath(import.meta.url));
  const dir = resolve(here, "..", "report");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "session-bench.md"), lines.join("\n"));

  const csv = ["flow,archetype,strategy,rep,totalTokens"];
  for (const { flow, totals } of summaries) {
    for (const s of STRATEGIES) totals[s].forEach((v, i) => csv.push(`${flow.id},${flow.archetype},${s},${i + 1},${v}`));
  }
  writeFileSync(resolve(dir, "session-bench.csv"), csv.join("\n") + "\n");
  console.log(`\nWrote ${resolve(dir, "session-bench.md")} and .csv`);
}

main().catch((err) => {
  console.error("session-bench failed:", err?.message ?? err);
  process.exit(1);
});
