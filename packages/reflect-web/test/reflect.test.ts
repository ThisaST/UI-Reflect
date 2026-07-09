import { describe, it, expect, vi } from "vitest";
import { reflectAXTree } from "../src/reflect.js";
import type { AXNode, AXTreeResult, PxBox, Viewport } from "../src/transport.js";

// ---- tiny AX-node builders -------------------------------------------------

let nid = 0;
function ax(
  role: string,
  opts: {
    name?: string;
    value?: string;
    children?: AXNode[];
    props?: Array<[string, unknown]>;
    backendId?: number;
    ignored?: boolean;
  } = {},
): AXNode {
  const id = String(++nid);
  return {
    nodeId: id,
    ignored: opts.ignored,
    role: { type: "role", value: role },
    name: opts.name !== undefined ? { type: "computedString", value: opts.name } : undefined,
    value: opts.value !== undefined ? { type: "string", value: opts.value } : undefined,
    properties: opts.props?.map(([name, value]) => ({ name, value: { type: "x", value } })),
    childIds: (opts.children ?? []).map((c) => c.nodeId),
    backendDOMNodeId: opts.backendId,
  };
}

/** Assemble builder nodes into the flat getFullAXTree node list. */
function flatten(...all: AXNode[]): AXTreeResult {
  return { nodes: all };
}

describe("reflectAXTree — basic mapping", () => {
  it("maps roles to short codes, names, and affordances", () => {
    nid = 0;
    const h = ax("heading", { name: "Hello", backendId: 2 });
    const lnk = ax("link", { name: "Docs", backendId: 3, props: [["focusable", true]] });
    const txt = ax("StaticText", { name: "Body text.", backendId: 4 });
    const root = ax("RootWebArea", { name: "Test", backendId: 1, children: [h, lnk, txt] });

    const { tree: t, backendIds } = reflectAXTree(flatten(root, h, lnk, txt));

    const byId = new Map(t.nodes.map((n) => [n.id, n]));
    expect(byId.get("root")!.role).toBe("doc");
    expect(byId.get("root")!.name).toBe("Test");
    const roles = t.nodes.map((n) => n.role);
    expect(roles).toContain("hdg");
    expect(roles).toContain("lnk");
    expect(roles).toContain("txt");
    const link = t.nodes.find((n) => n.role === "lnk")!;
    expect(link.aff).toEqual(["c"]);
    const text = t.nodes.find((n) => n.role === "txt")!;
    expect(text.aff).toBeUndefined();
    // resolution map points ids back to backend node ids
    expect(backendIds.get("root")).toBe(1);
  });

  it("extracts state: checked, disabled, value", () => {
    nid = 0;
    const chk = ax("checkbox", { name: "Agree", props: [["checked", true]], backendId: 2 });
    const inp = ax("textbox", { name: "Email", value: "a@b.com", backendId: 3 });
    const btn = ax("button", { name: "Go", props: [["disabled", true]], backendId: 4 });
    const root = ax("RootWebArea", { name: "F", backendId: 1, children: [chk, inp, btn] });

    const { tree: t } = reflectAXTree(flatten(root, chk, inp, btn));
    const c = t.nodes.find((n) => n.role === "chk")!;
    expect(c.state?.chk).toBe(true);
    const i = t.nodes.find((n) => n.role === "inp")!;
    expect(i.state?.val).toBe("a@b.com");
    expect(i.aff).toContain("t");
    const b = t.nodes.find((n) => n.role === "btn")!;
    expect(b.state?.dis).toBe(true);
  });
});

