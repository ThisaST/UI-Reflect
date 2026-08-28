/**
 * The two live arm drivers for the task-success benchmark. Everything except
 * perception format + target addressing is identical — that is the experiment.
 *
 *   Arm A — UI-Reflect IR via the real ReflectSession (the same object the MCP
 *           server wraps): compact text snapshot, act-by-#id.
 *   Arm B — Playwright's ACTUAL `ariaSnapshot()` YAML, act by role+name via
 *           `getByRole` (the natural addressing an ARIA-snapshot agent has).
 *
 * Arm C (raw AXTree) is a token-table strawman and has no task driver — the
 * go/no-go gate is A vs B.
 *
 * Playwright types are kept structural (same convention as arms.ts) so the
 * build doesn't depend on playwright-core's d.ts; the CLI passes a real Page.
 */

import { ReflectSession } from "@ui-reflect/mcp-server";
import type { CDPTransport } from "@ui-reflect/reflect-web";
import type { ArmDriver, LiveAction } from "./task-runner.js";

type ExecAction = Exclude<LiveAction, { kind: "done" }>;

/* ------------------------------- Arm A ---------------------------------- */

export class ArmADriver implements ArmDriver {
  readonly arm = "A" as const;
  private readonly session: ReflectSession;

  constructor(private readonly transport: CDPTransport) {
    this.session = new ReflectSession(transport);
  }

  async start(url: string): Promise<string> {
    return (await this.session.snapshot({ url })).ir;
  }

  async perceive(): Promise<string> {
    // Full re-snapshot each step (ids are within-snapshot refs). Diff mode is a
    // further token saving not exercised in this run — noted in the report.
    return (await this.session.snapshot({})).ir;
  }

  async execute(action: ExecAction): Promise<void> {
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
 */
const GROUND_TRUTH_EXPR = "document.body ? document.body.innerText : ''";

/* ------------------------------- Arm B ---------------------------------- */

/** Minimal structural slice of a Playwright Locator. */
export interface LiveLocator {
  first(): LiveLocator;
  click(opts?: { timeout?: number }): Promise<void>;
  fill(text: string, opts?: { timeout?: number }): Promise<void>;
  press(key: string, opts?: { timeout?: number }): Promise<void>;
}

/** Minimal structural slice of a Playwright Page. */
export interface LivePage {
  goto(url: string, opts?: { waitUntil?: "load" | "domcontentloaded"; timeout?: number }): Promise<unknown>;
  locator(selector: string): { ariaSnapshot(): Promise<string> };
  getByRole(role: string, opts?: { name?: string }): LiveLocator;
  getByText(text: string): LiveLocator;
  mouse: { wheel(dx: number, dy: number): Promise<void> };
  evaluate(expression: string): Promise<unknown>;
}

const ACTION_TIMEOUT = 5000;

export class ArmBDriver implements ArmDriver {
  readonly arm = "B" as const;

  constructor(private readonly page: LivePage) {}

  async start(url: string): Promise<string> {
    await this.page.goto(url, { waitUntil: "load", timeout: 30_000 });
    return this.perceive();
  }

  async perceive(): Promise<string> {
    return this.page.locator("body").ariaSnapshot();
  }

  /** `role "name"` → getByRole(role, { name }); bare text falls back to getByText. */
  private resolve(target: string): LiveLocator {
    const m = /^([A-Za-z]+)\s+"([\s\S]+)"\s*$/.exec(target.trim());
    if (m) {
      return this.page.getByRole(m[1]!.toLowerCase(), { name: m[2]! }).first();
    }
    return this.page.getByText(target.trim().replace(/^"|"$/g, "")).first();
  }

  async execute(action: ExecAction): Promise<void> {
    if (action.kind === "scroll") {
      await this.page.mouse.wheel(0, action.dir === "up" ? -600 : 600);
      return;
    }
    const loc = this.resolve(action.target);
    if (action.kind === "click") {
      await loc.click({ timeout: ACTION_TIMEOUT });
    } else if (action.kind === "type") {
      await loc.fill(action.text, { timeout: ACTION_TIMEOUT });
    } else {
      await loc.press("Enter", { timeout: ACTION_TIMEOUT });
    }
  }

  /** Arm-neutral page text for the judge — byte-identical extraction to Arm A. */
  async groundTruth(): Promise<string> {
    const v = await this.page.evaluate(GROUND_TRUTH_EXPR);
    return typeof v === "string" ? v : "";
  }
}
