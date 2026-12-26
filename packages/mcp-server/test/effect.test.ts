import { serializeText, type UINode, type UITree } from "@ui-reflect/schema";
import { describe, expect, it } from "vitest";
import { describeChanges } from "../src/effect.js";
import { ActionError } from "../src/errors.js";
import { parseKeys } from "../src/keys.js";
import { findAll, findOne, holds, isGone, parsePattern } from "../src/match.js";

const tree = (...nodes: UINode[]): UITree => ({ v: 1, root: "root", nodes });
const say = (a: UITree, b: UITree) => describeChanges(a, b, b);

describe("describeChanges", () => {
  const base = tree({ id: "root", role: "doc", ch: ["e1", "e2"] }, { id: "e1", role: "btn", name: "Save", aff: ["c"] }, { id: "e2", role: "txt", name: "Hi" });
  it("is empty for equal trees", () => expect(say(base, structuredClone(base))).toBe(""));
  it("does not present old content as new when a wrapper appears around it", () => {
    const next = tree({ id: "root", role: "doc", ch: ["e9"] }, { id: "e9", role: "generic", ch: ["e1", "e2", "e3"] }, ...base.nodes.slice(1), { id: "e3", role: "txt", name: "New" });
    expect(say(base, next)).toBe("+ New");
    expect(say(next, base)).toBe("- New");
  });
  it("words a state that was switched off", () => {
    const on = tree({ id: "root", role: "doc", ch: ["e1"] }, { id: "e1", role: "inp", name: "Q", aff: ["t"], state: { val: "x", dis: true } });
    const off = tree({ id: "root", role: "doc", ch: ["e1"] }, { id: "e1", role: "inp", name: "Q", aff: ["t"] });
    expect(say(on, off)).toBe('~ inp "Q" #e1 [enabled] [empty]');
  });
  it("reports a new order", () => {
    const flipped = tree({ id: "root", role: "doc", ch: ["e2", "e1"] }, ...base.nodes.slice(1));
    expect(say(base, flipped)).toContain("new order");
  });
  it("counts a long run instead of listing it", () => {
    const many = Array.from({ length: 30 }, (_, i): UINode => ({ id: `e${i + 10}`, role: "txt", name: `t${i}` }));
    const next = tree({ id: "root", role: "doc", ch: ["e1", "e2", ...many.map((n) => n.id)] }, ...base.nodes.slice(1), ...many);
    expect(say(base, next).split("\n").at(-1)).toBe("+ …×20 more");
  });
});

