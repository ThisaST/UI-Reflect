/**
 * Token-comparison table — the cheap, API-free, immediately-publishable half of
 * the benchmark (docs/benchmark-harness.md §Task sources: "the 7-page token
 * comparison table"). No model calls, no cost: pure serialization size across the
 * three arms for the SAME url in the SAME run.
 *
 * `assembleRow` is a pure function (unit-tested with injected arm results).
 * `runTokenTable` is the live-browser orchestration: it connects once, reflects
 * each URL through all three arms, and returns the rows.
 */

import { pctReduction } from "./stats.js";
import { reflectArm, ariaSnapshotArm, rawAxArm, type ArmResult } from "./arms.js";

export interface Reduction {
  cl100k: number;
  o200k: number;
}

/** One URL's row: all three arms plus A-vs-B (the real gate) and A-vs-C reductions. */
export interface TokenRow {
  url: string;
  a: ArmResult;
  b: ArmResult;
  c: ArmResult;
  /** Arm A vs Arm B (incumbent) — positive = IR is smaller. THE gate metric. */
  reductionVsB: Reduction;
  /** Arm A vs Arm C (strawman) — context only. */
  reductionVsC: Reduction;
}

export interface TokenTableMeta {
  host: string;
  port: number;
  /** ISO timestamp of the run. */
  timestamp: string;
}

export interface TokenTable {
  rows: TokenRow[];
  meta: TokenTableMeta;
}

export interface RunTokenTableOptions {
  host?: string;
  port?: number;
  /** Wait after navigation before snapshotting (per arm). Default 800ms. */
  settleMs?: number;
}

/**
 * Assemble a row from three already-computed arm results. PURE — no I/O — so the
 * reduction math is unit-tested without a browser. Reductions are computed on the
 * incumbent/strawman as baseline, so positive means "IR is smaller".
 */
export function assembleRow(
  url: string,
  a: ArmResult,
  b: ArmResult,
  c: ArmResult,
): TokenRow {
  return {
    url,
    a,
    b,
    c,
    reductionVsB: {
      cl100k: pctReduction(b.tokens.cl100k, a.tokens.cl100k),
      o200k: pctReduction(b.tokens.o200k, a.tokens.o200k),
    },
    reductionVsC: {
      cl100k: pctReduction(c.tokens.cl100k, a.tokens.cl100k),
      o200k: pctReduction(c.tokens.o200k, a.tokens.o200k),
    },
  };
}

/**
 * Minimal Playwright browser surface used here. Kept structural so this module
 * does not statically import playwright-core (it is dynamically imported below).
 */
interface PwLocatorPage {
  goto(url: string, opts?: { waitUntil?: "load" }): Promise<unknown>;
  locator(selector: string): { ariaSnapshot(): Promise<string> };
}
interface PwContext {
  pages(): PwLocatorPage[];
  newPage(): Promise<PwLocatorPage>;
}
interface PwBrowser {
  contexts(): PwContext[];
  newContext(): Promise<PwContext>;
  close(): Promise<void>;
}

/**
 * Run the token table against an ALREADY-RUNNING Chrome/Edge exposing
 * `--remote-debugging-port`. Nothing is downloaded: Arm A/C attach raw CDP via
 * `@ui-reflect/reflect-web/node`; Arm B attaches Playwright via `connectOverCDP`.
 *
 * Per URL, Arm A navigates the CDP tab and Arm C re-reads that same tab (so A and
 * C see identical page state); Arm B drives its own Playwright page to the same
 * URL. Every arm is individually resilient — a failure lands in the row, never
 * aborts the run.
 */
export async function runTokenTable(
  urls: string[],
  opts: RunTokenTableOptions = {},
): Promise<TokenTable> {
  const host = opts.host ?? "localhost";
  const port = opts.port ?? 9222;
  const settleMs = opts.settleMs ?? 800;

  // Arm A/C transport: raw CDP (deliberately NOT Playwright — see cdp-transport.ts).
  const { connectCDP } = await import("@ui-reflect/reflect-web/node");
  const cdp = await connectCDP({ host, port });

  // Arm B: real Playwright over the SAME running browser. Dynamic import keeps
  // playwright-core out of the static graph (and out of unit tests).
  const { chromium } = (await import("playwright-core")) as unknown as {
    chromium: { connectOverCDP(endpoint: string): Promise<PwBrowser> };
  };
  const browser = await chromium.connectOverCDP(`http://${host}:${port}`);
  const context = browser.contexts()[0] ?? (await browser.newContext());
  const page = context.pages()[0] ?? (await context.newPage());

  const rows: TokenRow[] = [];
  try {
    for (const url of urls) {
      const a = await reflectArm(cdp.transport, url, { settleMs });
      // Arm C reads the current tab (no re-nav) → identical state to Arm A.
      const c = await rawAxArm(cdp.transport);
      const b = await ariaSnapshotArm(page, url);
      rows.push(assembleRow(url, a, b, c));
    }
  } finally {
    await cdp.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  return { rows, meta: { host, port, timestamp: new Date().toISOString() } };
}
