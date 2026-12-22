/**
 * Finding elements by the way a snapshot writes them.
 *
 *   #e12                     the id itself
 *   btn "Save"               role and full name (case ignored if nothing fits exactly)
 *   button "Save"            the ARIA name of a role works too
 *   btn "Save*"              * stands for anything
 *   btn "Save" [disabled]    with a state: disabled enabled x unchecked + collapsed selected
 *   inp "Email": a@b.co      with a value
 *   row "Ada*" > btn "Edit"  inside something else; an element without a name of
 *                            its own (most rows and list items) goes by the text in it
 *   any words                text that appears anywhere, as whole words
 *   row "*" x25              exactly 25 of them (checks only)
 */

import { isRoleCode, toRoleCode, type UINode, type UITree } from "@ui-reflect/schema";
import { ActionError } from "./errors.js";

interface Part {
  id?: string;
  words?: string;
  role?: string;
  name?: string;
  value?: string;
  flags: string[];
}

export interface Pattern {
  parts: Part[];
  count?: number;
}

const FLAGS: Record<string, (n: UINode) => boolean> = {
  disabled: (n) => !!n.state?.dis,
  enabled: (n) => !n.state?.dis,
  x: (n) => n.state?.chk === true,
  checked: (n) => n.state?.chk === true,
  "-": (n) => n.state?.chk === "mixed",
  unchecked: (n) => !n.state?.chk,
  "+": (n) => n.state?.exp === true,
  expanded: (n) => n.state?.exp === true,
  collapsed: (n) => !n.state?.exp,
  selected: (n) => !!n.state?.sel,
  unselected: (n) => !n.state?.sel,
  empty: (n) => !n.state?.val,
};

/** Roles a snapshot can show besides the short codes. A misspelt one must not make `gone` pass. */
const ROLES = new Set(
  ("alert article banner blockquote caption code complementary contentinfo definition deletion emphasis feed figure generic Iframe insertion log main marquee " +
    "math menubar menuitem menuitemcheckbox menuitemradio meter note option paragraph progressbar region rowgroup scrollbar search sectionheader sectionfooter separator " +
    "slider spinbutton status strong subscript superscript switch tablist tabpanel term time timer toolbar tooltip tree treegrid treeitem " +
    "Audio Video Canvas DescriptionList Details DisclosureTriangle DisclosureTriangleGrouped Legend Figcaption EmbeddedObject PluginObject Pre Section Abbr Date DateTime InputTime ColorWell MenuListPopup application").split(" "),
);
const known = (role: string) => isRoleCode(role) || ROLES.has(role) || isRoleCode(toRoleCode(role));

const unescape = (s: string) => s.replace(/\\(["\\])/g, "$1");

function parsePart(src: string): Part {
  const s = src.trim();
  const id = /^#([a-z]+\d+)$/.exec(s);
  if (id) return { id: id[1], flags: [] };
  // role ["name"] [: value] [flags] [#id]
  const m = /^([A-Za-z]+)?\s*(?:"((?:[^"\\]|\\.)*)")?\s*(?::\s*(?:"((?:[^"\\]|\\.)*)"|([^[]*?)))?\s*((?:\[[^\]]*\]\s*)*)(?:#([a-z]+\d+))?$/.exec(s);
  const structured = m && (m[2] !== undefined || m[5] || m[3] !== undefined || (m[1] && /^(btn|lnk|inp|chk|rad|sel|img|txt|hdg|lst|itm|tbl|row|cel|nav|frm|dlg|tab|grp|doc|option|alert|status|switch|slider|menuitem|spinbutton)$/.test(m[1])));
  if (!structured) return { words: s, flags: [] };
  if (m[1] && !known(m[1])) throw new ActionError(`unknown role before the quotes; use one as the snapshot writes it (btn, lnk, inp, sel, row, …), or the quoted name alone`);
  const flags = [...(m[5] ?? "").matchAll(/\[([^\]]*)\]/g)].map((f) => f[1]!.trim());
  for (const f of flags) if (!(f in FLAGS)) throw new ActionError(`unknown state in brackets; use one of: ${Object.keys(FLAGS).join(", ")}`);
  const value = m[3] !== undefined ? unescape(m[3]) : m[4]?.trim() || undefined;
  return { id: m[6], role: m[1] && toRoleCode(m[1]), name: m[2] === undefined ? undefined : unescape(m[2]), value, flags };
}

/** Split on `>` outside quotes. */
function split(src: string): string[] {
  const out = [""];
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === "\\" && quoted) out[out.length - 1] += c + (src[++i] ?? "");
    else if (c === '"') (quoted = !quoted), (out[out.length - 1] += c);
    else if (c === ">" && !quoted && src[i - 1] === " " && src[i + 1] === " ") out.push("");
    else out[out.length - 1] += c;
  }
  return out;
}

