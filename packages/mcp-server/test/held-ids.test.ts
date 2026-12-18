import { describe, it, expect } from "vitest";
import { ReflectSession, UnknownElementError } from "../src/session.js";
import { FakeTransport, node, refFor, shopTreeA } from "./fake-transport.js";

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
