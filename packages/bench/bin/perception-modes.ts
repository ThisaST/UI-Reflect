/**
 * perception-modes — measure the token cost of every UI-Reflect prose mode
 * against Playwright's real ARIA snapshot, on live pages. NO API spend.
 *
 * This is the experiment behind the layered-perception design:
 *
 *   full     legacy `txt "…"` wrapper on every prose node
 *   bare     same prose, no wrapper — lossless
 *   outline  prose withheld, containers marked ` +<n>c #id` and expanded on
 *            demand via describe_element
 *
 * Prereq — a browser with remote debugging, e.g.
 *   chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/uir
 *
 * Usage:
 *   pnpm --filter @ui-reflect/bench perception-modes [url ...] [--port 9222]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectCDP } from "@ui-reflect/reflect-web/node";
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

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

interface Row {
  url: string;
  aria: number;
  modes: Record<string, number>;
  error?: string;
}

async function main(): Promise<void> {
  const port = Number(flag("--port") ?? 9222);
  const urls = process.argv
    .slice(2)
    .filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--port");
  const targets = urls.length > 0 ? urls : DEFAULT_URLS;

  const cdp = await connectCDP({ port });
  const pw = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const ctx = pw.contexts()[0] ?? (await pw.newContext());
  const page = await ctx.newPage();

  const rows: Row[] = [];
  for (const url of targets) {
    const modes: Record<string, number> = {};
    let error: string | undefined;
    for (const m of MODES) {
      // refs on for every mode: this is what an agent actually receives, and
      // it is conservative — Playwright's ARIA snapshot carries no refs at all.
      const r = await reflectArm(cdp.transport, url, { text: m, refs: true });
      if (r.error) error = r.error;
      modes[m] = r.tokens.o200k;
    }
    const b = await ariaSnapshotArm(page as never, url);
    rows.push({ url, aria: b.tokens.o200k, modes, ...(error ? { error } : {}) });
    console.log(
      url.replace(/^https?:\/\//, "").slice(0, 44).padEnd(44),
      String(b.tokens.o200k).padStart(8),
      ...MODES.map((m) => String(modes[m]).padStart(8)),
    );
  }
  await page.close().catch(() => {});
  await pw.close().catch(() => {});
  await cdp.close().catch(() => {});

  const valid = rows.filter((r) => !r.error && r.aria > 0);
  const redOf = (m: string): number[] => valid.map((r) => pctReduction(r.aria, r.modes[m]!));

  const lines: string[] = [
    "# Perception modes — token cost vs Playwright ARIA snapshot",
    "",
    `- date: ${new Date().toISOString().slice(0, 10)}`,
    `- pages: ${valid.length} live (o200k_base tokenizer)`,
    "- Arm B is the REAL `page.locator('body').ariaSnapshot()` — the incumbent",
    "- all our modes measured WITH ` #id` refs (what an agent receives); ARIA has no refs, so this is conservative against us",
    `- outline text budget: prose <= ${200} chars stays inline (short answers must stay reachable)`,
    "- `outline` withholds prose behind ` +<n>c #id` markers; `describe_element` returns it",
    "",
    "## Median reduction vs Playwright ARIA",
    "",
    "| Mode | Median reduction | Mean | Information |",
    "|---|---:|---:|---|",
  ];
  const info: Record<string, string> = {
    full: "complete (legacy encoding)",
    bare: "complete (lossless re-encoding)",
    outline: "prose deferred, retrievable by id",
  };
  for (const m of MODES) {
    const xs = redOf(m);
    const mean = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    lines.push(`| \`${m}\` | **${median(xs).toFixed(1)}%** | ${mean.toFixed(1)}% | ${info[m]} |`);
  }
  lines.push(
    "",
    "## Per page (o200k tokens)",
    "",
    `| Page | Playwright ARIA | ${MODES.map((m) => `ours \`${m}\``).join(" | ")} |`,
    `|---|---:|${MODES.map(() => "---:").join("|")}|`,
  );
  for (const r of rows) {
    lines.push(
      `| ${r.url.replace(/^https?:\/\//, "")} | ${r.aria} | ${MODES.map((m) => r.modes[m]).join(" | ")} |`,
    );
  }
  lines.push("");

  const here = dirname(fileURLToPath(import.meta.url));
  const dir = resolve(here, "..", "report");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "perception-modes.md"), lines.join("\n"));

  console.log("\nMedian reduction vs Playwright ARIA:");
  for (const m of MODES) console.log(`  ${m.padEnd(8)} ${median(redOf(m)).toFixed(1)}%`);
  console.log(`\nWrote ${resolve(dir, "perception-modes.md")}`);
}

main().catch((err) => {
  console.error("perception-modes failed:", err?.message ?? err);
  process.exit(1);
});
