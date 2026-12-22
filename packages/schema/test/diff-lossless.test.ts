import { describe, it, expect } from "vitest";
import { applyDiff, computeDiff } from "../src/diff.js";
import { prune } from "../src/prune.js";
import { serialize } from "../src/serialize.js";
import { serializeText } from "../src/serialize-text.js";
import type { UIDiff, UINode, UITree } from "../src/types.js";

const t = (v: number, nodes: UINode[], root = "root"): UITree => ({ v, root, nodes });

/** Apply the diff as a client receives it: after a trip through JSON. */
const overWire = (prev: UITree, next: UITree): { diff: UIDiff; applied: UITree } => {
  const diff = JSON.parse(JSON.stringify(computeDiff(prev, next))) as UIDiff;
  return { diff, applied: applyDiff(prev, diff) };
};

const A: UINode = { id: "a", role: "grp", name: "A", ch: ["x"] };
const B: UINode = { id: "b", role: "grp", name: "B" };
const X: UINode = { id: "x", role: "btn", name: "Foo", aff: ["c"] };
const noCh = ({ ch: _ch, ...n }: UINode): UINode => n;
const base = t(1, [{ id: "root", role: "doc", ch: ["a", "b"] }, A, X, B]);

describe("applyDiff(prev, computeDiff(prev, next)) is next", () => {
  const Z: UINode = { id: "z", role: "btn", name: "New", aff: ["c"] };
  const cases: Array<[string, UITree, UITree]> = [
    ["add at the end", base, t(2, [{ id: "root", role: "doc", ch: ["a", "b", "z"] }, A, X, B, Z])],
    ["add at the front", base, t(2, [{ id: "root", role: "doc", ch: ["z", "a", "b"] }, Z, A, X, B])],
    ["remove", base, t(2, [{ id: "root", role: "doc", ch: ["a"] }, A, X])],
    ["remove the only child", base, t(2, [{ id: "root", role: "doc", ch: ["a", "b"] }, noCh(A), B])],
    ["move to another parent", base, t(2, [{ id: "root", role: "doc", ch: ["a", "b"] }, noCh(A), { ...B, ch: ["x"] }, X])],
    ["reorder", base, t(2, [{ id: "root", role: "doc", ch: ["b", "a"] }, B, A, X])],
    ["wrap everything", base, t(2, [{ id: "root", role: "doc", ch: ["w"] }, { id: "w", role: "generic", ch: ["a", "b"] }, A, X, B])],
    ["replace the root", base, t(2, [{ id: "r2", role: "doc", ch: ["a"] }, A, X], "r2")],
  ];
  for (const [name, prev, next] of cases) {
    it(name, () => {
      const { applied } = overWire(prev, next);
      expect(serialize(applied)).toBe(serialize(next));
      expect(applied.root).toBe(next.root);
    });
  }

  it("survives JSON when a field is CLEARED (unchecked box, emptied name)", () => {
    const prev = t(1, [
      { id: "root", role: "doc", ch: ["c"] },
      { id: "c", role: "chk", name: "Terms", state: { chk: true }, aff: ["c"] },
    ]);
    const next = t(2, [
      { id: "root", role: "doc", ch: ["c"] },
      { id: "c", role: "chk", aff: ["c"] },
    ]);
    const { diff, applied } = overWire(prev, next);
    expect(diff.ch).toEqual([{ id: "c", name: null, state: null }]);
    expect(serialize(applied)).toBe(serialize(next));
  });

  it("reproduces a page whose list folds and unfolds", () => {
    const items = (n: number): UINode[] =>
      Array.from({ length: n }, (_, i) => ({ id: `i${i}`, role: "itm", name: "dup", aff: ["c"] as UINode["aff"] }));
    const page = (n: number) =>
      t(n, [{ id: "root", role: "doc", ch: ["l"] }, { id: "l", role: "lst", ch: items(n).map((i) => i.id) }, ...items(n)]);
    const folded = prune(page(20));
    const open = prune(page(20), { expand: new Set(["l"]) });
    for (const [p, n] of [[folded, open], [open, folded]] as const) {
      expect(serializeText(overWire(p, n).applied, { refs: true })).toBe(serializeText(n, { refs: true }));
    }
  });
});

describe("the diff says only what the client cannot work out", () => {
  it("a pure removal is just `rm`: the client drops the id from child lists", () => {
    const { diff } = overWire(base, t(2, [{ id: "root", role: "doc", ch: ["a"] }, A, X]));
    expect(diff).toEqual({ v: 2, rm: ["b"] });
  });

  it("an insertion does not mention the siblings it pushed along", () => {
    const { diff } = overWire(base, t(2, [{ id: "root", role: "doc", ch: ["z", "a", "b"] }, { id: "z", role: "txt", name: "hi" }, A, X, B]));
    expect(diff.add?.map((n) => n.id)).toEqual(["z"]);
    expect(diff.ch).toEqual([{ id: "root", ch: ["z", "a", "b"] }]);
    expect(diff.rm).toBeUndefined();
  });

  it("never pairs two different ids, however alike: a re-created button is rm+add", () => {
    const prev = t(1, [{ id: "root", role: "doc", ch: ["old"] }, { id: "old", role: "btn", name: "Save", aff: ["c"] }]);
    const next = t(2, [{ id: "root", role: "doc", ch: ["new"] }, { id: "new", role: "btn", name: "Save", aff: ["c"] }]);
    const { diff } = overWire(prev, next);
    expect(diff.rm).toEqual(["old"]);
    expect(diff.add?.map((n) => n.id)).toEqual(["new"]);
  });
});

describe("sentinel ids", () => {
  it("do not change when another list on the page folds", () => {
    const run = (p: string, n: number): UINode[] =>
      Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, role: "itm", name: "dup", aff: ["c"] as UINode["aff"] }));
    const page = (firstLen: number): UITree => {
      const a = run("a", firstLen);
      const b = run("b", 20);
      return t(1, [
        { id: "root", role: "doc", ch: ["la", "lb"] },
        { id: "la", role: "lst", ch: a.map((n) => n.id) },
        ...a,
        { id: "lb", role: "lst", ch: b.map((n) => n.id) },
        ...b,
      ]);
    };
    const lb = (tree: UITree) => prune(tree).nodes.find((n) => n.id === "lb")!.ch;
    expect(lb(page(3))!.some((id) => id.startsWith("lb~more"))).toBe(true);
    expect(lb(page(20))).toEqual(lb(page(3)));
  });
});

describe("pruned trees rebuild byte-for-byte", () => {
  it("a child list emptied by pruning matches what applyDiff rebuilds", () => {
    const prev = prune(t(1, [
      { id: "root", role: "doc", ch: ["card"] },
      { id: "card", role: "grp", name: "Card", ch: ["x"] },
      { id: "x", role: "btn", name: "Buy", aff: ["c"] },
    ]));
    // The button is replaced by an empty wrapper, which pruning collapses.
    const next = prune(t(2, [
      { id: "root", role: "doc", ch: ["card"] },
      { id: "card", role: "grp", name: "Card", ch: ["w"] },
      { id: "w", role: "generic" },
    ]));
    const { applied } = overWire(prev, next);
    expect(applied).toStrictEqual(next);
  });
});
