import { describe, expect, it } from "vitest";
import { clickablesIn, type DomSnapshot } from "../src/node/clickables.js";

type El = { tag: string; at?: Record<string, string>; hand?: boolean; listens?: boolean; undrawn?: boolean; kids?: (El | string)[] };

/** The names (`id` attributes) of the elements found in a page. */
function found(...page: El[]): string[] {
  const strings: string[] = [];
  const s = (x: string) => (strings.includes(x) ? strings.indexOf(x) : strings.push(x) - 1);
  const nodes = { parentIndex: [] as number[], nodeType: [] as number[], nodeName: [] as number[], nodeValue: [] as number[], backendNodeId: [] as number[], attributes: [] as number[][], isClickable: { index: [] as number[] } };
  const layout = { nodeIndex: [] as number[], styles: [] as number[][], bounds: [] as number[][] };
  const names: string[] = [];
  const add = (n: El | string, parent: number, hand: boolean, drawn: boolean) => {
    const i = nodes.parentIndex.push(parent) - 1;
    const el = typeof n === "string" ? undefined : n;
    nodes.nodeType.push(el ? 1 : 3);
    nodes.nodeName.push(s(el?.tag ?? "#text"));
    nodes.nodeValue.push(el ? -1 : s(n as string));
    nodes.backendNodeId.push(i);
    nodes.attributes.push(Object.entries(el?.at ?? {}).flatMap(([k, v]) => [s(k), s(v)]));
    names.push(el?.at?.id ?? "");
    if (el?.listens) nodes.isClickable.index.push(i);
    hand ||= !!el?.hand;
    drawn &&= !el?.undrawn;
    if (drawn) (layout.nodeIndex.push(i), layout.styles.push([s(hand ? "pointer" : "auto")]), layout.bounds.push([0, 0, 50, 20]));
    for (const k of el?.kids ?? []) add(k, i, hand, drawn);
  };
  add({ tag: "BODY", kids: page }, -1, false, true);
  const snap: DomSnapshot = { strings, documents: [{ frameId: s("main"), nodes, layout }] };
  return clickablesIn(snap)[0]!.ids.map((i) => names[i]!).sort();
}
const el = (tag: string, id: string, more: Partial<El> = {}): El => ({ tag, ...more, at: { id, ...more.at } });

describe("clickablesIn", () => {
  it("finds listeners, hand cursors and draggables", () => {
    expect(found(el("DIV", "a", { listens: true, kids: ["Go"] }), el("SPAN", "b", { hand: true, kids: ["Go"] }), el("DIV", "c", { at: { draggable: "true" }, kids: ["x"] }))).toEqual(["a", "b", "c"]);
  });
  it("takes the outermost of nested hand cursors, and an inner one that listens itself", () => {
    expect(found(el("DIV", "card", { hand: true, kids: [el("B", "x", { kids: ["t"] })] }))).toEqual(["card"]);
    expect(found(el("DIV", "row", { hand: true, listens: true, kids: ["r", el("SPAN", "del", { listens: true, kids: ["Delete"] })] }))).toEqual(["del", "row"]);
  });
  it("leaves real controls and what is in them alone", () => {
    expect(found(el("BUTTON", "a", { hand: true, listens: true, kids: [el("SPAN", "b", { listens: true, kids: ["x"] })] }), el("A", "c", { at: { href: "/" }, hand: true, kids: ["x"] }))).toEqual([]);
  });
  it("leaves out regions that listen for what is in them", () => {
    expect(found(el("DIV", "app", { listens: true, kids: ["t", el("BUTTON", "b", { kids: ["x"] })] }))).toEqual([]);
    expect(found(el("DIV", "app", { listens: true, kids: ["x".repeat(500)] }))).toEqual([]);
    expect(found(el("UL", "list", { listens: true, kids: [el("LI", "item", { hand: true, kids: ["x"] })] }))).toEqual(["item"]);
  });
  it("leaves out a bare layer over a link, but not an icon", () => {
    expect(found(el("DIV", "layer", { hand: true, kids: [el("DIV", "x")] }), el("DIV", "icon", { hand: true, kids: [el("svg", "y")] }))).toEqual(["icon"]);
  });
  it("offers a label only when its field is not drawn", () => {
    const box = (undrawn: boolean) => el("INPUT", "cb", { undrawn, at: { type: "checkbox" } });
    expect(found(el("LABEL", "l", { listens: true, hand: true, kids: ["Agree"], at: { for: "cb" } }), box(false))).toEqual([]);
    expect(found(el("LABEL", "l", { listens: true, kids: ["Agree"], at: { for: "cb" } }), box(true))).toEqual(["l"]);
    expect(found(el("LABEL", "l", { listens: true, kids: ["Agree", box(true)] }))).toEqual(["l"]);
    expect(found(el("LABEL", "l", { listens: true, kids: ["Heading of a group"] }))).toEqual([]);
  });
});
