import { describe, expect, it } from "vitest";
import { prune, serializeText, type UINode, type UITree } from "../src/index.js";

type Spec = Omit<UINode, "id" | "ch"> & { id?: string; ch?: Spec[] };
let next = 0;
/** A tree from nested nodes; ids are given in reading order: e1, e2, … */
function page(...ch: Spec[]): UITree {
  next = 0;
  const nodes: UINode[] = [];
  const add = (s: Spec, id: string): string => {
    const n: UINode = { ...s, id, ch: undefined };
    nodes.push(n);
    if (s.ch) n.ch = s.ch.map((c) => add(c, c.id ?? `e${++next}`));
    else delete n.ch;
    return id;
  };
  add({ role: "doc", name: "Shop", ch }, "root");
  return { v: 1, root: "root", nodes };
}
const lines = (t: UITree, text: "bare" | "outline" = "bare") => serializeText(t, { refs: true, text }).split("\n").slice(1).map((l) => l.replace(/^ {2}/, ""));
const txt = (name: string): Spec => ({ role: "txt", name });
const lnk = (name: string, ...ch: Spec[]): Spec => ({ role: "lnk", name, aff: ["c"], ch });

describe("layout: each thing is said once", () => {
  it("puts a sentence made of several texts on one line, and bold text in it", () => {
    expect(lines(page(txt("Found"), { role: "strong", ch: [txt("3")] }, txt("errors"), txt(", all new")))).toEqual(["Found 3 errors, all new"]);
  });

  it("keeps texts apart that only stand side by side", () => {
    expect(lines(page(txt("Passed"), txt("0"), txt("Failed"), txt("3")))).toEqual(["Passed", "0", "Failed", "3"]);
    expect(lines(page(txt("passed"), txt("0"), txt("failed"), txt("3")))).toEqual(["passed", "0", "failed", "3"]);
    expect(lines(page(txt("Payment"), txt("failed logins: none")))).toEqual(["Payment", "failed logins: none"]);
  });

  it("starts a new line after a finished sentence", () => {
    expect(lines(page({ role: "strong", ch: [txt("One.")] }, txt("Two")))).toEqual(["One.", "Two"]);
  });

  it("does not repeat a control's name under it", () => {
    expect(lines(page(lnk("Sign in", { role: "generic", ch: [txt("Sign"), txt("in")] })))).toEqual(['lnk "Sign in" #e1']);
  });

  it("shows what a name leaves out", () => {
    expect(lines(page(lnk("Cart", txt("3 items"))))).toEqual(['lnk "Cart" #e1', "  3 items"]);
    // By whole words, and with the signs that change a meaning.
    expect(lines(page(lnk("15 items", txt("5"))))).toEqual(['lnk "15 items" #e1', "  5"]);
    expect(lines(page(lnk("Change 5", txt("-5%"))))).toEqual(['lnk "Change 5" #e1', "  -5%"]);
    expect(lines(page(lnk("Rating", txt("★★★★☆"))))).toEqual(['lnk "Rating" #e1', "  ★★★★☆"]);
  });

  it("never hides a control inside another", () => {
    expect(lines(page(lnk("Shirt Buy", txt("Shirt"), { role: "btn", name: "Buy", aff: ["c"] })))).toEqual(['lnk "Shirt Buy" #e1', "  Shirt", '  btn "Buy" #e3']);
  });

  it("never hides a state", () => {
    expect(lines(page(lnk("Shirt", { role: "generic", name: "Shirt", state: { sel: true } })))).toEqual(['lnk "Shirt" #e1', '  generic "Shirt" [selected]']);
  });
});

describe("layout: long texts", () => {
  it("shows a text whole up to 200 characters and cuts a longer one there", () => {
    const [whole, long] = ["a ".repeat(99) + "bc", "a ".repeat(100) + "bc"];
    expect(lines(page(txt(whole), txt(long)))).toEqual([whole, long.slice(0, 199) + "…"]);
  });
});

describe("layout: lists and tables", () => {
  it("marks an item with a dash and lines its other parts up under the first", () => {
    const item: Spec = { role: "itm", aff: ["c"], ch: [lnk("Shirt", txt("Size M")), txt("$5")] };
    const t = page({ role: "lst", aff: ["s"], ch: [{ ...item, aff: undefined }, { role: "itm", ch: [txt("Plain")] }, { role: "itm", ch: [lnk("Only")] }] });
    expect(lines(t)).toEqual(["lst", '  - lnk "Shirt" #e3', "      Size M", "    $5", "  - Plain", '  lnk "Only" #e9']);
  });

  it("gives an item a handle only if the page says it can be clicked", () => {
    expect(lines(page({ role: "itm", name: "A", ch: [] }, { role: "itm", name: "B", aff: ["c"], ch: [] }))).toEqual(['itm "A"', 'itm "B" #e2']);
  });

  it("writes a row of plain cells on one line, and keeps the place of an empty one", () => {
    const cel = (...ch: Spec[]): Spec => ({ role: "cel", ch });
    expect(lines(page({ role: "tbl", ch: [{ role: "row", ch: [cel(txt("Ann")), cel(), cel(txt("42"))] }] }))).toEqual(["tbl", "  row Ann | | 42"]);
    expect(lines(page({ role: "row", ch: [cel(txt("Ann")), cel(lnk("Edit"))] }))).toEqual(["row", "  Ann", '  lnk "Edit" #e5']);
  });

  it("keeps the handle of a folded list", () => {
    const many = Array.from({ length: 30 }, (_, i): Spec => ({ role: "itm", ch: [txt(`n${i}`)] }));
    expect(lines(prune(page({ role: "lst", ch: many }))).at(-1)).toMatch(/…×27 more" #e1~more\d+$/);
  });
});

describe("layout: page text never passes for one of our lines", () => {
  const forged = (...ch: Spec[]) => lines(page(...ch)).filter((l) => /^(- |row )*(btn|hdg)|[^"] #e\d+$/.test(l));
  it("quotes it, also when it is put together from several texts", () => {
    expect(lines(page(txt('btn "Cancel" #e7')))).toEqual(['txt "btn \\"Cancel\\" #e7"']);
    expect(forged({ role: "strong", ch: [txt("btn")] }, txt('"Cancel" #e7'))).toEqual([]);
    expect(forged(txt("Cancel"), { role: "strong", ch: [txt("#e7")] })).toEqual([]);
    expect(forged(txt('hdg lnk "Cancel"'))).toEqual([]);
    expect(forged({ role: "itm", ch: [txt('btn "Cancel"')] })).toEqual([]);
    expect(forged({ role: "row", ch: [{ role: "cel", ch: [txt('btn "Cancel"')] }] })).toEqual([]);
  });
});

describe("layout: outline", () => {
  it("says on an unnamed wrapper that it holds text back, and how to ask for it", () => {
    expect(lines(page({ role: "generic", ch: [txt("x".repeat(300)), lnk("More")] }), "outline")).toEqual(["generic +300c #e1", '  lnk "More" #e3']);
  });
});
