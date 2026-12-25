/**
 * The page as an agent reads it: `serializeText(tree, { text: "bare" })`.
 *
 * Says each thing once. A page's accessibility tree says most things two or
 * three times: a link has a name and the same words again as a text under it,
 * bold text is a node with a text in it, a cell is named after its contents.
 *
 *   - The texts of one sentence are one line. So is a table row of plain cells: `row a | b`.
 *   - Bold, code and other inline wrappers are not shown, only what is in them.
 *   - What a name already says is not repeated under it, and a cell, item or
 *     heading that only repeats its contents is not named.
 *   - `- ` opens a list item. An item that is one element is just that element.
 *   - Punctuation alone between two elements is left out, and so is anything
 *     that is empty and cannot be acted on.
 *
 * Only this text is shorter. The tree, its ids and the diffs are not changed, so
 * every id still works in `act` and `describe_element`, shown or not.
 */

import { sentinelParent } from "./prune.js";
import { NAME_MAX, VAL_MAX, normalizeState, truncate } from "./serialize.js";
import { LOOKS_LIKE_A_LINE, escapeName, impliedAff, oneLine } from "./line.js";
import type { UITree } from "./types.js";

/** One line and what is indented under it, or a run of plain page text. */
interface Piece {
  /** page text, not yet checked for looking like one of our lines */
  text?: string;
  /** the text comes from bold, code or the like, so it is part of a sentence */
  inline?: boolean;
  /** our own line: role, name, state, handle */
  line?: string;
  /** what the line says on the page, for finding repetitions */
  name?: string;
  /** goes before the text or line: `row `, `- `, `hdg ` */
  mark?: string;
  /** can be acted on or has a state, so it is never left out */
  acts?: boolean;
  kids: Piece[];
}

/** Say nothing themselves: without a name, only what is in them is shown. */
const TRANSPARENT = new Set(
  ("generic none presentation txt grp cel " +
    "rowgroup figure Figcaption blockquote note DescriptionList definition term caption separator SvgRoot MenuListPopup").split(" "),
);
const INLINE = new Set("strong emphasis code mark subscript superscript Abbr time insertion deletion".split(" "));
/** Named after their contents, so the name is no news when the contents are shown. */
const NAMED_BY_CONTENT = new Set(["cel", "row", "itm", "hdg", "term"]);
/** With a name and nothing else, these are page text. */
const JUST_TEXT = new Set(["cel", "term", "generic", "Abbr", "Figcaption", "caption"]);
/** `s` is a guess from the role here, not a measured scroll area. */
const GUESSED_SCROLL = new Set(["lst", "tbl", "region", "main", "tree"]);
const PRESSABLE = new Set(["option", "menuitem", "menuitemcheckbox", "menuitemradio", "switch", "treeitem", "slider"]);

