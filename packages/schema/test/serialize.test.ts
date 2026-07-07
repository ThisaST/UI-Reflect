import { describe, it, expect } from "vitest";
import { serialize, parse, prettyPrint } from "../src/serialize.js";
import type { UINode, UITree } from "../src/types.js";
import { loadFixtures } from "./fixtures.js";

describe("serialize / parse", () => {
  const fixtures = loadFixtures();

  it("has fixtures to test", () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(5);
  });

  for (const { name, tree } of fixtures) {
    it(`${name}: minified output has no insignificant whitespace`, () => {
      const s = serialize(tree);
      // No newlines or ": " / ", " spacing that JSON.stringify(x, null, 2) adds.
      expect(s).not.toMatch(/\n/);
      expect(s).not.toMatch(/": /);
      expect(s).not.toMatch(/, "/);
    });

    it(`${name}: round-trips through parse`, () => {
      const s = serialize(tree);
      const back = parse(s, tree.v);
      expect(back.nodes.length).toBe(tree.nodes.length);
      expect(back.root).toBe(tree.root);
      // Re-serializing the parsed tree is byte-identical.
      expect(serialize(back)).toBe(s);
    });
  }

  it("prettyPrint is multi-line and semantically equal to serialize", () => {
    const tree = fixtures[0]!.tree;
    const pretty = prettyPrint(tree);
    expect(pretty).toMatch(/\n/);
    expect(JSON.stringify(JSON.parse(pretty))).toBe(serialize(tree));
  });

  it("preserves child adjacency and order", () => {
    const tree: UITree = {
      v: 1,
      root: "root",
      nodes: [
        { id: "root", role: "doc", ch: ["a", "b", "c"] },
        { id: "a", role: "btn", name: "A", aff: ["c"] },
        { id: "b", role: "btn", name: "B", aff: ["c"] },
        { id: "c", role: "btn", name: "C", aff: ["c"] },
      ] satisfies UINode[],
    };
    const back = parse(serialize(tree));
    expect(back.nodes[0]!.ch).toEqual(["a", "b", "c"]);
  });
});
