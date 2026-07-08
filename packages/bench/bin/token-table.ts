/**
 * token-table — run the Arm A / B / C serialization-size comparison against an
 * ALREADY-RUNNING Chrome/Edge, and write the markdown + CSV report.
 *
 * NO API spend: this is pure perception-payload sizing. Arm B is the REAL
 * Playwright ARIA snapshot (the incumbent); Arm C (raw AXTree) is a strawman.
 *
 * Prereq — launch a browser with remote debugging first, e.g.:
 *   Windows Edge:   msedge --remote-debugging-port=9222 --user-data-dir=%TEMP%\uir
 *   Chrome:         chrome --remote-debugging-port=9222 --user-data-dir=/tmp/uir
 *
 * Usage:
 *   pnpm --filter @ui-reflect/bench token-table [url ...] [--port 9222] [--host localhost]
 *   pnpm --filter @ui-reflect/bench token-table          # uses the default page list
 *
 * Imports the BUILT dist (this runs under `node --experimental-strip-types`,
 * whose type-stripping does NOT rewrite relative .ts imports — so we consume the
 * compiled ../dist/index.js, exactly like reflect-web/bin/reflect-sample.ts).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runTokenTable, renderMarkdown, renderCsv, summarize } from "../dist/index.js";

/** ~5 login-free public pages spanning a static page, news, reference, and docs. */
const DEFAULT_URLS = [
  "https://example.com/",
  "https://en.wikipedia.org/wiki/Web_accessibility",
  "https://news.ycombinator.com/",
  "https://developer.mozilla.org/en-US/docs/Web/HTML",
  "https://playwright.dev/docs/aria-snapshots",
];

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const host = flag("--host") ?? "localhost";
  const port = Number(flag("--port") ?? 9222);

  // Positional args = URLs (skip node, script, and any --flag value pairs).
  const urls = process.argv
    .slice(2)
    .filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--host" && all[i - 1] !== "--port");
  const targets = urls.length > 0 ? urls : DEFAULT_URLS;

  console.log(`token-table: ${targets.length} URL(s) against ${host}:${port}`);
  console.log("Arm B is the REAL Playwright ARIA snapshot (incumbent); Arm C (raw AXTree) is a strawman.\n");

  const { rows, meta } = await runTokenTable(targets, { host, port });

  const md = renderMarkdown(rows, meta);
  const csv = renderCsv(rows);

  const here = dirname(fileURLToPath(import.meta.url));
  const reportDir = resolve(here, "..", "report");
  mkdirSync(reportDir, { recursive: true });
  const mdPath = resolve(reportDir, "token-comparison.md");
  const csvPath = resolve(reportDir, "token-comparison.csv");
  writeFileSync(mdPath, md);
  writeFileSync(csvPath, csv);

  // Console summary.
  const s = summarize(rows);
  console.log("URL".padEnd(52), "A".padStart(7), "B".padStart(7), "C".padStart(7), "A-vs-B".padStart(8));
  for (const r of rows) {
    const red = r.a.error || r.b.error ? "n/a" : `${r.reductionVsB.o200k.toFixed(1)}%`;
    console.log(
      truncate(r.url, 52).padEnd(52),
      String(r.a.error ? "err" : r.a.tokens.o200k).padStart(7),
      String(r.b.error ? "err" : r.b.tokens.o200k).padStart(7),
      String(r.c.error ? "err" : r.c.tokens.o200k).padStart(7),
      red.padStart(8),
    );
  }
  console.log("");
  console.log(
    `Median A-vs-B reduction (o200k): ${s.medianReduction.o200k.toFixed(1)}%  ` +
      `Mean: ${s.meanReduction.o200k.toFixed(1)}%  (N=${s.validRows}/${s.totalRows})`,
  );
  console.log(`Token half of the gate (>=30%): ${s.tokenGatePass ? "PASS" : "FAIL"}  (task-success half pending)`);
  console.log(`\nWrote:\n  ${mdPath}\n  ${csvPath}`);
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}

main().catch((err) => {
  console.error("token-table failed:", err?.message ?? err);
  console.error("Is a browser running with --remote-debugging-port? See bin/token-table.ts header.");
  process.exit(1);
});
