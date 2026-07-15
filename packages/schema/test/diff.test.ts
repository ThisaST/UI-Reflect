import { describe, it, expect } from "vitest";
import { computeDiff, applyDiff } from "../src/diff.js";
import { serialize } from "../src/serialize.js";
import type { UITree } from "../src/types.js";

const t = (v: number, nodes: UITree["nodes"], root = "root"): UITree => ({ v, root, nodes });

describe("computeDiff / applyDiff", () => {
  it("detects a changed field and round-trips via applyDiff", () => {
    const prev = t(1, [
      { id: "root", role: "doc", ch: ["b"] },
      { id: "b", role: "btn", name: "Submit", aff: ["c"] },
    ]);
    const next = t(2, [
      { id: "root", role: "doc", ch: ["b"] },
      { id: "b", role: "btn", name: "Submitting…", state: { dis: true }, aff: ["c"] },
    ]);
    const diff = computeDiff(prev, next);
    expect(diff.ch).toBeDefined();
    expect(diff.add).toBeUndefined();
    expect(diff.rm).toBeUndefined();

    const applied = applyDiff(prev, diff);
    // The changed node now matches next (compare serialized wire form).
    expect(serialize(applied)).toBe(serialize(next));
  });

  it("detects added and removed nodes", () => {
    const prev = t(1, [
      { id: "root", role: "doc", ch: ["a"] },
      { id: "a", role: "txt", name: "old" },
    ]);
    const next = t(2, [
      { id: "root", role: "doc", ch: ["z"] },
      { id: "z", role: "btn", name: "new", aff: ["c"] },
    ]);
    const diff = computeDiff(prev, next);
    expect(diff.add?.map((n) => n.id)).toContain("z");
    expect(diff.rm).toContain("a");
  });

  it("emits no ch/add/rm for identical trees", () => {
    const tree = t(1, [
      { id: "root", role: "doc", ch: ["a"] },
      { id: "a", role: "txt", name: "same" },
    ]);
    const diff = computeDiff(tree, { ...tree, v: 2 });
    expect(diff.add).toBeUndefined();
    expect(diff.rm).toBeUndefined();
    expect(diff.ch).toBeUndefined();
    expect(diff.v).toBe(2);
  });

  it("prefers rm+add over a wrong match when structurally ambiguous", () => {
    // Two siblings share role+name (ambiguous key). One is removed next turn.
    const prev = t(1, [
      { id: "root", role: "lst", ch: ["x", "y"] },
      { id: "x", role: "itm", name: "dup", aff: ["c"] },
      { id: "y", role: "itm", name: "dup", aff: ["c"] },
    ]);
    const next = t(2, [
      { id: "root", role: "lst", ch: ["x"] },
      { id: "x", role: "itm", name: "dup", aff: ["c"] },
    ]);
    const diff = computeDiff(prev, next);
    // Ambiguous duplicates are treated as rm+add, never a silent mismatch.
    expect((diff.rm ?? []).length + (diff.add ?? []).length).toBeGreaterThan(0);
  });

  it("does NOT churn when a wrapper is injected near the root (content pass)", () => {
    // Real-world case from driving a live site: a `generic` wrapper appears
    // between root and everything, pushing every descendant's path down a level.
    const kids: UITree["nodes"] = [
      { id: "root", role: "doc", ch: ["nav", "main", "foot"] },
      { id: "nav", role: "nav", name: "Primary", ch: ["home", "shop"] },
      { id: "home", role: "lnk", name: "Home", aff: ["c"] },
      { id: "shop", role: "lnk", name: "Shop", aff: ["c"] },
      { id: "main", role: "main", ch: ["hd"] },
      { id: "hd", role: "hdg", name: "Welcome" },
      { id: "foot", role: "grp", name: "Footer", ch: ["priv"] },
      { id: "priv", role: "lnk", name: "Privacy", aff: ["c"] },
    ];
    const prev = t(1, kids);
    // next: identical content, but wrapped in a new generic + a new cookie note.
    const next = t(2, [
      { id: "root", role: "doc", ch: ["wrap"] },
      { id: "wrap", role: "generic", ch: ["nav", "main", "foot", "cookie"] },
      { id: "nav", role: "nav", name: "Primary", ch: ["home", "shop"] },
      { id: "home", role: "lnk", name: "Home", aff: ["c"] },
      { id: "shop", role: "lnk", name: "Shop", aff: ["c"] },
      { id: "main", role: "main", ch: ["hd"] },
      { id: "hd", role: "hdg", name: "Welcome" },
      { id: "foot", role: "grp", name: "Footer", ch: ["priv"] },
      { id: "priv", role: "lnk", name: "Privacy", aff: ["c"] },
      { id: "cookie", role: "btn", name: "Accept All", aff: ["c"] },
    ]);

    const diff = computeDiff(prev, next);
    // Only the genuinely-new nodes are added: the wrapper + the cookie button.
    const addNames = (diff.add ?? []).map((n) => n.name ?? n.role).sort();
    expect(addNames).toEqual(["Accept All", "generic"]);
    // Nothing is removed — every content node was recovered by the content pass.
    expect(diff.rm ?? []).toEqual([]);
    // The named content nodes are neither added nor removed (no churn).
    for (const name of ["Home", "Shop", "Welcome", "Privacy", "Primary", "Footer"]) {
      expect((diff.add ?? []).some((n) => n.name === name)).toBe(false);
    }
  });

  it("applyDiff on a reset returns the full snapshot payload", () => {
    const prev = t(1, [{ id: "root", role: "doc" }]);
    const applied = applyDiff(prev, {
      v: 5,
      reset: true,
      add: [{ id: "root", role: "doc", name: "New page", ch: [] }],
    });
    expect(applied.v).toBe(5);
    expect(applied.nodes[0]!.name).toBe("New page");
  });
});