export function parsePattern(src: string): Pattern {
  if (!src.trim()) throw new ActionError("empty element description");
  const n = /\s+[x×](\d+)\s*$/.exec(src);
  const body = n ? src.slice(0, n.index) : src;
  return { parts: split(body).map(parsePart), ...(n ? { count: Number(n[1]) } : {}) };
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
/** Is this comma, dot or minus part of a number? "500" is not in "1,500" or "-500". */
function splitsNumber(hay: string, i: number, end: number): boolean {
  const digit = (c: string | undefined) => c !== undefined && /\d/.test(c);
  const before = hay[i - 1];
  const after = hay[end];
  if (digit(hay[i])) {
    if ((before === "," || before === ".") && digit(hay[i - 2])) return true;
    if (before === "-" && !/[\p{L}\p{N}]/u.test(hay[i - 2] ?? " ")) return true;
  }
  return digit(hay[end - 1]) && (after === "," || after === ".") && digit(hay[end + 1]);
}
const glob = (pattern: string, flags = "") =>
  new RegExp(`^${norm(pattern).split(/[*…]/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, `su${flags}`);

function wordsIn(text: string, words: string): boolean {
  const hay = norm(text);
  const want = norm(words);
  const letter = /[\p{L}\p{N}]/u;
  for (let i = hay.indexOf(want); i !== -1; i = hay.indexOf(want, i + 1)) {
    if (splitsNumber(hay, i, i + want.length)) continue;
    const before = hay[i - 1];
    const after = hay[i + want.length];
    // "3 items" must not be found in "13 items".
    if (!(before && letter.test(before) && letter.test(want[0]!)) && !(after && letter.test(after) && letter.test(want.at(-1)!))) return true;
  }
  return false;
}

type How = "literal" | "exact" | "ignoreCase";

function fits(n: UINode, p: Part, how: How, within: (n: UINode) => UINode[]): boolean {
  if (p.id !== undefined && n.id !== p.id) return false;
  if (p.words !== undefined) return wordsIn(n.name ?? "", p.words) || wordsIn(n.state?.val ?? "", p.words);
  if (p.role !== undefined && n.role !== p.role) return false;
  const f = how === "ignoreCase" ? "i" : "";
  if (p.name !== undefined) {
    const re = how === "literal" ? { test: (s: string) => s === norm(p.name!) } : glob(p.name, f);
    const own = norm(n.name ?? "");
    if (!re.test(own) && !(own === "" && p.role !== undefined && within(n).some((c) => re.test(norm(c.name ?? ""))))) return false;
  }
  if (p.value !== undefined && !glob(p.value, f).test(norm(n.state?.val ?? ""))) return false;
  return p.flags.every((x) => FLAGS[x]!(n));
}

/** Every element the pattern describes, in page order. */
export function findAll(tree: UITree, pattern: Pattern): UINode[] {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const within = (n: UINode): UINode[] => {
    const out: UINode[] = [];
    const todo = [...(n.ch ?? [])];
    for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
      const c = byId.get(id);
      if (c) (out.push(c), todo.push(...(c.ch ?? [])));
    }
    return out;
  };
  // "Email*" may be a real label: read * as itself before reading it as a wildcard.
  for (const how of ["literal", "exact", "ignoreCase"] as const) {
    let scope: UINode[] = tree.nodes;
    pattern.parts.forEach((part, i) => {
      if (i > 0) {
        const inside = new Set<string>();
        for (const n of scope) for (const c of within(n)) inside.add(c.id);
        scope = tree.nodes.filter((n) => inside.has(n.id));
      }
      scope = scope.filter((n) => fits(n, part, how, within));
    });
    if (scope.length > 0) return scope;
  }
  return [];
}

/** The one element to act on. Several candidates is an error, never a guess. */
export function findOne(tree: UITree, src: string): UINode | "none" {
  const pattern = parsePattern(src);
  if (pattern.count !== undefined) throw new ActionError("a count (x3) only makes sense in expect, not as the element to act on");
  let hits = findAll(tree, pattern);
  // Prefer what can be used over the text inside it.
  const usable = hits.filter((n) => n.aff?.length);
  if (usable.length > 0) hits = usable;
  if (hits.length === 0) return "none";
  if (hits.length > 1) {
    throw new ActionError(
      `${hits.length} elements fit: ${hits.slice(0, 8).map((n) => `#${n.id}`).join(", ")}${hits.length > 8 ? ", …" : ""}. ` +
        'Use one id, or narrow it with a container: row "Ada*" > btn "Edit"',
    );
  }
  return hits[0]!;
}

/** Does the page satisfy one `expect` entry? */
export function holds(tree: UITree, src: string): boolean {
  const pattern = parsePattern(src);
  const n = findAll(tree, pattern).length;
  return pattern.count === undefined ? n > 0 : n === pattern.count;
}
