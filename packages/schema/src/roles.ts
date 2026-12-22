/**
 * Bidirectional map between ARIA roles and UI-Reflect short role codes.
 *
 * Unknown roles pass through verbatim in both directions — we never invent
 * roles, and any role without a short code keeps its full ARIA string.
 */

import type { RoleCode } from "./types.js";

/**
 * ARIA role (as reported by the accessibility tree) → short code.
 *
 * Several ARIA roles collapse to one code (e.g. `combobox`, `listbox`, and
 * `select` all map to `sel`). The reverse map picks the canonical ARIA role.
 */
export const ROLE_TO_CODE: Readonly<Record<string, RoleCode>> = {
  button: "btn",
  link: "lnk",
  textbox: "inp",
  searchbox: "inp",
  checkbox: "chk",
  radio: "rad",
  combobox: "sel",
  listbox: "sel",
  menu: "sel",
  img: "img",
  image: "img",
  StaticText: "txt",
  text: "txt",
  paragraph: "txt",
  LabelText: "txt",
  heading: "hdg",
  list: "lst",
  listitem: "itm",
  table: "tbl",
  grid: "tbl",
  row: "row",
  cell: "cel",
  gridcell: "cel",
  // Chrome's names for tables it takes for layout (small ones, mostly).
  LayoutTable: "tbl",
  LayoutTableRow: "row",
  LayoutTableCell: "cel",
  columnheader: "cel",
  rowheader: "cel",
  navigation: "nav",
  form: "frm",
  dialog: "dlg",
  alertdialog: "dlg",
  tab: "tab",
  group: "grp",
  RootWebArea: "doc",
  document: "doc",
  WebArea: "doc",
};

/** Canonical short code → ARIA role, for A2UI export and debugging. */
export const CODE_TO_ROLE: Readonly<Record<RoleCode, string>> = {
  btn: "button",
  lnk: "link",
  inp: "textbox",
  chk: "checkbox",
  rad: "radio",
  sel: "combobox",
  img: "img",
  txt: "StaticText",
  hdg: "heading",
  lst: "list",
  itm: "listitem",
  tbl: "table",
  row: "row",
  cel: "cell",
  nav: "navigation",
  frm: "form",
  dlg: "dialog",
  tab: "tab",
  grp: "group",
  doc: "document",
};

const CODE_SET = new Set<string>(Object.values(ROLE_TO_CODE));

/** Map an ARIA role to its short code, or return the role unchanged. */
export function toRoleCode(ariaRole: string): string {
  return ROLE_TO_CODE[ariaRole] ?? ariaRole;
}

/** Map a short code back to its canonical ARIA role, or return it unchanged. */
export function fromRoleCode(code: string): string {
  return CODE_TO_ROLE[code as RoleCode] ?? code;
}

/** True when the string is one of our known short role codes. */
export function isRoleCode(role: string): boolean {
  return CODE_SET.has(role);
}
