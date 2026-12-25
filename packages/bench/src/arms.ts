/**
 * The three perception arms.
 *
 * The ENTIRE point of the benchmark is that these arms differ ONLY in the
 * perception payload handed to the agent — same page, same run. So each arm
 * takes a live handle and returns a normalized {@link ArmResult}: the payload
 * string plus its real-tokenizer token counts.
 *
 *   Arm A — ours:       UI-Reflect IR (reflectPage → serialize).
 *   Arm B — incumbent:  Playwright's ACTUAL `ariaSnapshot()` YAML. This is the
 *                       REAL bar. It is not a hand-rolled approximation.
 *   Arm C — strawman:   raw `Accessibility.getFullAXTree` JSON. Beating this is
 *                       trivial; it exists only to show the easy win, and every
 *                       report labels it a strawman.
 *
 * Resilience: an arm never throws. A failure is captured in `result.error` with
 * an empty payload and zeroed tokens, so one broken arm never aborts a run (and
 * a failed row stays in the report — no silent cherry-picking).
 */

import { serialize, serializeText, measureBoth, type TextMode } from "@ui-reflect/schema";
import type { CDPTransport, AXTreeResult } from "@ui-reflect/reflect-web";
import { reflectPage } from "@ui-reflect/reflect-web/node";

/** Stable arm identifiers used across the harness and report. */
export type ArmId = "A" | "B" | "C";

export const ARM_LABELS: Record<ArmId, string> = {
  A: "UI-Reflect IR (ours)",
  B: "Playwright ARIA snapshot (incumbent)",
  C: "Raw AXTree JSON (strawman)",
};

export interface ArmTokens {
  cl100k: number;
  o200k: number;
}

/** Normalized output of any arm. */
export interface ArmResult {
  arm: ArmId;
  /** the perception payload as sent to a model (empty string on error) */
  payload: string;
  tokens: ArmTokens;
  /** node count where the arm exposes one (IR nodes / raw AX nodes) */
  nodes?: number;
  /** set iff the arm failed; payload is "" and tokens are zero */
  error?: string;
}

const ZERO: ArmTokens = { cl100k: 0, o200k: 0 };

/** Turn any thrown value into a short, log-safe message. */
function errMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/**
 * Minimal Playwright `Page` surface we depend on. Kept structural so this module
 * neither imports playwright-core's types at build time nor forces the caller to
 * pass a full Page — the CLI supplies a real one, tests can inject a fake.
 */
export interface AriaSnapshotPage {
  goto(url: string, opts?: { waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit" }): Promise<unknown>;
  locator(selector: string): { ariaSnapshot(): Promise<string> };
}

export interface ReflectArmOptions {
  /** Milliseconds to wait after navigation before snapshotting. */
  settleMs?: number;
  /** Include bbox geometry (default false — the lighter default IR). */
  spatial?: boolean;
  /**
   * Wire format to measure. "text" is the compact indentation format (our
   * proposed default, comparable to ARIA YAML); "json" is the original minified
   * JSON. Default "text".
   */
  format?: "text" | "json";
  /**
   * Prose rendering for the text format: "full" (legacy wrapper), "bare"
   * (lossless, cheaper) or "outline" (prose withheld behind ` +<n>c #id`
   * markers, retrieved via describe_element). Default "full" so the historical
   * A-vs-B gate numbers stay comparable; the mode sweep varies it explicitly.
   */
  text?: TextMode;
  /**
   * Emit ` #id` addressing handles. Off by default so the historical A-vs-B
   * token comparison stays like-for-like against plain ARIA YAML (which carries
   * no refs). `"outline"` mode REQUIRES refs — deferred prose is only reachable
   * through a handle — so measuring outline honestly means measuring it on.
   */
  refs?: boolean;
}

/**
 * Arm A — UI-Reflect IR. Navigates the CDP-attached tab to `url` (omit to reflect
 * the current tab), reflects it, and measures the serialized IR.
 */
export async function reflectArm(
  transport: CDPTransport,
  url?: string,
  opts: ReflectArmOptions = {},
): Promise<ArmResult> {
  try {
    const { tree } = await reflectPage(transport, {
      url,
      spatial: opts.spatial ?? false,
      settleMs: opts.settleMs ?? 800,
    });
    const payload =
      (opts.format ?? "text") === "text"
        ? serializeText(tree, { text: opts.text ?? "full", refs: opts.refs ?? false })
        : serialize(tree);
    return { arm: "A", payload, tokens: measureBoth(payload), nodes: tree.nodes.length };
  } catch (err) {
    return { arm: "A", payload: "", tokens: { ...ZERO }, error: errMessage(err) };
  }
}

/**
 * Arm B — Playwright ARIA snapshot (the incumbent, the REAL bar). Uses the actual
 * `page.locator("body").ariaSnapshot()` YAML that Playwright ships, so we measure
 * exactly what a Playwright-driven agent would see.
 */
export async function ariaSnapshotArm(page: AriaSnapshotPage, url: string, settleMs = 0): Promise<ArmResult> {
  try {
    await page.goto(url, { waitUntil: "load" });
    if (settleMs > 0) await delay(settleMs);
    const payload = await page.locator("body").ariaSnapshot();
    return { arm: "B", payload, tokens: measureBoth(payload), nodes: countYamlNodes(payload) };
  } catch (err) {
    return { arm: "B", payload: "", tokens: { ...ZERO }, error: errMessage(err) };
  }
}

/**
 * Arm C — raw `Accessibility.getFullAXTree` JSON (STRAWMAN). Fetches over the same
 * CDP transport. Pass `url` to navigate first; omit to read the current tab (the
 * token table omits it so C sees the exact page state Arm A just reflected).
 */
export async function rawAxArm(transport: CDPTransport, url?: string): Promise<ArmResult> {
  try {
    await transport.send("Page.enable");
    await transport.send("DOM.enable");
    await transport.send("Accessibility.enable");
    if (url) {
      await navigate(transport, url);
    }
    const ax = await transport.send<AXTreeResult>("Accessibility.getFullAXTree");
    return rawAxResult(ax);
  } catch (err) {
    return { arm: "C", payload: "", tokens: { ...ZERO }, error: errMessage(err) };
  }
}

/**
 * Pure assembly of Arm C's result from an already-fetched AXTree. Split out so it
 * can be unit-tested with an injected tree (no browser required).
 */
export function rawAxResult(ax: AXTreeResult): ArmResult {
  const payload = JSON.stringify(ax);
  return { arm: "C", payload, tokens: measureBoth(payload), nodes: ax.nodes.length };
}

/** Rough node count for an ARIA-snapshot YAML: one non-empty, non-comment line ≈ one node. */
function countYamlNodes(yaml: string): number {
  let count = 0;
  for (const line of yaml.split("\n")) {
    const t = line.trim();
    if (t.length > 0 && !t.startsWith("#")) count++;
  }
  return count;
}

async function navigate(transport: CDPTransport, url: string): Promise<void> {
  const loaded = new Promise<void>((resolve) => {
    const off = transport.on("Page.loadEventFired", () => {
      off();
      resolve();
    });
  });
  await transport.send("Page.navigate", { url });
  await Promise.race([loaded, delay(15000)]);
  await delay(800);
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