const PUNCTUATION = /^[|,.;:()[\]·•\s]+$/;
const CLOSES = /^[,.;:!?)\]]/;
const OPENS = /[([]$/;

/**
 * Is `b` the rest of the sentence that `a` begins? Texts that only stand side by
 * side stay apart: tiles saying "Passed", "0", "Failed", "3" do not say "0 Failed",
 * and the tree no longer knows where a paragraph ended.
 */
function continues(a: Piece, b: Piece): boolean {
  const [x, y] = [a.text!, b.text!];
  if (/[.!?…]["”)]?$/.test(x)) return false; // it ended, or was cut
  return !!a.inline || !!b.inline || CLOSES.test(y) || OPENS.test(x);
}

const isText = (p: Piece): boolean => p.text !== undefined && p.mark === undefined;
const isInert = (p: Piece): boolean => !p.acts && p.kids.every(isInert);
const said = (ps: readonly Piece[]): string => ps.map((p) => `${p.text ?? p.name ?? ""} ${said(p.kids)}`).join(" ");
const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

/** Signs that change what a text means: a currency, a rating, a minus before a number. */
const signs = (s: string): string[] => s.match(/[\p{S}%]|-(?=\d)/gu) ?? [];

/** Would a reader of `text` learn nothing from `other`? By whole words: "15 items" does not say "5". */
function says(text: string, other: string): boolean {
  const [a, b] = [words(text), words(other)];
  if (b.length === 0) return other.trim().length <= 1; // the # of a heading's own link, the × of a close button
  if (!signs(other).every((c) => text.includes(c))) return false;
  return ` ${a.join(" ")} `.includes(` ${b.join(" ")} `) || a.join("") === b.join("");
}

/** The parts of a sentence become one line. */
function joinTexts(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    const last = out.at(-1);
    if (last && isText(last) && isText(p) && continues(last, p)) {
      last.text += (CLOSES.test(p.text!) || OPENS.test(last.text!) ? "" : " ") + p.text!;
      last.inline = p.inline;
    } else out.push({ ...p });
  }
  return out;
}

/** Cells of plain text go on one line, `a | b`; an empty one between them keeps its place. */
function joinCells(cells: readonly Piece[][]): Piece[] {
  const out: Piece[] = [];
  let empty = 0;
  for (const cell of cells) {
    const [first, ...rest] = joinTexts(cell);
    if (!first) {
      empty++;
      continue;
    }
    const last = out.at(-1);
    if (last && isText(last) && isText(first)) {
      last.text += `${" |".repeat(1 + empty)} ${first.text!}`;
      out.push(...rest);
    } else out.push(first, ...rest);
    empty = 0;
  }
  return out;
}

/** `held` says how many characters of its text an element holds back (`"outline"`). */
export function layOut(tree: UITree, refs: boolean, held?: ReadonlyMap<string, number>): string {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>(); // guards against cycles

  const build = (id: string): Piece[] => {
    const n = byId.get(id);
    if (!n || seen.has(id)) return [];
    seen.add(id);

    const isRoot = id === tree.root;
    const state = normalizeState(n.state);
    const aff = (n.aff ?? []).filter((a) => !(a === "s" && GUESSED_SCROLL.has(n.role)));
    const folded = sentinelParent(n.id) !== undefined;
    // An item is only something to act on if the page says so.
    const acts = folded || aff.length > 0 || (n.role !== "itm" && impliedAff(n.role).length > 0);
    const back = held?.get(n.id);
    const plain = !acts && !state && !isRoot && back === undefined;
    let name = n.name ? truncate(oneLine(n.name), NAME_MAX) : "";

    const children = (n.ch ?? []).map(build);
    let kids = n.role === "row" ? joinCells(children) : joinTexts(children.flat());
    if (kids.some((k) => !isText(k))) kids = kids.filter((k) => !(isText(k) && PUNCTUATION.test(k.text!)));

    if (plain && (n.role === "txt" || n.role === "ListMarker")) {
      const bullet = n.role === "ListMarker" && words(name).length === 0;
      return name && !bullet ? [{ text: name, kids: [] }, ...kids] : kids;
    }

    if (name && kids.length > 0) {
      const contents = said(kids);
      const [ours, theirs] = [words(name).join(""), words(contents).join("")];
      const cutShort = name.endsWith("…") && theirs.startsWith(ours);
      if (kids.every(isInert) && says(name, contents)) kids = [];
      else if (cutShort && kids.every(isText)) {
        name = kids.map((k) => k.text!).join(" ");
        kids = [];
      } else if (plain && (cutShort || (says(contents, name) && (theirs === ours || NAMED_BY_CONTENT.has(n.role))))) name = "";
    }
    if (n.role === "hdg" && !name && kids.length > 1 && isText(kids[0]!)) name = kids.shift()!.text!;

    if (plain && !name) {
      const only = kids.length === 1 ? kids[0]! : undefined;
      if (kids.length === 0) return [];
      if (n.role === "superscript" && only && isText(only)) return [{ ...only, inline: true, text: `^${only.text!}` }];
      if (INLINE.has(n.role)) return kids.map((k) => (isText(k) ? { ...k, inline: true } : k));
      if (TRANSPARENT.has(n.role)) return kids;
      if (n.role === "row" && only) return isText(only) ? [{ ...only, mark: "row " }] : kids;
      if (n.role === "article" && only) return kids;
      if (n.role === "itm") return only && !isText(only) && only.kids.length === 0 ? kids : [{ mark: "- ", kids }];
      if (n.role === "hdg" && only?.line !== undefined) return [{ ...only, mark: `hdg ${only.mark ?? ""}` }];
    }
    if (plain && name && kids.length === 0 && JUST_TEXT.has(n.role)) return [{ text: name, kids, inline: INLINE.has(n.role) }];

    let line = n.role;
    if (name) line += ` "${escapeName(name)}"`;
    if (state?.val) {
      const val = truncate(oneLine(state.val), VAL_MAX);
      line += LOOKS_LIKE_A_LINE.test(val) || val.includes("[") ? `: "${escapeName(val)}"` : `: ${val}`;
    }
    if (state?.chk) line += state.chk === "mixed" ? " [-]" : " [x]";
    if (state?.dis) line += " [disabled]";
    if (state?.exp) line += " [+]";
    if (state?.sel) line += " [selected]";
    const news = aff.filter((a) => !impliedAff(n.role).includes(a) && !(a === "c" && PRESSABLE.has(n.role)));
    if (news.length > 0) line += ` [${news.join("")}]`;
    if (n.off === 1) line += " [off]";
    if (back !== undefined) line += ` +${back}c`;
    if (refs && !isRoot && (acts || back !== undefined)) line += ` #${n.id}`;
    return [{ line, name, acts: acts || state !== undefined, kids }];
  };

  const out: string[] = [];
  const print = (p: Piece, depth: number, before = ""): void => {
    const mark = before + (p.mark ?? "");
    if (p.line === undefined && p.text === undefined) {
      // A list item: its first line follows the dash, the others line up with it.
      const [first, ...rest] = p.kids;
      print(first!, depth, mark);
      for (const k of rest) print(k, depth + mark.length / 2);
      return;
    }
    const text = p.text === undefined ? p.line! : LOOKS_LIKE_A_LINE.test(p.text) ? `txt "${escapeName(p.text)}"` : p.text;
    out.push("  ".repeat(depth) + mark + text);
    // Under an item's first line, one step further in than the item's other lines.
    const dashes = mark.match(/- /g)?.length ?? 0;
    for (const k of p.kids) print(k, depth + dashes + 1);
  };
  for (const p of build(tree.root)) print(p, 0);
  return out.join("\n");
}
