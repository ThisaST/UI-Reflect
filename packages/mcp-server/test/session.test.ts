import { describe, it, expect } from "vitest";
import { type UIDiff } from "@ui-reflect/schema";
import { ReflectSession, UnknownElementError } from "../src/session.js";
import { buildServer } from "../src/server.js";
import { FakeTransport, refFor, shopTreeA, shopTreeB } from "./fake-transport.js";

function newSession(): { session: ReflectSession; t: FakeTransport } {
  const t = new FakeTransport();
  t.axTree = shopTreeA();
  return { session: new ReflectSession(t), t };
}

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

  it("clicks a known id by resolving a live node (no coordinates)", async () => {
    const { session, t } = newSession();
    const snap = await session.snapshot();
    const btnId = refFor(snap.ir, 'btn "Buy"');

    const res = await session.act(btnId, "click");
    expect(res.ok).toBe(true);
    const methods = t.methodsSent();
    expect(methods).toContain("DOM.resolveNode");
    expect(methods).toContain("Runtime.callFunctionOn");
    // never a blind coordinate click
    expect(methods).not.toContain("Input.dispatchMouseEvent");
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
  it("constructs an MCP server with the four tools without throwing", async () => {
    const { session } = newSession();
    const server = buildServer(session);
    expect(server).toBeTruthy();
  });
});
