/**
 * Arm B addressing and the shared judge rendering — offline, with a fake page.
 */

import { describe, expect, it } from "vitest";
import { ArmBDriver, GROUND_TRUTH_EXPR, type LiveLocator, type LivePage } from "../src/live-drivers.js";

function fakePage() {
  const calls: Array<{ role: string; opts?: { name?: string | RegExp } }> = [];
  const loc: LiveLocator = {
    first: () => loc,
    click: async () => {},
    fill: async () => {},
    press: async () => {},
  };
  const page: LivePage = {
    goto: async () => undefined,
    locator: () => ({ ariaSnapshot: async () => "" }),
    getByRole: (role, opts) => {
      calls.push({ role, opts });
      return loc;
    },
    getByText: () => loc,
    mouse: { wheel: async () => {} },
    evaluate: async () => "",
  };
  return { page, calls };
}

describe("ArmBDriver addressing", () => {
  it("resolves role + name with getByRole", async () => {
    const { page, calls } = fakePage();
    await new ArmBDriver(page).execute({ kind: "click", target: 'link "Pricing"' });
    expect(calls).toEqual([{ role: "link", opts: { name: "Pricing" } }]);
  });

  it('resolves an empty name (`spinbutton ""`) to elements with NO accessible name', async () => {
    const { page, calls } = fakePage();
    await new ArmBDriver(page).execute({ kind: "type", target: 'spinbutton ""', text: "42" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.role).toBe("spinbutton");
    const name = calls[0]!.opts!.name as RegExp;
    expect(name).toBeInstanceOf(RegExp);
    expect(name.test("")).toBe(true);
    expect(name.test("Quantity")).toBe(false);
  });
});

describe("ArmBDriver — read", () => {
  it("rejects `read` (Arm B's snapshot holds nothing back)", async () => {
    const { page } = fakePage();
    await expect(new ArmBDriver(page).execute({ kind: "read", target: "e1" })).rejects.toThrow(/not available/);
  });
});

describe("GROUND_TRUTH_EXPR", () => {
  it("is one self-contained expression that reports form state ahead of page text", () => {
    // Parses as a JS expression (the drivers send it verbatim to the page).
    expect(() => new Function(`return ${GROUND_TRUTH_EXPR};`)).not.toThrow();
    expect(GROUND_TRUTH_EXPR).toContain("=== FORM STATE ===");
    expect(GROUND_TRUTH_EXPR.indexOf("FORM STATE")).toBeLessThan(GROUND_TRUTH_EXPR.indexOf("PAGE TEXT"));
  });
});
