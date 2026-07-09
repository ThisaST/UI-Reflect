import { describe, it, expect } from "vitest";
import {
  serializeText,
  textLineIds,
  impliedAff,
} from "../src/serialize-text.js";
import type { UINode, UITree } from "../src/types.js";

const tree = (nodes: UINode[], root = "root"): UITree => ({ v: 1, root, nodes });

describe("serializeText — structure & indentation", () => {
  it("emits one node per line with 2-space indent per depth", () => {
    const t = tree([
      { id: "root", role: "doc", name: "Home", ch: ["a"] },
      { id: "a", role: "grp", name: "Panel", ch: ["b"] },
      { id: "b", role: "btn", name: "Go", aff: ["c"] },
    ]);
    expect(serializeText(t)).toBe(
      ['doc "Home"', '  grp "Panel"', '    btn "Go"'].join("\n"),
    );
  });

  it("carries zero JSON structural noise (no braces, no id/ch keys, no quotes-as-syntax)", () => {
    const t = tree([
      { id: "root", role: "doc", name: "Home", ch: ["a"] },
      { id: "a", role: "txt", name: "hello" },
    ]);
    const out = serializeText(t);
    expect(out).not.toContain("{");
    expect(out).not.toContain("}");
    expect(out).not.toContain('"id"');
    expect(out).not.toContain('"ch"');
    expect(out).not.toContain('"role"');
  });

  it("depth follows the ch hierarchy, not array order", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["a"] },
      { id: "a", role: "grp", name: "L1", ch: ["b"] },
      { id: "b", role: "grp", name: "L2", ch: ["c"] },
      { id: "c", role: "txt", name: "leaf" },
    ]);
    const lines = serializeText(t).split("\n");
    expect(lines[3]).toBe('      txt "leaf"'); // depth 3 -> 6 spaces
  });
});

describe("serializeText — name quoting & escaping", () => {
  it("wraps a present name in double quotes", () => {
    const t = tree([{ id: "root", role: "hdg", name: "Hello" }]);
    expect(serializeText(t)).toBe('hdg "Hello"');
  });

  it("omits the name entirely when absent", () => {
    const t = tree([{ id: "root", role: "grp" }]);
    expect(serializeText(t)).toBe("grp");
  });

  it('escapes embedded double quotes as \\"', () => {
    const t = tree([{ id: "root", role: "hdg", name: 'Say "hi"' }]);
    expect(serializeText(t)).toBe('hdg "Say \\"hi\\""');
  });

  it("truncates the name to 80 chars", () => {
    const t = tree([{ id: "root", role: "hdg", name: "z".repeat(200) }]);
    const line = serializeText(t);
    const inner = line.slice('hdg "'.length, -1);
    expect(inner.length).toBe(80);
    expect(inner.endsWith("…")).toBe(true);
  });

  it("keeps each node on a single line even with embedded newlines", () => {
    const t = tree([{ id: "root", role: "txt", name: "a\nb\tc" }]);
    expect(serializeText(t)).toBe('txt "a b c"');
  });
});

describe("serializeText — value & state flags", () => {
  it("appends value with a colon (ARIA-style), no space before the colon", () => {
    const t = tree([
      { id: "root", role: "inp", name: "Email", state: { val: "ada@example.com" }, aff: ["t", "c"] },
    ]);
    expect(serializeText(t)).toBe('inp "Email": ada@example.com');
  });

  it("truncates value to 40 chars", () => {
    const t = tree([
      { id: "root", role: "inp", name: "N", state: { val: "y".repeat(80) } },
    ]);
    const val = serializeText(t).split(": ")[1]!;
    expect(val.length).toBe(40);
    expect(val.endsWith("…")).toBe(true);
  });

  it("omits an empty value", () => {
    const t = tree([
      { id: "root", role: "inp", name: "Street", state: { val: "" }, aff: ["t", "c"] },
    ]);
    expect(serializeText(t)).toBe('inp "Street"');
  });

  it("renders state flags", () => {
    expect(serializeText(tree([{ id: "root", role: "chk", name: "A", state: { chk: true } }]))).toBe(
      'chk "A" [x]',
    );
    expect(serializeText(tree([{ id: "root", role: "chk", name: "A", state: { chk: "mixed" } }]))).toBe(
      'chk "A" [-]',
    );
    expect(serializeText(tree([{ id: "root", role: "inp", name: "A", state: { dis: true } }]))).toBe(
      'inp "A" [disabled]',
    );
    expect(serializeText(tree([{ id: "root", role: "grp", name: "A", state: { exp: true } }]))).toBe(
      'grp "A" [+]',
    );
    expect(serializeText(tree([{ id: "root", role: "itm", name: "A", state: { sel: true } }]))).toBe(
      'itm "A" [selected]',
    );
  });

  it("appends [off] for off-viewport nodes", () => {
    const t = tree([{ id: "root", role: "btn", name: "Load more", aff: ["c"], off: 1 }]);
    expect(serializeText(t)).toBe('btn "Load more" [off]');
  });
});

