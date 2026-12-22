import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { launchBrowser, type LaunchedBrowser } from "../src/launch-browser.js";
import { OptionError, ReflectSession } from "../src/session.js";
import { refFor } from "./fake-transport.js";

/**
 * Native dropdowns against a real browser: whether a <select> changes is DOM
 * behaviour, so a fake transport could not catch a regression here.
 */
const PAGE = `data:text/html,${encodeURIComponent(`<!doctype html><title>t</title>
<label>Search <input id="q"></label>
<label>Status <select id="s"><option value="">All</option><option value="p">Paid</option>
<option value="r">Refunded</option><option value="x" disabled>Archived</option></select></label>
<label>Tags <select id="m" multiple><option>Red</option><option>Blue</option></select></label>
<script>window.log=[];for(const t of ["input","change"])document.addEventListener(t,e=>log.push(t+":"+e.target.id+"="+e.target.value))</script>`)}`;

describe("act on a native <select>", () => {
  let browser: LaunchedBrowser;
  let cdp: Awaited<ReturnType<typeof connectCDP>>;
  let session: ReflectSession;
  const page = async (expression: string) =>
    (await cdp.transport.send<{ result: { value: unknown } }>("Runtime.evaluate", { expression, returnByValue: true }))
      .result.value;
  const open = async () => (await session.snapshot({ url: PAGE })).ir;

  beforeAll(async () => {
    browser = await launchBrowser();
    cdp = await connectCDP({ host: "localhost", port: browser.port });
    session = new ReflectSession(cdp.transport);
  }, 60_000);
  afterAll(async () => {
    await cdp?.close();
    await browser?.close();
  });

  it("type picks by label, fires input then change, and leaves the last text field alone", async () => {
    const ir = await open();
    await session.act(refFor(ir, 'inp "Search"'), "type", "ada");
    await page("log.length=0");
    await session.act(refFor(ir, 'sel "Status"'), "type", "refunded");
    expect(await page("[s.value,q.value]")).toEqual(["r", "ada"]);
    // (leaving the edited Search box also fires its own change event)
    expect(await page("log.filter(e=>e.includes(':s='))")).toEqual(["input:s=r", "change:s=r"]);
    expect((await session.snapshot()).ir).toContain('sel "Status": Refunded');
  });

  it("type also accepts the option's value", async () => {
    await session.act(refFor(await open(), 'sel "Status"'), "type", "p");
    expect(await page("s.value")).toBe("p");
  });

  it("click on an option selects it; picking it again fires nothing", async () => {
    const id = refFor(await open(), 'option "Paid"');
    await session.act(id, "click");
    expect(await page("s.value")).toBe("p");
    await page("log.length=0");
    await session.act(id, "click");
    expect(await page("log")).toEqual([]);
  });

  it("refuses a missing or disabled option without changing the page", async () => {
    const ir = await open();
    const status = refFor(ir, 'sel "Status"');
    await expect(session.act(status, "type", "Nope")).rejects.toBeInstanceOf(OptionError);
    await expect(session.act(status, "type", "Archived")).rejects.toThrow(/disabled/);
    expect(await page("[s.value,q.value,log.length]")).toEqual(["", "", 0]);
  });

  it("click toggles options of a multiple select", async () => {
    const ir = await open();
    await session.act(refFor(ir, '"Red"'), "click");
    await session.act(refFor(ir, '"Blue"'), "click");
    expect(await page("[...m.selectedOptions].map(o=>o.value)")).toEqual(["Red", "Blue"]);
    await session.act(refFor(ir, '"Red"'), "click");
    expect(await page("[...m.selectedOptions].map(o=>o.value)")).toEqual(["Blue"]);
  });

  it("ordinary clicks and typing still work", async () => {
    await session.act(refFor(await open(), 'inp "Search"'), "type", "hello");
    expect(await page("q.value")).toBe("hello");
  });
});
