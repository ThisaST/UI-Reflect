import { describe, it, expect } from "vitest";
import { ReflectSession, UnknownElementError } from "../src/session.js";
import { FakeTransport, categoryTree, node, refFor, shopTreeA } from "./fake-transport.js";

/** shopTreeA with a new button inserted ahead of everything. */
const withPromo = () => ({
  nodes: [
    node("1", "RootWebArea", { name: "Shop", backendDOMNodeId: 1, childIds: ["9", "2", "3"] }),
    node("9", "button", { name: "Promo", backendDOMNodeId: 9 }),
    ...shopTreeA().nodes.slice(1),
  ],
});
const lastActedOn = (t: FakeTransport) =>
  t.sent.filter((s) => s.method === "DOM.resolveNode").at(-1)?.params?.backendNodeId;

describe("ids an agent already holds", () => {
  it("still hit the same element after something is inserted above it", async () => {
    // Regression: ids were positional, so the insertion moved Buy's id onto
    // Promo and act() clicked the wrong button without complaint.
    const t = new FakeTransport();
    t.axTree = shopTreeA();
    const session = new ReflectSession(t);
    const first = await session.snapshot();
    const buy = refFor(first.ir, "Buy");

    t.axTree = withPromo();
    await session.diff(first.v);
    await session.act(buy, "click");
    expect(lastActedOn(t)).toBe(2);
  });

  it("are refused once the element is gone, not passed to its replacement", async () => {
    const t = new FakeTransport();
    t.axTree = withPromo();
    const session = new ReflectSession(t);
    const promo = refFor((await session.snapshot()).ir, "Promo");
    t.axTree = shopTreeA();
    await session.snapshot();
    await expect(session.act(promo, "click")).rejects.toBeInstanceOf(UnknownElementError);
  });

  it("survive an aborted load, which leaves the page and its expanded lists alone", async () => {
    const t = new FakeTransport();
    t.axTree = categoryTree();
    const session = new ReflectSession(t);
    await session.act(refFor((await session.snapshot()).ir, "more"), "click");
    const before = await session.snapshot();
    const link = refFor(before.ir, "Category 19");

    t.navigateError = "net::ERR_ABORTED";
    await expect(session.snapshot({ url: "https://books.example/export" })).rejects.toThrow("ERR_ABORTED");

    await session.act(link, "click");
    expect(lastActedOn(t)).toBe(219);
    // No version was spent on the failed load, and nothing was folded again.
    const after = await session.diff(before.v);
    expect(after.reset).toBeUndefined();
    expect(after.v).toBe(before.v + 1);
    expect((await session.snapshot()).ir).toBe(before.ir);
  });

  it("are refused on the next page, even if it looks the same", async () => {
    const t = new FakeTransport();
    t.axTree = shopTreeA();
    const session = new ReflectSession(t);
    const buy = refFor((await session.snapshot()).ir, "Buy");
    t.emit("Page.frameNavigated", { frame: { id: "main" } });
    const next = await session.snapshot();
    expect(refFor(next.ir, "Buy")).not.toBe(buy);
    await expect(session.act(buy, "click")).rejects.toBeInstanceOf(UnknownElementError);
  });
});
