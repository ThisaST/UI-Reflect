import { LOCATE } from "../src/in-page.js";
import { describe, it, expect } from "vitest";
import { type UIDiff } from "@ui-reflect/schema";
import { ReflectSession, UnknownElementError } from "../src/session.js";
import { withTimeouts } from "../src/page-driver.js";
import { SnapshotStore } from "../src/snapshot-store.js";
import { buildServer } from "../src/server.js";
import { categoryTree, FakeTransport, refFor, shopTreeA, shopTreeB } from "./fake-transport.js";

function newSession(): { session: ReflectSession; t: FakeTransport } {
  const t = new FakeTransport();
  t.axTree = shopTreeA();
  return { session: new ReflectSession(t), t };
}

describe("commands to a frame", () => {
  it("fail at once when the frame is removed, and do not count against the page", async () => {
    const heard: ((p: unknown) => void)[] = [];
    const late: string[] = [];
    const t = withTimeouts({ on: (_m, h) => (heard.push(h), () => {}), send: () => new Promise(() => {}) }, 300, (m, sid) => void late.push(`${m} ${sid}`));
    const inFrame = t.send("A", {}, "s1");
    const inOther = t.send("B", {}, "s2");
    heard.forEach((h) => h({ sessionId: "s1" }));
    await expect(inFrame).rejects.toThrow("the frame was removed");
    await expect(inOther).rejects.toThrow("a frame in the page has not answered");
    expect(late).toEqual(["B s2"]);
  });
});

