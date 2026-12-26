import { describe, it, expect } from "vitest";
import { serialize, toWire, normalizeState } from "../src/serialize.js";
import type { UINode, UITree } from "../src/types.js";

/**
 * The load-bearing invariant: no field is ever emitted at its default value.
 * These are the omission rules from docs/schema-spec.md, at field granularity.
 */
describe("field omission (no default ever serialized)", () => {
  it("omits src when 'ax' (the default)", () => {
    const w = toWire({ id: "e1", role: "btn", src: "ax" });
    expect("src" in w).toBe(false);
  });

  it("emits src when not 'ax'", () => {
    expect(toWire({ id: "e1", role: "img", src: "vision" }).src).toBe("vision");
    expect(toWire({ id: "e1", role: "img", src: "dom" }).src).toBe("dom");
  });

  it("omits empty aff and empty ch", () => {
    const w = toWire({ id: "e1", role: "txt", aff: [], ch: [] });
    expect("aff" in w).toBe(false);
    expect("ch" in w).toBe(false);
  });

  it("omits empty/default state entirely", () => {
    const w = toWire({
      id: "e1",
      role: "chk",
      state: { chk: false, exp: false },
    });
    expect("state" in w).toBe(false);
  });

  it("omits false booleans inside state, keeps true ones", () => {
    expect(normalizeState({ chk: false })).toBeUndefined();
    expect(normalizeState({ chk: true })).toEqual({ chk: true });
    expect(normalizeState({ chk: "mixed" })).toEqual({ chk: "mixed" });
    expect(normalizeState({ exp: false })).toBeUndefined();
    expect(normalizeState({ exp: true })).toEqual({ exp: true });
    expect(normalizeState({ dis: true })).toEqual({ dis: true });
    expect(normalizeState({ sel: true })).toEqual({ sel: true });
  });

  it("omits empty val but keeps non-empty val", () => {
    expect(normalizeState({ val: "" })).toBeUndefined();
    expect(normalizeState({ val: "hi" })).toEqual({ val: "hi" });
  });

  it("omits empty name", () => {
    expect("name" in toWire({ id: "e1", role: "txt", name: "" })).toBe(false);
  });

  it("omits off unless exactly 1", () => {
    expect("off" in toWire({ id: "e1", role: "btn" })).toBe(false);
    expect(toWire({ id: "e1", role: "btn", off: 1 }).off).toBe(1);
  });

  it("truncates name to 200 and val to 40", () => {
    const longName = "x".repeat(300);
    const longVal = "y".repeat(200);
    const w = toWire({
      id: "e1",
      role: "inp",
      name: longName,
      state: { val: longVal },
    });
    expect((w.name as string).length).toBe(200);
    expect((w.name as string).endsWith("…")).toBe(true);
    expect((w.state as { val: string }).val.length).toBe(40);
  });

  it("a fully-default node serializes to only id and role", () => {
    const tree: UITree = {
      v: 1,
      root: "e1",
      nodes: [
        {
          id: "e1",
          role: "txt",
          name: "",
          state: {},
          aff: [],
          ch: [],
          src: "ax",
        },
      ] satisfies UINode[],
    };
    expect(serialize(tree)).toBe('[{"id":"e1","role":"txt"}]');
  });
});