describe("serializeText — affordances (implied vs surfaced)", () => {
  it("impliedAff covers the fully-implied control roles and itm", () => {
    for (const r of ["btn", "lnk", "inp", "chk", "rad", "sel", "tab"]) {
      expect(impliedAff(r)).toContain("c");
    }
    expect(impliedAff("inp")).toContain("t");
    expect(impliedAff("itm")).toEqual(["c"]);
    expect(impliedAff("txt")).toEqual([]);
    expect(impliedAff("img")).toEqual([]);
  });

  it("drops affordances the role already implies", () => {
    expect(serializeText(tree([{ id: "root", role: "btn", name: "Go", aff: ["c", "f"] }]))).toBe(
      'btn "Go"',
    );
    expect(serializeText(tree([{ id: "root", role: "inp", name: "Q", aff: ["t", "c"] }]))).toBe(
      'inp "Q"',
    );
    expect(serializeText(tree([{ id: "root", role: "itm", name: "Row", aff: ["c"] }]))).toBe(
      'itm "Row"',
    );
  });

  it("surfaces affordances the role does NOT imply", () => {
    // clickable static text / image
    expect(serializeText(tree([{ id: "root", role: "txt", name: "T", aff: ["c"] }]))).toBe(
      'txt "T" [c]',
    );
    expect(serializeText(tree([{ id: "root", role: "img", name: "Logo", aff: ["c"] }]))).toBe(
      'img "Logo" [c]',
    );
    // scrollable list (lst does not imply s)
    expect(serializeText(tree([{ id: "root", role: "lst", name: "Feed", aff: ["s"] }]))).toBe(
      'lst "Feed" [s]',
    );
    // menu button: h is never implied, so it surfaces
    expect(serializeText(tree([{ id: "root", role: "btn", name: "More", aff: ["c", "h"] }]))).toBe(
      'btn "More" [h]',
    );
    // itm with a non-click affordance surfaces only the non-implied part
    expect(serializeText(tree([{ id: "root", role: "itm", name: "Panel", aff: ["c", "s"] }]))).toBe(
      'itm "Panel" [s]',
    );
  });

  it("orders surfaced affordance letters canonically", () => {
    const t = tree([{ id: "root", role: "txt", name: "T", aff: ["s", "c"] }]);
    expect(serializeText(t)).toBe('txt "T" [cs]');
  });
});

describe("serializeText — refs mode (#id handles)", () => {
  it("emits #id on actionable nodes only, never on the root", () => {
    const t = tree([
      { id: "root", role: "doc", name: "App", aff: ["f"], ch: ["a", "b"] },
      { id: "a", role: "btn", name: "Go", aff: ["c"] },
      { id: "b", role: "txt", name: "just text" },
    ]);
    const out = serializeText(t, { refs: true });
    const lines = out.split("\n");
    // root keeps its surfaced [f] affordance but gets NO #handle (never a target)
    expect(lines[0]).toBe('doc "App" [f]');
    expect(lines[0]).not.toContain("#");
    // actionable button gets a handle
    expect(lines[1]).toBe('  btn "Go" #a');
    // non-actionable text gets none
    expect(lines[2]).toBe('  txt "just text"');
  });

  it("omits all handles when refs is off (default)", () => {
    const t = tree([
      { id: "root", role: "doc", ch: ["a"] },
      { id: "a", role: "btn", name: "Go", aff: ["c"] },
    ]);
    expect(serializeText(t)).not.toContain("#");
  });
});

describe("textLineIds — line-index -> node id bridge", () => {
  it("maps every line index to the node id in DFS order", () => {
    const t = tree([
      { id: "root", role: "doc", name: "Home", ch: ["a", "c"] },
      { id: "a", role: "grp", name: "P", ch: ["b"] },
      { id: "b", role: "btn", name: "Go", aff: ["c"] },
      { id: "c", role: "txt", name: "foot" },
    ]);
    const ids = textLineIds(t);
    expect(ids).toEqual(["root", "a", "b", "c"]);
    // line count must match id count
    expect(serializeText(t).split("\n").length).toBe(ids.length);
  });
});
