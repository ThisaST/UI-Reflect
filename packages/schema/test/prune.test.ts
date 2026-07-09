import { describe, it, expect } from "vitest";
import { prune, DEDUP_THRESHOLD, DEDUP_KEEP } from "../src/prune.js";
import type { UINode, UITree } from "../src/types.js";

const tree = (nodes: UINode[], root = "root"): UITree => ({ v: 1, root, nodes });

describe("prune — wrapper collapse (rule 2)", () => {
  it("collapses a nameless generic wrapper and reparents its child", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["w"] },
      { id: "w", role: "generic", ch: ["btn"] },
      { id: "btn", role: "btn", name: "Go", aff: ["c"] },
    ]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "w")).toBeUndefined();
    expect(out.nodes.find((n) => n.id === "root")!.ch).toEqual(["btn"]);
  });

  it("collapses recursively through nested wrappers", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["w1"] },
      { id: "w1", role: "generic", ch: ["w2"] },
      { id: "w2", role: "none", ch: ["btn"] },
      { id: "btn", role: "btn", name: "Go", aff: ["c"] },
    ]);
    const out = prune(t);
    expect(out.nodes.map((n) => n.id).sort()).toEqual(["btn", "root"]);
    expect(out.nodes.find((n) => n.id === "root")!.ch).toEqual(["btn"]);
  });

  it("keeps a nameless group that has affordances or state", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["g"] },
      { id: "g", role: "grp", aff: ["c"], ch: ["x"] },
      { id: "x", role: "txt", name: "hi" },
    ]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "g")).toBeDefined();
  });

  it("never collapses the root", () => {
    const t = tree([
      { id: "root", role: "generic", ch: ["a"] },
      { id: "a", role: "txt", name: "hi" },
    ]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "root")).toBeDefined();
  });
});

describe("prune — invisible drop (rule 3)", () => {
  it("drops a zero-area node", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["hidden", "keep"] },
      { id: "hidden", role: "txt", name: "ghost", bbox: [0, 0, 0, 20] },
      { id: "keep", role: "txt", name: "real", bbox: [0, 0, 100, 20] },
    ]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "hidden")).toBeUndefined();
    expect(out.nodes.find((n) => n.id === "keep")).toBeDefined();
  });

  it("KEEPS a zero-area input that holds form state (omission rule 3)", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["h"] },
      { id: "h", role: "inp", name: "token", bbox: [0, 0, 0, 0], state: { val: "abc" }, aff: ["t"] },
    ]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "h")).toBeDefined();
  });
});

describe("prune — sibling dedup (rule 4)", () => {
  it("collapses a run of >10 identical items to first 3 + sentinel", () => {
    const items: UINode[] = [];
    const ch: string[] = [];
    for (let i = 0; i < 47; i++) {
      const id = `it${i}`;
      ch.push(id);
      items.push({ id, role: "itm", name: "Row", aff: ["c"] });
    }
    const t = tree([{ id: "root", role: "lst", ch }, ...items]);
    const out = prune(t);
    const rootCh = out.nodes.find((n) => n.id === "root")!.ch!;
    // 3 kept + 1 sentinel
    expect(rootCh.length).toBe(DEDUP_KEEP + 1);
    const sentinel = out.nodes.find((n) => n.id === rootCh[rootCh.length - 1]);
    expect(sentinel!.name).toBe(`…×${47 - DEDUP_KEEP} more`);
  });

  it("does not dedup when at or below the threshold", () => {
    const items: UINode[] = [];
    const ch: string[] = [];
    for (let i = 0; i < DEDUP_THRESHOLD; i++) {
      const id = `it${i}`;
      ch.push(id);
      items.push({ id, role: "itm", name: "Row", aff: ["c"] });
    }
    const t = tree([{ id: "root", role: "lst", ch }, ...items]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "root")!.ch!.length).toBe(DEDUP_THRESHOLD);
  });

  it("does not merge siblings with different shapes", () => {
    const ch: string[] = [];
    const items: UINode[] = [];
    for (let i = 0; i < 20; i++) {
      const id = `it${i}`;
      ch.push(id);
      // alternate names so no run exceeds the threshold
      items.push({ id, role: "itm", name: i % 2 ? "A" : "B", aff: ["c"] });
    }
    const t = tree([{ id: "root", role: "lst", ch }, ...items]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "root")!.ch!.length).toBe(20);
  });
});

describe("prune — label-echo drop (rule 7)", () => {
  it("drops a txt leaf that echoes a sibling control's name, then collapses the label wrapper", () => {
    // <label>Email <input></label> → LabelText(txt) > [ txt "Email", inp "Email" ]
    const t = tree([
      { id: "root", role: "frm", ch: ["label"] },
      { id: "label", role: "txt", ch: ["lt", "inp"] }, // nameless label wrapper
      { id: "lt", role: "txt", name: "Email" },
      { id: "inp", role: "inp", name: "Email", aff: ["t", "c"] },
    ]);
    const out = prune(t);
    // the echoing static text is gone
    expect(out.nodes.find((n) => n.id === "lt")).toBeUndefined();
    // the now-only-child label wrapper collapsed too; the input reparents to root
    expect(out.nodes.find((n) => n.id === "label")).toBeUndefined();
    expect(out.nodes.find((n) => n.id === "root")!.ch).toEqual(["inp"]);
    expect(out.nodes.find((n) => n.id === "inp")!.name).toBe("Email");
  });

  it("keeps standalone text that does not match any sibling control", () => {
    const t = tree([
      { id: "root", role: "frm", ch: ["hint", "inp"] },
      { id: "hint", role: "txt", name: "We never share your email" },
      { id: "inp", role: "inp", name: "Email", aff: ["t", "c"] },
    ]);
    const out = prune(t);
    expect(out.nodes.find((n) => n.id === "hint")).toBeDefined();
  });

  it("does not drop a matching text when the sibling is not actionable", () => {
    const t = tree([
      { id: "root", role: "grp", ch: ["a", "b"] },
      { id: "a", role: "txt", name: "Total" },
      { id: "b", role: "txt", name: "Total" }, // both plain text — no control
    ]);
    const out = prune(t);
    expect(out.nodes.filter((n) => n.name === "Total").length).toBe(2);
  });
});

describe("prune — text clamp (rule 5)", () => {
  it("truncates overlong names", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["a"] },
      { id: "a", role: "hdg", name: "z".repeat(200) },
    ]);
    const out = prune(t);
    const a = out.nodes.find((n) => n.id === "a")!;
    expect(a.name!.length).toBe(80);
  });
});
