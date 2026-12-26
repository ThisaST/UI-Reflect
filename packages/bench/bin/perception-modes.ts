/**
 * perception-modes — measure the token cost of every UI-Reflect prose mode
 * against Playwright's real ARIA snapshot, on live pages. NO API spend.
 *
 * This is the experiment behind the layered-perception design:
 *
 *   full     legacy `txt "…"` wrapper on every prose node
 *   bare     same prose, no wrapper
 *   outline  prose withheld, containers marked ` +<n>c #id` and expanded on
 *            demand via describe_element
 *
 * Plus two columns taken through the REAL agent path (ReflectSession, the
 * object behind get_ui_snapshot), so the headline matches what an agent gets:
 *
 *   agent     get_ui_snapshot as served: `bare`, with #id handles, long
 *             same-shape sibling runs collapsed to `…×N more #id`
 *   expanded  the same after acting on every `…×N more` sentinel until none
 *             remain: every list item present, the closest to equal
 *             information with Playwright's ARIA snapshot (which never folds)
 *
 * and `bare` without handles (`bare-norefs`), the like-for-like encoding
 * comparison behind the old 40.8% figure.
 *
 * Launches its own headless Chrome; pass --port to use an existing one, e.g.
 *   chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/uir
 *
 * Usage:
 *   pnpm --filter @ui-reflect/bench perception-modes [url ...] [--port 9222]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser, ReflectSession } from "@ui-reflect/mcp-server";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { measureTokens } from "@ui-reflect/schema";
import { chromium } from "playwright-core";
import { ariaSnapshotArm, median, pctReduction, reflectArm } from "../dist/index.js";

const DEFAULT_URLS = [
  "https://example.com/",
  "https://en.wikipedia.org/wiki/Web_accessibility",
  "https://news.ycombinator.com/",
  "https://developer.mozilla.org/en-US/docs/Web/HTML",
  "https://playwright.dev/docs/aria-snapshots",
  "https://en.wikipedia.org/wiki/Alan_Turing",
  "https://en.wikipedia.org/wiki/Internet",
  "http://books.toscrape.com/",
  "https://quotes.toscrape.com/",
  "https://the-internet.herokuapp.com/",
  "https://openlibrary.org/",
  "https://nodejs.org/en",
  "https://getbootstrap.com/docs/5.3/getting-started/introduction/",
  "https://webscraper.io/test-sites/e-commerce/allinone",
  "https://en.wiktionary.org/wiki/serendipity",
  "https://www.selenium.dev/selenium/web/web-form.html",
  "https://www.iana.org/",
  "https://developer.mozilla.org/en-US/",
];

const MODES = ["full", "bare", "outline"] as const;
/** Columns reported: the three modes (refs on) plus the agent-path ones. */
const COLUMNS = ["bare-norefs", ...MODES, "agent", "expanded"] as const;
const SENTINEL_LINE = /#(\S+~more\d+)\s*$/gm;
const MAX_EXPAND_ROUNDS = 10;

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

interface Row {
  url: string;
  aria: number;
  modes: Record<string, number>;
  /** list items hidden behind sentinels in the `agent` snapshot */
  hidden: number;
  error?: string;
}

/**
 * get_ui_snapshot as served, then fully expanded. Throws if sentinels remain
 * after MAX_EXPAND_ROUNDS, so a cap can never silently understate `expanded`.
 */
async function agentPath(
  session: ReflectSession,
  url: string,
): Promise<{ agent: number; expanded: number; hidden: number }> {
  await session.snapshot({ url });
  await new Promise((r) => setTimeout(r, SETTLE_MS));
  let ir = (await session.snapshot({})).ir;
  const agent = measureTokens(ir, "o200k_base");
  const hidden = [...ir.matchAll(/…×(\d+) more/g)].reduce((a, m) => a + Number(m[1]), 0);
  for (let round = 0; ; round++) {
    const ids = [...ir.matchAll(SENTINEL_LINE)].map((m) => m[1]!);
    if (ids.length === 0) break;
    if (round >= MAX_EXPAND_ROUNDS) throw new Error(`${ids.length} sentinels left after ${round} rounds`);
    for (const id of ids) await session.act(id, "click");
    ir = (await session.snapshot({})).ir; // no url: a url would reset expansions
  }
  // A sentinel without a handle cannot be expanded at all: fail loudly rather
  // than report a partly folded page as "expanded".
  const unexpandable = ir.match(/^.*…×\d+ more.*$/m);
  if (unexpandable) throw new Error(`sentinel with no handle: ${unexpandable[0].trim()}`);
  return { agent, expanded: measureTokens(ir, "o200k_base"), hidden };
}

/** Late scripts, for every column alike: Open Library more than doubles after its load event. */
const SETTLE_MS = 2000;

/** A page read before it rendered is a few tokens; re-read it, else fail the row. */
async function rendered(read: () => ReturnType<typeof reflectArm>): ReturnType<typeof reflectArm> {
  for (let i = 0; ; i++) {
    const r = await read();
    if (r.error || r.tokens.o200k >= 20) return r;
    if (i >= 2) return { ...r, error: "page never rendered" };
    console.log("  (read before the page rendered; retrying)");
  }
}

