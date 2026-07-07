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
