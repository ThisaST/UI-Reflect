/**
 * The two live arm drivers for the task-success benchmark. Everything except
 * perception format + target addressing is identical — that is the experiment.
 *
 *   Arm A — UI-Reflect IR via the real ReflectSession (the same object the MCP
 *           server wraps): compact text snapshot, act-by-#id.
 *   Arm B — Playwright's own `ariaSnapshot({ mode: "ai" })`, the form it makes
 *           for agents: element references, act by `[ref=…]`.
 *
 * Arm C (raw AXTree) is a token-table strawman and has no task driver — the
 * go/no-go gate is A vs B.
 *
 * Playwright types are kept structural (same convention as arms.ts) so the
 * build doesn't depend on playwright-core's d.ts; the CLI passes a real Page.
 */

import { ReflectSession } from "@ui-reflect/mcp-server";
import type { CDPTransport } from "@ui-reflect/reflect-web";
import { measureTokens } from "@ui-reflect/schema";
import type { ArmDriver, LiveAction } from "./task-runner.js";

type ExecAction = Exclude<LiveAction, { kind: "done" }>;

/* ------------------------------- Arm A ---------------------------------- */

/** Most characters a single `read` returns (a whole article section is rare). */
const READ_MAX_CHARS = 8000;

export class ArmADriver implements ArmDriver {
  readonly arm = "A" as const;
  private readonly session: ReflectSession;

  /**
   * @param textMode `bare` (the get_ui_snapshot default) or `outline` (long
   *   prose held back behind ` +<n>c #id`, revealed with the `read` action,
   *   which is describe_element underneath).
   */
  constructor(
    private readonly transport: CDPTransport,
    readonly textMode: "bare" | "outline" = "bare",
  ) {
    this.session = new ReflectSession(transport);
  }

  async start(url: string): Promise<string> {
    return (await this.session.snapshot({ url, text: this.textMode })).ir;
  }

  async perceive(): Promise<string> {
    // Full re-snapshot each step. What diffs would save is measured
    // separately, with no model, by bin/diff-replay.ts.
    return (await this.session.snapshot({ text: this.textMode })).ir;
  }

