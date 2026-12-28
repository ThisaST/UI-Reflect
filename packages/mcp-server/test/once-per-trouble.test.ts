import { describe, expect, it } from "vitest";
import { oncePerTrouble } from "../src/session.js";

const screen = (name: string, ids: string[], ...lines: [string, string][]) => ({ name, ids: new Set(ids), lines: lines.map(([key, detail]) => ({ key, line: `${key} (${detail})` })) });

describe("one line for the same trouble on several screens", () => {
  it("joins the same element, with the numbers of the narrowest", () => {
    expect(oncePerTrouble([screen("390", ["e1"], ["cut: p #e1", "9px"]), screen("1280", ["e1"], ["cut: p #e1", "2px"])]))
      .toMatchObject([{ line: "cut: p #e1 (9px)", at: ["390", "1280"] }]);
  });
  it("joins an element that was replaced, under the id that is still there", () => {
    expect(oncePerTrouble([screen("390", ["e1"], ['cut: p "Ada" #e1', "9px"]), screen("1280", ["e7"], ['cut: p "Ada" #e7', "9px"])]))
      .toMatchObject([{ line: 'cut: p "Ada" #e7 (9px)', at: ["390", "1280"] }]);
  });
  it("does not take another element with other numbers, or without a name, for a replaced one", () => {
    expect(oncePerTrouble([screen("390", ["e1"], ["no accessible name: btn #e1", ""]), screen("1280", ["e7"], ["no accessible name: btn #e7", ""])])).toHaveLength(2);
    expect(oncePerTrouble([screen("390", ["e1"], ["cut: p #e1", "9px"]), screen("1280", ["e7"], ["cut: p #e7", "2px"])])).toMatchObject([{ at: ["390"] }, { at: ["1280"] }]);
  });
  it("never joins two that were there together", () => {
    // On one screen, with and without an id, and one that is fine on the other screen.
    expect(oncePerTrouble([screen("390", [], ["cut: p", "9px"], ["cut: p", "4px"])])).toHaveLength(2);
    expect(oncePerTrouble([screen("390", ["e1", "e2"], ["cut: p #e1", "9px"], ["cut: p #e2", "9px"])])).toHaveLength(2);
    expect(oncePerTrouble([screen("390", ["e1", "e2"], ["cut: p #e1", "9px"]), screen("1280", ["e1", "e2"], ["cut: p #e2", "9px"])])).toMatchObject([{ at: ["390"] }, { at: ["1280"] }]);
    expect(oncePerTrouble([screen("390", ["e1", "e2"], ['cut: p "A" #e1', "9px"], ['cut: p "A" #e2', "9px"]), screen("1280", ["e7", "e8"], ['cut: p "A" #e7', "9px"], ['cut: p "A" #e8', "9px"])]))
      .toMatchObject([{ at: ["390", "1280"] }, { at: ["390", "1280"] }]);
  });
});