async function main(): Promise<void> {
  const portFlag = flag("--port");
  const urls = process.argv
    .slice(2)
    .filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--port");
  const targets = urls.length > 0 ? urls : DEFAULT_URLS;

  const browser = portFlag ? undefined : await launchBrowser();
  const port = portFlag ? Number(portFlag) : browser!.port;
  const cdp = await connectCDP({ port });
  const pw = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const ctx = pw.contexts()[0] ?? (await pw.newContext());
  const page = await ctx.newPage();

  // One session for the whole run, as the server has: a snapshot with a url
  // resets expansions, and a session per page would leak its event listener.
  const session = new ReflectSession(cdp.transport);
  const rows: Row[] = [];
  for (const url of targets) {
    const modes: Record<string, number> = {};
    let error: string | undefined;
    let hidden = 0;
    for (const m of MODES) {
      // refs on for every mode: this is what an agent actually receives, and
      // it is conservative — Playwright's ARIA snapshot carries no refs at all.
      const r = await rendered(() => reflectArm(cdp.transport, url, { text: m, refs: true, settleMs: SETTLE_MS }));
      if (r.error) error = r.error;
      modes[m] = r.tokens.o200k;
    }
    const nr = await rendered(() => reflectArm(cdp.transport, url, { text: "bare", refs: false, settleMs: SETTLE_MS }));
    if (nr.error) error = nr.error;
    modes["bare-norefs"] = nr.tokens.o200k;
    try {
      const a = await agentPath(session, url);
      modes.agent = a.agent;
      modes.expanded = a.expanded;
      hidden = a.hidden;
    } catch (err) {
      error = `agent path: ${(err as Error).message}`;
    }
    // ARIA captured last, on the same URL, minutes at most after Arm A.
    const b = await ariaSnapshotArm(page as never, url, SETTLE_MS);
    if (b.error) error = `aria: ${b.error}`;
    rows.push({ url, aria: b.tokens.o200k, modes, hidden, ...(error ? { error } : {}) });
    console.log(
      url.replace(/^https?:\/\//, "").slice(0, 44).padEnd(44),
      String(b.tokens.o200k).padStart(8),
      ...COLUMNS.map((m) => String(modes[m]).padStart(8)),
      error ? `  ERROR ${error}` : "",
    );
  }
  await page.close().catch(() => {});
  await pw.close().catch(() => {});
  await cdp.close().catch(() => {});
  await browser?.close().catch(() => {});

  const valid = rows.filter((r) => !r.error && r.aria > 0);
  const redOf = (m: string): number[] => valid.map((r) => pctReduction(r.aria, r.modes[m]!));

  const lines: string[] = [
    "# Perception modes — token cost vs Playwright ARIA snapshot",
    "",
    `- date: ${new Date().toISOString().slice(0, 10)}`,
    `- pages: ${valid.length} of ${rows.length} live (o200k_base tokenizer)${rows.length > valid.length ? `; errored: ${rows.filter((r) => !valid.includes(r)).map((r) => r.url).join(", ")}` : ""}`,
    "- Arm B is the REAL `page.locator('body').ariaSnapshot()` — the incumbent — captured live in the same loop as ours",
    `- every column reads the page ${SETTLE_MS / 1000} s after its load event; until 2026-12-25 Playwright's read at once and ours after 0.8 s`,
    "- `full`/`bare`/`outline` measured WITH ` #id` refs; `bare-norefs` without (like-for-like encoding, no handles either side)",
    "- `agent` = get_ui_snapshot exactly as served (ReflectSession: `bare` + refs, long sibling runs collapsed to `…×N more #id`)",
    "- `expanded` = the same after acting on every `…×N more` sentinel: every list item present (ARIA never folds lists)",
    `- outline text budget: prose <= ${200} chars stays inline (short answers must stay reachable)`,
    "- `outline` withholds prose behind ` +<n>c #id` markers; `describe_element` returns it",
    "",
    "## Median reduction vs Playwright ARIA",
    "",
    "| Mode | Median reduction | Mean | Information |",
    "|---|---:|---:|---|",
  ];
  const info: Record<string, string> = {
    "bare-norefs": "long lists folded, texts clipped at 200 characters; no handles (not what an agent receives)",
    full: "the same with handles (legacy encoding)",
    bare: "the same as `full`, shorter encoding",
    outline: "prose deferred, retrievable by id",
    agent: "**what an agent receives**; long lists folded, expandable by id",
    expanded: "agent snapshot with every list expanded; texts clipped at 200 characters",
  };
  for (const m of COLUMNS) {
    const xs = redOf(m);
    const mean = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    lines.push(`| \`${m}\` | **${median(xs).toFixed(1)}%** | ${mean.toFixed(1)}% | ${info[m]} |`);
  }
  lines.push(
    "",
    "## Per page (o200k tokens)",
    "",
    `| Page | Playwright ARIA | ${COLUMNS.map((m) => `ours \`${m}\``).join(" | ")} | items folded in \`agent\` |`,
    `|---|---:|${COLUMNS.map(() => "---:").join("|")}|---:|`,
  );
  for (const r of rows) {
    lines.push(
      `| ${r.url.replace(/^https?:\/\//, "")} | ${r.aria} | ${COLUMNS.map((m) => r.modes[m]).join(" | ")} | ${r.hidden} |${r.error ? ` ERROR: ${r.error}` : ""}`,
    );
  }
  lines.push("");

  const here = dirname(fileURLToPath(import.meta.url));
  const dir = resolve(here, "..", "report");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "perception-modes.md"), lines.join("\n"));

  console.log("\nMedian reduction vs Playwright ARIA:");
  for (const m of COLUMNS) console.log(`  ${m.padEnd(12)} ${median(redOf(m)).toFixed(1)}%`);
  console.log(`\nWrote ${resolve(dir, "perception-modes.md")}`);
}

main().catch((err) => {
  console.error("perception-modes failed:", err?.message ?? err);
  process.exit(1);
});