describe("reflectAXTree — pruning / skipping", () => {
  it("skips a11y-ignored nodes but keeps their children", () => {
    nid = 0;
    const real = ax("button", { name: "Deep", backendId: 3 });
    const ignored = ax("generic", { ignored: true, backendId: 2, children: [real] });
    const root = ax("RootWebArea", { name: "R", backendId: 1, children: [ignored] });

    const { tree: t } = reflectAXTree(flatten(root, ignored, real));
    expect(t.nodes.find((n) => n.name === "Deep")).toBeDefined();
    // the ignored generic wrapper is gone
    expect(t.nodes.every((n) => n.role !== "generic")).toBe(true);
  });

  it("dedups a run of >10 identical siblings into a sentinel", () => {
    nid = 0;
    const items = Array.from({ length: 15 }, (_, i) => ax("listitem", { name: "Item", backendId: 100 + i }));
    const list = ax("list", { name: "Items", backendId: 2, children: items });
    const root = ax("RootWebArea", { name: "L", backendId: 1, children: [list] });

    const { tree: t } = reflectAXTree(flatten(root, list, ...items));
    const listNode = t.nodes.find((n) => n.role === "lst")!;
    expect(listNode.ch!.length).toBe(4); // 3 kept + sentinel
    const last = t.nodes.find((n) => n.id === listNode.ch![3]);
    expect(last!.name).toMatch(/×\d+ more/);
  });

  it("annotates a virtualized list from setsize", () => {
    nid = 0;
    const items = ["A", "B", "C", "D", "E"].map((n, i) => ax("listitem", { name: n, backendId: 200 + i }));
    const list = ax("list", { name: "Feed", backendId: 2, props: [["setsize", 240]], children: items });
    const root = ax("RootWebArea", { name: "V", backendId: 1, children: [list] });

    const { tree: t } = reflectAXTree(flatten(root, list, ...items));
    const listNode = t.nodes.find((n) => n.role === "lst")!;
    expect(listNode.name).toContain("virtualized");
    expect(listNode.name).toContain("5 of 240");
  });
});