describe("matching", () => {
  const t = tree(
    { id: "root", role: "doc", ch: ["e1", "e4"] },
    { id: "e1", role: "row", name: "Ada Paid", ch: ["e2", "e3"] },
    { id: "e2", role: "btn", name: "Edit", aff: ["c"] },
    { id: "e3", role: "txt", name: "13 items > 3" },
    { id: "e4", role: "row", name: "Bob", ch: ["e5", "e6"] },
    { id: "e5", role: "btn", name: "Edit", aff: ["c"], state: { dis: true } },
    { id: "e6", role: "inp", name: 'Say "hi"', aff: ["t"], state: { val: "x" } },
  );
  const ids = (p: string) => findAll(t, parsePattern(p)).map((n) => n.id);
  it.each([
    ["#e5", ["e5"]],
    ['btn "Edit"', ["e2", "e5"]],
    ['btn "edit"', ["e2", "e5"]],
    ['btn "Edit" [disabled]', ["e5"]],
    ['row "Ada*" > btn "Edit"', ["e2"]],
    ['inp "Say \\"hi\\"": x', ["e6"]],
    ['inp "Say \\"hi\\"": y', []],
    ["row", ["e1", "e4"]],
    ["13 items", ["e3"]],
    ["3 items", []],
    ['btn "Ed"', []],
    ['btn "E.*t"', []],
    ['btn "Edit" #e5', ["e5"]],
  ])("%s", (p, want) => expect(ids(p)).toEqual(want));
  it("knows a nameless row by the text in it", () => {
    const rows = tree(
      { id: "root", role: "doc", ch: ["e1", "e2"] },
      { id: "e1", role: "row", ch: ["e3", "e4"] }, { id: "e2", role: "row", ch: ["e5", "e6"] },
      { id: "e3", role: "cel", name: "Ada" }, { id: "e4", role: "btn", name: "Edit", aff: ["c"] },
      { id: "e5", role: "cel", name: "Bob" }, { id: "e6", role: "btn", name: "Edit", aff: ["c"] },
    );
    expect(findOne(rows, 'row "Bob" > btn "Edit"')).toMatchObject({ id: "e6" });
    expect(holds(rows, 'row "Eve"')).toBe(false);
  });
  describe("a row written with | as the snapshot prints it", () => {
    const row = (id: string, name: string | undefined, ...cells: (string | UINode)[]): UINode[] => {
      const kids = cells.map((c, i): UINode => (typeof c === "string" ? { id: `${id}c${i}`, role: "cel", ...(c ? { name: c } : {}) } : c));
      return [{ id, role: "row", ...(name ? { name } : {}), ch: kids.map((k) => k.id) }, ...kids];
    };
    const edit = (id: string): UINode => ({ id, role: "btn", name: "Edit", aff: ["c"] });
    const rows = tree(
      { id: "root", role: "doc", ch: ["a", "b", "c", "d", "e"] },
      ...row("a", undefined, "Dept 2", "Sick leave", "4", "4", "5.0"),
      ...row("b", undefined, "Dept 2", "Casual leave", "4", "", "15.0"),
      ...row("c", "Dept 3 Sick leave 1", "Dept 3", "Sick leave", "1"),
      ...row("d", undefined, "", "Ada", "Engineering", edit("d9")),
      ...row("e", undefined, "Bob", "R&D | Labs", edit("e9")),
    );
    const found = (p: string) => findAll(rows, parsePattern(p)).map((n) => n.id);
    it.each([
      ['row "Dept 2 | Sick leave | 4 | 4 | 5.0"', ["a"]],
      ['row "Dept 2 | Sick leave*"', ["a"]],
      ['row "dept 2 | sick leave*"', ["a"]],
      ['row "Dept 2|Sick leave|*"', ["a"]],
      ['row "Dept 2 | * | 15.0"', ["b"]],
      ['row "*| Sick leave*"', ["a", "c"]],
      ['row "Dept 2 | Casual leave | 4 | | 15.0"', ["b"]],
      ['row "Dept 3 | Sick leave | 1"', ["c"]],
      ['row "Ada | Engineering" > btn "Edit"', ["d9"]],
      ['row "Ada | Engineering | *"', ["d"]],
      ['row "Bob | R&D | Labs"', ["e"]],
      // Other cells, another order, or half a cell.
      ['row "Dept 2 | Annual leave*"', []],
      ['row "Sick leave | Dept 2*"', []],
      ['row "Dept 2 | Sick"', []],
      ['row "Dept 2 | 4*"', []],
      ['row "2 | Sick leave*"', []],
      ['row "Dept 2 | Sick leave | 4 | 4 | 5"', []],
      ['row "Dept 2 | Casual leave | 4 | 15.0"', []],
    ])("%s", (p, want) => expect(found(p)).toEqual(want));
    it("takes every line the snapshot prints for a row", () => {
      const lines = serializeText(rows, { refs: true, text: "bare" }).split("\n").map((l) => /^\s*row (.* \| .*)$/.exec(l)?.[1]).filter((l) => l !== undefined);
      expect(lines).toHaveLength(3);
      for (const l of lines) expect(holds(rows, `row "${l}"`), l).toBe(true);
    });
    it("does not call a row gone that is there", () => {
      expect(isGone(rows, 'row "Dept 2 | Sick leave*"')).toBe(false);
      expect(isGone(rows, 'row "Dept 2 | Annual leave*"')).toBe(true);
    });
  });
  it("takes brackets that are no state for text", () => {
    const t = tree({ id: "root", role: "doc", ch: ["e1", "e2", "e3"] }, { id: "e1", role: "txt", name: "[HR One]" }, { id: "e2", role: "txt", name: "Draft [Old]" }, { id: "e3", role: "btn", name: "Save", aff: ["c"], state: { dis: true } });
    expect(holds(t, "[HR One]")).toBe(true);
    expect(holds(t, "[HR Two]")).toBe(false);
    expect(isGone(t, "[HR One]")).toBe(false);
    expect(holds(t, "Draft [Old]")).toBe(true);
    // "[c]" is what a button can do in a snapshot; alone it must not fit every element.
    expect(holds(t, "[c]")).toBe(false);
    expect(findOne(t, "[disabled]")).toMatchObject({ id: "e3" });
    // A typo must not make `gone` pass.
    for (const p of ['btn "Save" [disabld]', "btn [disabld]", "buton [disabled]", "[disabld] #e3"]) expect(() => isGone(t, p), p).toThrow(ActionError);
  });
  it("finds text that looks like structure", () => {
    const t = tree({ id: "root", role: "doc", ch: ["e1", "e2"] }, { id: "e1", role: "txt", name: "Go to Home > Shop" }, { id: "e2", role: "txt", name: "Milk x2" });
    for (const s of ["Home > Shop", "Milk x2"]) expect(holds(t, s)).toBe(true);
    expect(holds(t, "Milk x3")).toBe(false);
  });
  it("counts", () => {
    expect(holds(t, "row x2")).toBe(true);
    expect(holds(t, 'btn "None" x0')).toBe(true);
    expect(holds(t, "row x3")).toBe(false);
  });
  it("never guesses between several", () => {
    expect(() => findOne(t, 'btn "Edit"')).toThrow("#e2, #e5");
    expect(() => findOne(t, "row x2")).toThrow(ActionError);
    expect(findOne(t, 'btn "Gone"')).toBe("none");
  });
});

describe("parseKeys", () => {
  it.each([
    ["Enter", { key: "Enter", text: "\r", type: "keyDown" }],
    ["shift+tab", { key: "Tab", modifiers: 8, type: "rawKeyDown" }],
    ["Control+a", { key: "a", code: "KeyA", modifiers: 2, type: "rawKeyDown" }],
    ["?", { key: "?", text: "?" }],
    ["+", { key: "+", text: "+" }],
    ["Control++", { key: "+", modifiers: 2 }],
    ["esc", { key: "Escape" }],
  ])("%s", (k, want) => expect(parseKeys(k, false).down).toMatchObject(want));
  it("sends macOS menu shortcuts as commands", () => expect(parseKeys("Mod+a", true).down).toMatchObject({ modifiers: 4, commands: ["selectAll"] }));
  it("rejects nonsense", () => {
    expect(() => parseKeys("Entre")).toThrow("unknown key");
    expect(() => parseKeys("Hyper+a")).toThrow("unknown modifier");
  });
});
