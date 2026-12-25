/**
 * Arm B addressing and the shared judge rendering — offline, with a fake page.
 */

import { launchBrowser } from "@ui-reflect/mcp-server";
import { measureTokens } from "@ui-reflect/schema";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ArmBDriver, GROUND_TRUTH_EXPR, type LiveLocator, type LivePage } from "../src/live-drivers.js";

function fakePage() {
  const calls: string[] = [];
  const page: LivePage = {
    goto: async () => undefined,
    ariaSnapshot: async () => "",
    locator: (selector) => {
      const act = (verb: string) => async () => void calls.push(`${verb} ${selector}`);
      return { ariaSnapshot: async () => "", click: act("click"), fill: act("fill"), press: act("press"), selectOption: act("select") } as LiveLocator;
    },
    mouse: { wheel: async () => {} },
    evaluate: async () => "",
  };
  return { page, calls };
}

describe("ArmBDriver addressing", () => {
  it("acts on the element that has the reference, in a frame too", async () => {
    const { page, calls } = fakePage();
    const driver = new ArmBDriver(page);
    await driver.execute({ kind: "click", target: "e12" });
    await driver.execute({ kind: "click", target: "ref=e12" });
    await driver.execute({ kind: "type", target: "f1e3", text: "42" });
    await driver.execute({ kind: "submit", target: "e4" });
    expect(calls).toEqual(["click aria-ref=e12", "click aria-ref=e12", "fill aria-ref=f1e3", "press aria-ref=e4"]);
  });

  it("refuses a role and name: the first match could be the wrong element", async () => {
    const { page, calls } = fakePage();
    await expect(new ArmBDriver(page).execute({ kind: "click", target: 'link "Pricing"' })).rejects.toThrow(/not an element reference/);
    expect(calls).toEqual([]);
  });

  it("says that a snapshot is empty, instead of sending the agent nothing", async () => {
    expect(await new ArmBDriver(fakePage().page).perceive()).toBe("(empty snapshot)");
  });
});

describe("ArmBDriver in a browser", () => {
  let browser: Awaited<ReturnType<typeof launchBrowser>>;
  let pw: Awaited<ReturnType<typeof chromium.connectOverCDP>>;
  beforeAll(async () => {
    browser = await launchBrowser();
    pw = await chromium.connectOverCDP(`http://127.0.0.1:${browser.port}`);
  }, 30_000);
  afterAll(async () => {
    await pw?.close();
    await browser?.close();
  });
  const open = async (html: string) => {
    const page = await pw.contexts()[0]!.newPage();
    const driver = new ArmBDriver(page as unknown as LivePage);
    return { page, driver, yaml: await driver.start(`data:text/html,${encodeURIComponent(html)}`) };
  };
  const ref = (yaml: string, line: RegExp, nth = 0): string =>
    /\[ref=(\w+)\]/.exec(yaml.split("\n").filter((l) => line.test(l))[nth]!)![1]!;

  it("reaches the second of two links with the same name, and one inside a frame", async () => {
    const { page, driver, yaml } = await open(
      `<a href="#" aria-label="Category" onclick="document.title='computers'">Computers</a>
       <a href="#" aria-label="Category" onclick="document.title='phones'">Phones</a>
       <iframe srcdoc="<button onclick='this.textContent=1'>In frame</button>"></iframe>`,
    );
    await driver.execute({ kind: "click", target: ref(yaml, /link "Category"/, 1) });
    expect(await page.title()).toBe("phones");
    await driver.execute({ kind: "click", target: ref(await driver.perceive(), /button "In frame"/) });
    expect(await driver.perceive()).toContain('button "1"');
    await page.close();
  }, 30_000);

  it("chooses an option of a native dropdown by its text", async () => {
    const { page, driver, yaml } = await open(`<select aria-label="Size"><option>Small<option>Large</select>`);
    await driver.execute({ kind: "type", target: ref(yaml, /combobox "Size"/), text: "Large" });
    expect(await page.locator("select").inputValue()).toBe("Large");
    await driver.perceive();
    await expect(driver.execute({ kind: "type", target: "e1", text: "x" })).rejects.toThrow(/not an <input>/);
    await page.close();
  }, 30_000);

  it("counts the page without references as well, which is shorter", async () => {
    const { page, driver, yaml } = await open("<ul>" + "<li><a href=x>Link</a></li>".repeat(20) + "</ul>");
    const plain = driver.plainTokens()!;
    expect(plain).toBeGreaterThan(50);
    expect(plain).toBeLessThan(measureTokens(yaml, "o200k_base"));
    await page.close();
  }, 30_000);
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