describe("get_ui_snapshot", () => {
  it("wraps a compact text IR in the untrusted envelope with #id handles", async () => {
    const { session } = newSession();
    const env = await session.snapshot();
    expect(env.trust).toBe("untrusted-page-content");
    expect(env.v).toBe(1);
    expect(env.fmt).toBe("text");
    // text format: one node per line, actionable nodes carry a #id handle
    expect(env.ir).toContain('btn "Buy"');
    expect(env.ir).toMatch(/btn "Buy" #\S+/);
    // no JSON structural noise, no bbox
    expect(env.ir).not.toContain('"id":');
    expect(env.ir).not.toContain('"bbox"');
  });

  it("increments the version on each snapshot", async () => {
    const { session } = newSession();
    expect((await session.snapshot()).v).toBe(1);
    expect((await session.snapshot()).v).toBe(2);
  });
});

describe("render (non-capturing re-serialization)", () => {
  it("returns undefined before anything has been captured", () => {
    const { session } = newSession();
    expect(session.render()).toBeUndefined();
  });

  it("re-serializes the stored snapshot WITHOUT bumping the version", async () => {
    const { session } = newSession();
    const snap = await session.snapshot();
    expect(snap.v).toBe(1);
    session.render();
    session.render({ text: "outline" });
    // The whole point: looking again is free. A capture here would evict the
    // diff baseline and silently turn the next diff into a full reset.
    expect((await session.snapshot()).v).toBe(2);
  });

  it("honours the prose mode and keeps #id handles addressable", async () => {
    const { session } = newSession();
    await session.snapshot();
    for (const text of ["full", "bare", "outline"] as const) {
      expect(session.render({ text })).toMatch(/btn "Buy" #\S+/);
    }
  });

  it("renders the SAME page state the last capture saw", async () => {
    const { session, t } = newSession();
    const captured = (await session.snapshot()).ir;
    t.axTree = shopTreeB(); // page changed, but we have not re-captured
    expect(session.render({ text: "full" })).toBe(captured);
  });
});

describe("get_ui_diff", () => {
  it("returns only changed + added nodes since a version", async () => {
    const { session, t } = newSession();
    await session.snapshot(); // v1: tree A
    t.axTree = shopTreeB(); // page changed
    const env = await session.diff(1); // captures v2, diffs from v1

    expect(env.trust).toBe("untrusted-page-content");
    expect(env.reset).toBeUndefined();
    const diff = JSON.parse(env.diff) as UIDiff;
    // button relabeled → a ch entry
    expect(diff.ch?.some((c) => c.name === "Buy now")).toBe(true);
    // Cart link added
    expect(diff.add?.some((n) => n.name === "Cart")).toBe(true);
    expect(diff.rm ?? []).toHaveLength(0);
  });

  it("resets across a main-frame navigation", async () => {
    const { session, t } = newSession();
    await session.snapshot(); // v1
    t.emit("Page.frameNavigated", { frame: { id: "main" } }); // no parentId = main frame
    const env = await session.diff(1);
    expect(env.reset).toBe(true);
    const diff = JSON.parse(env.diff) as UIDiff;
    expect(diff.reset).toBe(true);
    expect((diff.add ?? []).length).toBeGreaterThan(0); // full snapshot payload
  });

  it("does NOT reset for a subframe navigation", async () => {
    const { session, t } = newSession();
    await session.snapshot();
    t.emit("Page.frameNavigated", { frame: { id: "sub", parentId: "main" } });
    t.axTree = shopTreeB();
    const env = await session.diff(1);
    expect(env.reset).toBeUndefined();
  });
});

describe("diff baseline durability (regression)", () => {
  it("does NOT reset just because the caller perceived a few extra times", async () => {
    // Regression: the store retained only 3 snapshots, so a client that looked
    // at the page a couple of extra times between diffs had its baseline
    // evicted and silently received a full re-read — precisely the cost
    // get_ui_diff exists to avoid.
    const { session } = newSession();
    const base = (await session.snapshot()).v;
    for (let i = 0; i < 4; i++) await session.snapshot();
    const d = await session.diff(base);
    expect(d.reset).toBeUndefined();
    expect(d.resetReason).toBeUndefined();
  });

  it("reports WHY it reset so a caller can tell normal from wasteful", async () => {
    const store = new SnapshotStore(3);
    const t = (n: number) => ({ v: 0, root: "root", nodes: [{ id: "root", role: "doc", name: `s${n}` }] });
    const v1 = store.record(t(1), new Map());
    for (let i = 2; i <= 5; i++) store.record(t(i), new Map());
    const evicted = store.diffFrom(v1);
    expect(evicted.reset).toBe(true);
    expect(evicted.reason).toBe("evicted");

    const store2 = new SnapshotStore();
    const a = store2.record(t(1), new Map());
    store2.markNavigated();
    store2.record(t(2), new Map());
    const navigated = store2.diffFrom(a);
    expect(navigated.reset).toBe(true);
    expect(navigated.reason).toBe("navigated");

    // A version that never existed is a caller error, not an eviction.
    expect(store2.diffFrom(9999).reason).toBe("unknown-version");
  });

  it("surfaces a navigation reset through the session envelope", async () => {
    const { session, t } = newSession();
    const base = (await session.snapshot()).v;
    t.emit("Page.frameNavigated", { frame: { id: "main" } });
    const d = await session.diff(base);
    expect(d.reset).toBe(true);
    expect(d.resetReason).toBe("navigated");
  });

  it("rejects a retention cap too small to diff at all", () => {
    expect(() => new SnapshotStore(1)).toThrow(/keep must be an integer >= 2/);
    expect(() => new SnapshotStore(2.5)).toThrow(/keep must be an integer >= 2/);
  });
});

describe("describe_element", () => {
  it("returns full node detail + outerHTML for a known id", async () => {
    const { session } = newSession();
    const snap = await session.snapshot();
    const btnId = refFor(snap.ir, 'btn "Buy"');

    const d = await session.describe(btnId);
    expect(d.trust).toBe("untrusted-page-content");
    expect(d.node.name).toBe("Buy");
    expect(d.outerHTML).toContain("<button");
  });

  it("rejects an unknown id", async () => {
    const { session } = newSession();
    await session.snapshot();
    await expect(session.describe("nope99")).rejects.toBeInstanceOf(UnknownElementError);
  });
});

describe("act (security: id-gated, no blind clicks)", () => {
  it("refuses an id absent from the current snapshot", async () => {
    const { session } = newSession();
    await session.snapshot();
    await expect(session.act("ghost", "click")).rejects.toBeInstanceOf(UnknownElementError);
  });

  it("clicks a known id only where the browser says that element is on top", async () => {
    const { session, t } = newSession();
    const snap = await session.snapshot();
    const btnId = refFor(snap.ir, 'btn "Buy"');

    const res = await session.act(btnId, "click");
    expect(res.ok).toBe(true);
    // Never a blind coordinate click: the live node is resolved and hit-tested
    // first, and the press goes to the point that test returned.
    const methods = t.methodsSent();
    const press = t.sent.findIndex((s) => s.method === "Input.dispatchMouseEvent" && s.params?.type === "mousePressed");
    expect(methods.indexOf("DOM.resolveNode")).toBeLessThan(press);
    expect(t.sent.findIndex((s) => s.params?.functionDeclaration === LOCATE)).toBeLessThan(press);
    expect(t.sent[press]!.params).toMatchObject({ x: 50, y: 20, button: "left" });
  });

  it("types into a resolved node via the input pipeline", async () => {
    const { session, t } = newSession();
    const snap = await session.snapshot();
    const anyId = refFor(snap.ir, 'lnk "Home"');
    await session.act(anyId, "type", "hello");
    expect(t.methodsSent()).toContain("Input.insertText");
    const insert = t.sent.find((s) => s.method === "Input.insertText");
    expect(insert?.params?.text).toBe("hello");
  });

  it("submit presses Enter (keyDown+keyUp) on the focused node — no click", async () => {
    const { session, t } = newSession();
    const snap = await session.snapshot();
    const btnId = refFor(snap.ir, 'btn "Buy"');
    await session.act(btnId, "submit");
    const keyEvents = t.sent.filter((s) => s.method === "Input.dispatchKeyEvent");
    expect(keyEvents.map((e) => e.params?.type)).toEqual(["keyDown", "keyUp"]);
    expect(keyEvents.every((e) => e.params?.key === "Enter")).toBe(true);
  });
});

describe("buildServer", () => {
  it("constructs an MCP server without throwing", async () => {
    const { session } = newSession();
    const server = buildServer(session);
    expect(server).toBeTruthy();
  });
});

describe("collapsed lists (`…×N more` sentinels)", () => {
  it("acting on a sentinel expands that list in the next snapshot, without touching the DOM", async () => {
    const t = new FakeTransport();
    t.axTree = categoryTree();
    const session = new ReflectSession(t);

    const first = (await session.snapshot()).ir;
    expect(first).toContain("…×17 more");
    expect(first).not.toContain("Category 19");
    const sentinel = refFor(first, "…×17 more");
    expect(sentinel).toMatch(/~more\d+$/);

    const sentBefore = t.sent.length;
    const res = await session.act(sentinel, "click");
    expect(res).toMatchObject({ ok: true });
    expect(res.expanded).toBeDefined();
    // Expanding is a perception change only: no CDP command was sent.
    expect(t.sent.length).toBe(sentBefore);

    const second = (await session.snapshot()).ir;
    expect(second).toContain("Category 19");
    expect(second).not.toContain("more");
    // And the newly visible links are actionable.
    expect(refFor(second, "Category 19")).toBeTruthy();
  });

  it("forgets expansions after a main-frame navigation", async () => {
    const t = new FakeTransport();
    t.axTree = categoryTree();
    const session = new ReflectSession(t);
    const ir = (await session.snapshot()).ir;
    await session.act(refFor(ir, "…×17 more"), "click");
    t.emit("Page.frameNavigated", { frame: { id: "main" } });
    expect((await session.snapshot()).ir).toContain("…×17 more");
  });

  it("rejects a sentinel id that is not in the current snapshot", async () => {
    const { session } = newSession();
    await session.snapshot();
    await expect(session.act("e9~more0", "click")).rejects.toBeInstanceOf(UnknownElementError);
  });
});