describe("reflectAXTree — edge cases", () => {
  it("emits an opaque node for canvas and fires the vision hook", () => {
    nid = 0;
    const canvas = ax("canvas", { name: "", backendId: 2 });
    const root = ax("RootWebArea", { name: "C", backendId: 1, children: [canvas] });
    const onOpaqueRegion = vi.fn();

    const { tree: t } = reflectAXTree(flatten(root, canvas), { onOpaqueRegion });
    const img = t.nodes.find((n) => n.role === "img")!;
    expect(img.name).toBe("canvas");
    expect(img.aff).toEqual(["c"]);
    expect(onOpaqueRegion).toHaveBeenCalledWith(2, undefined);
  });

  it("keeps an aria-hidden input that holds form state", () => {
    nid = 0;
    const hidden = ax("textbox", { name: "csrf", value: "tok123", props: [["hidden", true]], backendId: 2 });
    const root = ax("RootWebArea", { name: "H", backendId: 1, children: [hidden] });

    const { tree: t } = reflectAXTree(flatten(root, hidden));
    const inp = t.nodes.find((n) => n.role === "inp");
    expect(inp?.state?.val).toBe("tok123");
  });

  it("drops an aria-hidden node with no state", () => {
    nid = 0;
    const hidden = ax("StaticText", { name: "ghost", props: [["hidden", true]], backendId: 2 });
    const keep = ax("StaticText", { name: "real", backendId: 3 });
    const root = ax("RootWebArea", { name: "H2", backendId: 1, children: [hidden, keep] });

    const { tree: t } = reflectAXTree(flatten(root, hidden, keep));
    expect(t.nodes.find((n) => n.name === "ghost")).toBeUndefined();
    expect(t.nodes.find((n) => n.name === "real")).toBeDefined();
  });

  it("spatial mode adds bbox and marks off-viewport actionable nodes", () => {
    nid = 0;
    const near = ax("button", { name: "Visible", backendId: 2 });
    const far = ax("button", { name: "BelowFold", backendId: 3 });
    const root = ax("RootWebArea", { name: "S", backendId: 1, children: [near, far] });

    const vp: Viewport = { width: 1000, height: 800, scrollX: 0, scrollY: 0 };
    const geometry = new Map<number, PxBox>([
      [1, { x: 0, y: 0, w: 1000, h: 2000 }],
      [2, { x: 100, y: 100, w: 200, h: 40 }],
      [3, { x: 100, y: 1500, w: 200, h: 40 }], // below the 800px fold
    ]);

    const { tree: t } = reflectAXTree(flatten(root, near, far), { spatial: true, geometry, viewport: vp });
    const nearN = t.nodes.find((n) => n.name === "Visible")!;
    const farN = t.nodes.find((n) => n.name === "BelowFold")!;
    expect(nearN.bbox).toEqual([100, 125, 200, 50]);
    expect(nearN.off).toBeUndefined();
    expect(farN.off).toBe(1);
  });

  it("drops InlineTextBox + LineBreak fragments and StaticText that echoes its parent", () => {
    nid = 0;
    // heading "Docs" → StaticText "Docs" → InlineTextBox "Docs" + a LineBreak
    const brk = ax("LineBreak", { name: "\n", backendId: 5 });
    const inline = ax("InlineTextBox", { name: "Docs", backendId: 4 });
    const stat = ax("StaticText", { name: "Docs", backendId: 3, children: [inline, brk] });
    const hdg = ax("heading", { name: "Docs", backendId: 2, children: [stat] });
    const root = ax("RootWebArea", { name: "Page", backendId: 1, children: [hdg] });

    const { tree: t } = reflectAXTree(flatten(root, hdg, stat, inline, brk));
    // Only root + the heading survive; the redundant text layers collapse away.
    expect(t.nodes.map((n) => n.role).sort()).toEqual(["doc", "hdg"]);
    expect(t.nodes.find((n) => n.role === "hdg")!.name).toBe("Docs");
    expect(t.nodes.some((n) => n.name === "\n")).toBe(false);
  });

  it("drops an echo StaticText through an ignored wrapper (parentName threads to grandparent)", () => {
    nid = 0;
    // link "More" → <ignored generic> → StaticText "More": the echo must be
    // compared against the link (effective parent), not the dropped wrapper.
    const stat = ax("StaticText", { name: "More", backendId: 4 });
    const wrap = ax("generic", { ignored: true, backendId: 3, children: [stat] });
    const link = ax("link", { name: "More", backendId: 2, children: [wrap] });
    const root = ax("RootWebArea", { name: "P", backendId: 1, children: [link] });

    const { tree: t } = reflectAXTree(flatten(root, wrap, stat, link));
    expect(t.nodes.map((n) => n.role).sort()).toEqual(["doc", "lnk"]);
    // the link keeps its name; the echoing StaticText is gone
    expect(t.nodes.find((n) => n.role === "lnk")!.name).toBe("More");
  });

  it("keeps StaticText that adds text the parent lacks", () => {
    nid = 0;
    const stat = ax("StaticText", { name: "extra detail", backendId: 3 });
    const grp = ax("group", { name: "Card", backendId: 2, children: [stat] });
    const root = ax("RootWebArea", { name: "P", backendId: 1, children: [grp] });

    const { tree: t } = reflectAXTree(flatten(root, grp, stat));
    expect(t.nodes.find((n) => n.name === "extra detail")).toBeDefined();
  });

  it("keeps visible text when the parent's name is an aria-label override", () => {
    nid = 0;
    // button labelled "Close" over a visible "✕" glyph: the two differ, so the
    // StaticText is not an echo and must survive.
    const stat = ax("StaticText", { name: "✕", backendId: 3 });
    const btn = ax("button", { name: "Close", backendId: 2, children: [stat] });
    const root = ax("RootWebArea", { name: "P", backendId: 1, children: [btn] });

    const { tree: t } = reflectAXTree(flatten(root, btn, stat));
    expect(t.nodes.find((n) => n.name === "✕")).toBeDefined();
    expect(t.nodes.find((n) => n.role === "btn")!.name).toBe("Close");
  });

  it("collapses a <label> that echoes its input's name (LabelText → txt → gone)", () => {
    nid = 0;
    // <label>Email <input></label> AX shape: LabelText > [StaticText "Email", textbox "Email"]
    const labelText = ax("StaticText", { name: "Email", backendId: 4 });
    const input = ax("textbox", { name: "Email", backendId: 5, props: [["focusable", true]] });
    const label = ax("LabelText", { backendId: 3, children: [labelText, input] });
    const form = ax("form", { backendId: 2, children: [label] });
    const root = ax("RootWebArea", { name: "Signup", backendId: 1, children: [form] });

    const { tree: t } = reflectAXTree(flatten(root, form, label, labelText, input));
    // the redundant "Email" static text and the LabelText wrapper are gone
    expect(t.nodes.filter((n) => n.role === "txt").length).toBe(0);
    expect(t.nodes.some((n) => n.role === "LabelText")).toBe(false);
    // the input survives with its name, reparented under the form
    const inp = t.nodes.find((n) => n.role === "inp")!;
    expect(inp.name).toBe("Email");
    const frm = t.nodes.find((n) => n.role === "frm")!;
    expect(frm.ch).toContain(inp.id);
  });

  it("default mode omits bbox entirely (lighter than ARIA)", () => {
    nid = 0;
    const btn = ax("button", { name: "X", backendId: 2 });
    const root = ax("RootWebArea", { name: "D", backendId: 1, children: [btn] });
    const { tree: t } = reflectAXTree(flatten(root, btn));
    expect(t.nodes.every((n) => n.bbox === undefined)).toBe(true);
  });
});
