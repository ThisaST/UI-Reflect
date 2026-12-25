/**
 * What every way of writing the tree as text shares: what a role already says
 * about itself, and how page text is kept from passing for one of our lines.
 */

import type { Aff } from "./types.js";

/**
 * Affordances a role already implies, and which are therefore dropped from the
 * text output (ARIA does the same — it never annotates a button as clickable).
 *
 * The fully-implied control roles imply click + focus (+ typeable for inputs);
 * `itm` implies click only (a clickable list item). Note `h` (hoverable-reveals
 * / menus) is intentionally never implied, so menu triggers still surface.
 */
const IMPLIED_AFF: Readonly<Record<string, readonly Aff[]>> = {
  btn: ["c", "f"],
  lnk: ["c", "f"],
  inp: ["t", "c", "f"],
  chk: ["c", "f"],
  rad: ["c", "f"],
  sel: ["c", "f"],
  tab: ["c", "f"],
  itm: ["c"],
};

/** Affordance codes the given role already implies (empty when none). */
export function impliedAff(role: string): readonly Aff[] {
  return IMPLIED_AFF[role] ?? [];
}

/** Collapse every kind of line break and control character so a node always renders on one line. */
export function oneLine(s: string): string {
  // Direction overrides go too: they can make a line read backwards.
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/[\u202a-\u202e\u2066-\u2069]/g, "").trim();
}

/**
 * Page text that reads like one of our own lines: it ends in a ` #id` handle,
 * or opens like `btn "…` or `hdg lnk "…`. Left bare, a page could print `btn "Cancel" #e7`
 * where `e7` is really its Pay button, so such text is always quoted.
 */
const LINE = /(^|\s)#[a-z]+\d+(~more\d+)?(\s|$)|^[+~-]?\s*([A-Za-z]+ ){1,2}"/;

/** Asked of what a reader sees: without invisible characters, and with look-alikes of # as #. */
export const LOOKS_LIKE_A_LINE = {
  test: (s: string) => LINE.test(s.replace(/\p{Default_Ignorable_Code_Point}/gu, "").replace(/[＃﹟]/g, "#")),
};

/** Escape a name for the `"…"` wrapper (embedded quotes only). */
export function escapeName(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