  async execute(action: ExecAction): Promise<void | string> {
    if (action.kind === "read") {
      // describe_element: the node and its direct children, which is exactly
      // the prose outline mode withheld from this container.
      const id = action.target.replace(/^#/, "").trim();
      const d = await this.session.describe(id);
      const text = d.children
        .map((c) => (c.name ?? "").trim())
        .filter((t) => t.length > 0)
        .join("\n")
        .slice(0, READ_MAX_CHARS);
      return `=== TEXT OF #${id} ===\n${text || "(no text)"}\n=== END TEXT ===`;
    }
    if (action.kind === "scroll") {
      const dy = action.dir === "up" ? "-0.8 * innerHeight" : "0.8 * innerHeight";
      await this.transport.send("Runtime.evaluate", {
        expression: `window.scrollBy(0, ${dy})`,
      });
      return;
    }
    const id = action.target.replace(/^#/, "").trim();
    if (action.kind === "type") {
      await this.session.act(id, "type", action.text);
    } else {
      await this.session.act(id, action.kind);
    }
  }

  /** Arm-neutral page text for the judge — see ArmDriver.groundTruth. */
  async groundTruth(): Promise<string> {
    const res = (await this.transport.send("Runtime.evaluate", {
      expression: GROUND_TRUTH_EXPR,
      returnByValue: true,
    })) as { result?: { value?: unknown } };
    return typeof res.result?.value === "string" ? res.result.value : "";
  }
}

/**
 * The single arm-neutral page rendering, used verbatim by BOTH drivers so the
 * judge sees identically-shaped evidence regardless of arm. `innerText` (not
 * `textContent`) because it respects visibility and layout, i.e. it reflects
 * what a user would actually see.
 *
 * innerText carries no form state (a checked box or a typed value is invisible
 * in it), so a FORM STATE section comes first: one line per visible input, select
 * or textarea with its label and current value / checked state. Without it the
 * judge could not verify form tasks for either arm.
 */
export const GROUND_TRUTH_EXPR = `(() => {
  const text = document.body ? document.body.innerText : "";
  const label = (el) => {
    const l = el.labels && el.labels[0] ? el.labels[0].innerText : "";
    return (el.getAttribute("aria-label") || l || el.placeholder || el.name || el.id || "").trim().slice(0, 60);
  };
  const lines = [];
  for (const el of document.querySelectorAll("input, select, textarea")) {
    if (lines.length >= 100) break;
    const type = (el.type || el.tagName).toLowerCase();
    if (type === "hidden" || type === "submit" || type === "button" || type === "reset" || type === "image") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const state = type === "checkbox" || type === "radio"
      ? (el.checked ? "checked" : "unchecked")
      : JSON.stringify(String(el.value).slice(0, 200));
    lines.push("- " + type + ' "' + label(el) + '": ' + state);
  }
  // Form state first: the judge's page excerpt is length-capped, and a long
  // page must not push the form state out of it.
  return lines.length ? "=== FORM STATE ===\\n" + lines.join("\\n") + "\\n\\n=== PAGE TEXT ===\\n" + text : text;
})()`;

/* ------------------------------- Arm B ---------------------------------- */

/** Minimal structural slice of a Playwright Locator. */
export interface LiveLocator {
  ariaSnapshot(opts?: { timeout?: number }): Promise<string>;
  click(opts?: { timeout?: number }): Promise<void>;
  fill(text: string, opts?: { timeout?: number }): Promise<void>;
  selectOption(label: string, opts?: { timeout?: number }): Promise<unknown>;
  press(key: string, opts?: { timeout?: number }): Promise<void>;
}

/** Minimal structural slice of a Playwright Page. */
export interface LivePage {
  goto(url: string, opts?: { waitUntil?: "load" | "domcontentloaded"; timeout?: number }): Promise<unknown>;
  ariaSnapshot(opts: { mode: "ai"; timeout?: number }): Promise<string>;
  locator(selector: string): LiveLocator;
  mouse: { wheel(dx: number, dy: number): Promise<void> };
  evaluate(expression: string): Promise<unknown>;
}

const ACTION_TIMEOUT = 5000;
const SNAPSHOT_TIMEOUT = 30_000;
/** The plain snapshot is only counted. It never appears for a page made of framesets. */
const PLAIN_TIMEOUT = 5000;

export class ArmBDriver implements ArmDriver {
  readonly arm = "B" as const;
  private plain: number | undefined;

  constructor(private readonly page: LivePage) {}

  async start(url: string): Promise<string> {
    await this.page.goto(url, { waitUntil: "load", timeout: 30_000 });
    return this.perceive();
  }

  async perceive(): Promise<string> {
    // The plain snapshot goes first: taking one drops the references of the last "ai" one.
    this.plain = await this.page
      .locator("body")
      .ariaSnapshot({ timeout: PLAIN_TIMEOUT })
      .then((yaml) => measureTokens(yaml, "o200k_base"), () => undefined);
    const yaml = await this.page.ariaSnapshot({ mode: "ai", timeout: SNAPSHOT_TIMEOUT });
    return yaml.trim() === "" ? "(empty snapshot)" : yaml;
  }

  /** o200k tokens of the last perceived page without references (`ariaSnapshot()`). */
  plainTokens(): number | undefined {
    return this.plain;
  }

  async execute(action: ExecAction): Promise<void> {
    if (action.kind === "scroll") {
      await this.page.mouse.wheel(0, action.dir === "up" ? -600 : 600);
      return;
    }
    if (action.kind === "read") {
      // Never offered to Arm B (its prompt has no `read`; the ARIA snapshot
      // holds nothing back), but reject it explicitly rather than mis-route it.
      throw new Error("read is not available in this perception format");
    }
    const ref = /^(?:ref=)?((?:f\d+)?e\d+)$/.exec(action.target.trim())?.[1];
    if (!ref) throw new Error(`not an element reference: ${action.target} (use the [ref=…] value, e.g. e12)`);
    const loc = this.page.locator(`aria-ref=${ref}`);
    if (action.kind === "click") {
      await loc.click({ timeout: ACTION_TIMEOUT });
    } else if (action.kind === "submit") {
      await loc.press("Enter", { timeout: ACTION_TIMEOUT });
    } else {
      try {
        await loc.fill(action.text, { timeout: ACTION_TIMEOUT });
      } catch (err) {
        // A native <select> cannot be filled, and its options have no reference.
        // Playwright's own agent tools choose one by its text, so do the same.
        if (!/Element is not an <input>/.test(String(err))) throw err;
        await loc.selectOption(action.text, { timeout: ACTION_TIMEOUT }).catch((e: unknown) => {
          // Neither a field nor a dropdown: the first error says so.
          throw /not a <select>/.test(String(e)) ? err : e;
        });
      }
    }
  }

  /** Arm-neutral page text for the judge — byte-identical extraction to Arm A. */
  async groundTruth(): Promise<string> {
    const v = await this.page.evaluate(GROUND_TRUTH_EXPR);
    return typeof v === "string" ? v : "";
  }
}
