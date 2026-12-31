/**
 * Finding elements by the way a snapshot writes them.
 *
 *   #e12                     the id itself
 *   btn "Save"               role and full name (case ignored if nothing fits exactly)
 *   button "Save"            the ARIA name of a role works too
 *   dialog                   a role alone; put a text in quotes if it is also a role
 *   btn "Save*"              * stands for anything, also in plain words
 *   * "Save"                 any role
 *   btn "Save" [disabled]    with a state: disabled enabled x unchecked + collapsed selected
 *   inp "Email": a@b.co      with a value
 *   row "Ada*" > btn "Edit"  inside something else; an element without a name of
 *                            its own (most rows and list items) goes by the text in it
 *   row "*Ada*Admin*"        a row's or item's texts in page order: * also stands for
 *                            what lies between two cells, words never run on into the next
 *   row "Ada | Admin*"       cells side by side, as the snapshot prints them
 *   any words                text that appears anywhere, as whole words
 *   row "*" x25              exactly 25 of them (checks only)
 */

import { isRoleCode, serializeText, toRoleCode, type UINode, type UITree } from "@ui-reflect/schema";
import { ActionError } from "./errors.js";

/** Several elements fit where one was asked for. */
export class SeveralError extends ActionError {
  constructor(readonly nodes: UINode[], hint = "") {
    super(
      `${nodes.length} elements fit: ${nodes.slice(0, 8).map((n) => `#${n.id}`).join(", ")}${nodes.length > 8 ? ", …" : ""}. ` +
        'Use one id, or narrow it with a container: row "Ada*" > btn "Edit"' +
        hint,
    );
  }
}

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

/** ARIA roles without a short code. */
const ARIA = new Set(
  ("alert article banner blockquote caption complementary contentinfo definition deletion directory emphasis feed figure group insertion log main marquee math menubar " +
    "menuitem menuitemcheckbox menuitemradio meter option progressbar radiogroup region rowgroup scrollbar search sectionheader sectionfooter separator slider spinbutton " +
    "status strong subscript superscript switch tablist tabpanel timer toolbar tooltip tree treegrid treeitem").split(" "),
);
/** The same, but more likely meant as text when written alone, plus what Chrome calls things. */
const OTHER = new Set(
  ("application code comment document generic mark none note paragraph presentation suggestion term time figcaption " +
    "Abbr Audio Canvas ColorWell Date DateTime DescriptionList DescriptionListDetail DescriptionListTerm Details DisclosureTriangle DisclosureTriangleGrouped EmbeddedObject " +
    "Figcaption FooterAsNonLandmark HeaderAsNonLandmark Iframe IframePresentational ImageMap InputTime Legend LineBreak ListGrid ListMarker MenuListOption MenuListPopup " +
    "PdfRoot PluginObject Pre RootWebArea Ruby RubyAnnotation Section SvgRoot Video WebArea WebView").split(" "),
);

/** The role as a snapshot writes it; undefined when there is no such role, so a typo cannot make `gone` pass. */
function roleCode(word: string): string | undefined {
  for (const w of [word, word.toLowerCase()]) {
    const code = toRoleCode(w);
    if (isRoleCode(code) || ARIA.has(w) || OTHER.has(w) || /^(MathML|Graphics|graphics-|Doc)/.test(w)) return code;
  }
  return undefined;
}
/** A role standing alone, as in `gone: dialog`. Lower case only: "Search" is a text. */
const bareRole = (word: string) =>
  /^[a-z]+$/.test(word) ? word !== "text" && (word === "generic" || ARIA.has(word) || isRoleCode(toRoleCode(word))) : word === "Iframe" || (/[a-z][A-Z]/.test(word) && OTHER.has(word));

const unescape = (s: string) => s.replace(/\\(["\\])/g, "$1");

function parsePart(src: string): Part {
  // A line copied from a snapshot may open a list item, or be a heading's only link.
  const copied = /^(?:- )*(?:hdg (?=[A-Za-z]+ ["#]))?/.exec(src.trim())![0];
  if (copied) {
    const part = parsePart(src.trim().slice(copied.length));
    if (part.words === undefined) return part;
  }
  const s = src.trim();
  const id = /^#([a-z]+\d+)$/.exec(s);
  if (id) return { id: id[1], flags: [] };
  // role ["name"] [: value] [flags] [#id]
  const m = /^([A-Za-z]+|\*(?=\s*["[:]))?\s*(?:"((?:[^"\\]|\\.)*)")?\s*(?::\s*(?:"((?:[^"\\]|\\.)*)"|([^[]*?)))?\s*((?:\[[^\]]*\]\s*)*)(?:#([a-z]+\d+))?$/.exec(s);
  const structured = m && (m[2] !== undefined || m[5] || m[3] !== undefined || (m[1] && bareRole(m[1])));
  if (!structured) return { words: s, flags: [] };
  // "[HR One]" and "Draft [Old]" are texts; "[disabled]" is a state. With a role,
  // quotes or an id it is meant as a state, and a typo in one must not pass for text.
  const states = [...(m[5] ?? "").matchAll(/\[([^\]]*)\]/g)].map((f) => f[1]!.trim());
  if (states.some((f) => !(f in FLAGS)) && m[2] === undefined && m[3] === undefined && !m[6] && (!m[1] || (states.every((f) => !(f in FLAGS)) && !roleCode(m[1])))) return { words: s, flags: [] };
  const any = m[1] === "*";
  const role = any ? undefined : m[1] && roleCode(m[1]);
  if (m[1] && !any && !role) throw new ActionError(`unknown role before the quotes; use one as the snapshot writes it (btn, lnk, inp, chk, sel, hdg, row, itm, …), or the quoted name alone`);
  const flags = states.filter((f) => !/^([ctsfh]+|off)$/.test(f)); // what it can do, not how it is
  for (const f of flags) if (!(f in FLAGS)) throw new ActionError(`unknown state in brackets; use one of: ${Object.keys(FLAGS).join(", ")}`);
  const value = m[3] !== undefined ? unescape(m[3]) : m[4]?.trim() || undefined;
  return { id: m[6], role, name: m[2] === undefined ? undefined : unescape(m[2]), value, flags };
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
  // Nor is "$5" in "-$5".
  if (/^(\p{Sc}\s?)?\d/u.test(hay.slice(i, end)) && /(^|[^\p{L}\p{N}%)\p{Sc}]|(^|\D)\p{Sc})[-\u2212\u2013](\p{Sc}\s?)?$/u.test(hay.slice(0, i))) return true;
  if (digit(hay[i])) {
    if ((before === "," || before === ".") && digit(hay[i - 2])) return true;
  }
  return digit(hay[end - 1]) && (after === "," || after === ".") && digit(hay[end + 1]);
}
const glob = (pattern: string, flags = "") =>
  new RegExp(`^${norm(pattern).split(/[*…]/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, `su${flags}`);

function wordsIn(text: string, words: string): boolean {
  const hay = norm(text);
  if (literallyIn(hay, norm(words))) return true;
  // "Loading*", or a line copied from a snapshot that cut it short with "…".
  // Taken literally only, `gone: Loading*` would be true of every page.
  const pieces = norm(words).split(/[*…]+/).map((p) => p.trim());
  if (pieces.length < 2 || !pieces.some((p) => LETTER.test(p))) return false;
  const esc = (p: string) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const edge = (p: string, side: "<!" | "!") => (LETTER.test((side === "!" ? p.at(-1) : p[0]) ?? "") ? `(?${side}[\\p{L}\\p{N}])` : "");
  // Never across \0, which keeps texts apart that only stand side by side.
  const re = new RegExp(edge(pieces[0]!, "<!") + pieces.map(esc).join("[^\\0]*") + edge(pieces.at(-1)!, "!"), "gu");
  for (let m = re.exec(hay); m; m = re.exec(hay)) {
    if (!splitsNumber(hay, m.index, m.index + m[0].length)) return true;
    re.lastIndex = m.index + 1;
  }
  return false;
}

const LETTER = /[\p{L}\p{N}]/u;

function literallyIn(hay: string, want: string): boolean {
  const letter = LETTER;
  for (let i = hay.indexOf(want); i !== -1; i = hay.indexOf(want, i + 1)) {
    if (splitsNumber(hay, i, i + want.length)) continue;
    const before = hay[i - 1];
    const after = hay[i + want.length];
    // "3 items" must not be found in "13 items".
    if (!(before && letter.test(before) && letter.test(want[0]!)) && !(after && letter.test(after) && letter.test(want.at(-1)!))) return true;
  }
  return false;
}

/**
 * The texts in an element, in page order. A cell and the text that names it say
 * the same thing, so it counts once.
 */
export function textsIn(n: UINode, byId: ReadonlyMap<string, UINode>): string[] {
  const out: string[] = [];
  const visit = (id: string, said: string) => {
    const c = byId.get(id);
    if (!c) return;
    const name = norm(c.name ?? "");
    if (name && !said.includes(name)) out.push(name);
    for (const x of c.ch ?? []) visit(x, name || said);
  };
  for (const c of n.ch ?? []) visit(c, norm(n.name ?? ""));
  return out;
}

/** One thing made of several texts. A table or a page is many things. */
const ENTRY = new Set("row itm article option treeitem".split(" "));

/** Like a name with wildcards, but over the texts of an entry; no word may span two of them. */
function fitsAcross(texts: string[], name: string, flags: string): boolean {
  const pieces = norm(name).split(/[*…]/);
  if (pieces.filter((p) => p.trim()).length < 2) return false;
  const esc = pieces.map((p) => p.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?:^|\0)${esc.join(".*")}(?:\0|$)`, `su${flags}`).test(texts.join("\0"));
}

/** The cells of a row: `\0` between two of them, `\x01` between texts that share one. */
function cellsOf(row: UINode, byId: ReadonlyMap<string, UINode>): string {
  const cells = (row.ch ?? []).flatMap((id) => {
    const c = byId.get(id);
    if (!c) return [];
    const texts = [...(c.name ? [norm(c.name)] : []), ...textsIn(c, byId)];
    return [texts.reduce((a, t) => a + (a === "" || /^[,.;:!?)\]]/.test(t) || /[([]$/.test(a) ? "" : "\x01") + t, "")];
  });
  return cells.join("\0").replace(/\s*\|\s*/g, "\0");
}

/** A nameless row the way a snapshot prints it and a pattern takes it. */
export const rowText = (row: UINode, byId: ReadonlyMap<string, UINode>): string =>
  norm(cellsOf(row, byId).replace(/^\0+|\0+$/g, "").replace(/\x01/g, " ").replace(/\0/g, " | "));

/** `Ada | Admin*`: whole cells side by side, anywhere in the row. */
function fitsCells(row: UINode, name: string, flags: string, byId: ReadonlyMap<string, UINode>): boolean {
  const esc = norm(name).replace(/\s*\|\s*/g, "\0").split(/[*…]/).map((p) => p.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[ \x01]"));
  return new RegExp(`(?:^|[\0\x01])${esc.join(".*")}(?:[\0\x01]|$)`, `su${flags}`).test(cellsOf(row, byId));
}

type How = "literal" | "exact" | "ignoreCase";

function fits(n: UINode, p: Part, how: How, within: (n: UINode) => UINode[], byId: ReadonlyMap<string, UINode>): boolean {
  if (p.id !== undefined && n.id !== p.id) return false;
  if (p.words !== undefined) return wordsIn(n.name ?? "", p.words) || wordsIn(n.state?.val ?? "", p.words);
  // A field that suggests as you type turns from `inp` into `sel` when it is used.
  if (p.role !== undefined && n.role !== p.role && !(p.role === "inp" && how === "ignoreCase" && n.aff?.includes("t"))) return false;
  const f = how === "ignoreCase" ? "i" : "";
  if (p.name !== undefined) {
    const re = how === "literal" ? { test: (s: string) => s === norm(p.name!) } : glob(p.name, f);
    const own = norm(n.name ?? "");
    const inside = () => within(n).some((c) => re.test(norm(c.name ?? ""))) || (how !== "literal" && ENTRY.has(n.role) && fitsAcross(textsIn(n, byId), p.name!, f));
    const cells = () => how !== "literal" && p.role === "row" && n.role === "row" && p.name!.includes("|") && fitsCells(n, p.name!, f, byId);
    if (!re.test(own) && !(own === "" && p.role !== undefined && inside()) && !cells()) return false;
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
      scope = scope.filter((n) => fits(n, part, how, within, byId));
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
  // <li role=menuitem><a>Save</a></li>: one thing to press, in two layers.
  const inner = (n: UINode): Set<string> => {
    const out = new Set<string>();
    for (const todo = [...(n.ch ?? [])]; todo.length; ) {
      const id = todo.pop()!;
      out.add(id);
      todo.push(...(byId.get(id)?.ch ?? []));
    }
    return out;
  };
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  if (usable.length > 0) {
    // "Trim bowls" is what a text says in full, and only the end of `btn "Delete Trim bowls"`.
    // What begins with it, or is a field that a text beside it names, is what was meant.
    const words = norm(pattern.parts.at(-1)!.words ?? "").toLowerCase();
    const says = (n: UINode) => norm(n.name ?? "").toLowerCase();
    const whole = (n: UINode) => says(n) === words;
    const field = (n: UINode) => n.aff?.includes("t") || /^(inp|sel|chk|rad)$/.test(n.role);
    if (words && !usable.some((n) => says(n).startsWith(words) || field(n))) {
      const inUse = new Set(usable.flatMap((n) => [...inner(n)]));
      const apart = hits.filter((n) => whole(n) && !inUse.has(n.id));
      if (apart.length > 0) throw new SeveralError([...apart, ...usable], `. In quotes, as '"Name"', it means only what is called exactly that`);
    }
    hits = usable;
  }
  if (hits.length === 0) return "none";
  if (hits.length > 1 && hits.every((n, i) => i === 0 || (n.name === hits[0]!.name && inner(hits[i - 1]!).has(n.id)))) return hits[0]!;
  if (hits.length > 1) throw new SeveralError(hits);
  return hits[0]!;
}

/**
 * What sets each of several like elements apart: the texts of the largest part
 * of the page that holds it and none of the others, such as its row or card.
 * Without one, the heading it comes after.
 */
export function tellApart(tree: UITree, hits: UINode[]): { n: UINode; home?: UINode; texts: string[]; after?: UINode }[] {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const parent = new Map(tree.nodes.flatMap((n) => (n.ch ?? []).map((c) => [c, n.id] as const)));
  const holding = new Map<string, number>();
  for (const h of hits) for (let id: string | undefined = h.id; id !== undefined; id = parent.get(id)) holding.set(id, (holding.get(id) ?? 0) + 1);
  return hits.map((n) => {
    let top = n;
    for (let id = parent.get(n.id); id !== undefined && holding.get(id) === 1; id = parent.get(id)) top = byId.get(id)!;
    const all = [...(top.name ? [norm(top.name)] : []), ...textsIn(top, byId)];
    const texts = top === n ? [] : all.filter((t) => t !== norm(n.name ?? "") && /[\p{L}\p{N}]/u.test(t)).slice(0, 3);
    if (texts.length) return { n, home: top, texts };
    return { n, texts, after: tree.nodes.slice(0, tree.nodes.indexOf(n)).filter((x) => x.role === "hdg" && x.name).at(-1) };
  });
}

/**
 * Text split over neighbours without a space, such as "3" and "h" for "3h".
 * Two words or two numbers side by side are taken for separate things: "Passed",
 * "0", "Failed", "3" in four tiles does not say "0 Failed".
 */
function inPieces(tree: UITree, words: string): boolean {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const alike = (a: string, b: string) => (/\d$/.test(a) && /^\d/.test(b)) || (/\p{L}$/u.test(a) && /^\p{L}/u.test(b));
  return tree.nodes.some((n) => {
    let run = "";
    for (const c of n.ch ?? []) {
      const child = byId.get(c);
      const text = child?.role === "txt" && !child.ch?.length ? (child.name ?? "") : "\0";
      run += (alike(run, text) ? "\0" : "") + text;
    }
    return wordsIn(run, words);
  });
}

/** Roles that sit inside a sentence. */
const INLINE = new Set("txt lnk btn generic strong emphasis code mark subscript superscript time insertion deletion Abbr".split(" "));

/**
 * Could a reader find this in a sentence made of several elements, such as
 * "Found <b>3</b> errors"? Joins generously, with and without spaces: enough to
 * doubt that a text is gone, not to say that it is there.
 */
function inSentence(tree: UITree, words: string): boolean {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const seen = new Map<string, string[] | null>();
  let found = false;
  /** The texts of an inline element in order, or null when it holds more than a sentence does. */
  const texts = (id: string): string[] | null => {
    if (seen.has(id)) return seen.get(id)!;
    seen.set(id, null);
    const n = byId.get(id);
    if (!n) return null;
    let run: string[] = [];
    let whole = INLINE.has(n.role);
    const end = () => {
      if (run.length > 1 && (wordsIn(run.join(""), words) || wordsIn(run.join(" "), words))) found = true;
      run = [];
    };
    for (const c of n.ch ?? []) {
      const t = texts(c);
      if (t) run.push(...t);
      else (end(), (whole = false));
    }
    const all = n.name ? [n.name] : run;
    end();
    const out = whole ? all : null;
    seen.set(id, out);
    return out;
  };
  texts(tree.root);
  return found;
}

/** Does the page satisfy one `gone` entry? */
export function isGone(tree: UITree, src: string): boolean {
  if (holds(tree, src)) return false;
  const { parts, count } = parsePattern(src);
  const words = parts.length === 1 && count === undefined ? parts[0]!.words : undefined;
  return words === undefined || !(inPieces(tree, words) || inSentence(tree, words));
}

const written = new WeakMap<UITree, string[]>();
/** Is it a line of the snapshot, or in one of its lines of text? Those may join several elements. */
function isShown(tree: UITree, src: string): boolean {
  let lines = written.get(tree);
  if (!lines) written.set(tree, (lines = serializeText(tree, { refs: true, text: "bare" }).split("\n").map(norm)));
  const want = norm(src);
  return lines.some((l) => l === want || (!want.includes('"') && !/(^|\s)[A-Za-z]+ "| #[a-z]+\d+$/.test(l) && wordsIn(l, want)));
}

/** Does the page satisfy one `expect` entry? */
export function holds(tree: UITree, src: string): boolean {
  // "Milk x2" and "Home > Shop" may simply be what the page says.
  if (!src.includes('"') && / > | [x×]\d+\s*$/.test(src) && tree.nodes.some((n) => wordsIn(n.name ?? "", src))) return true;
  const pattern = parsePattern(src);
  const n = findAll(tree, pattern).length;
  if (n === 0 && pattern.count === undefined && isShown(tree, src)) return true;
  if (pattern.count !== undefined) return n === pattern.count;
  const words = pattern.parts.length === 1 ? pattern.parts[0]!.words : undefined;
  return n > 0 || (words !== undefined && inPieces(tree, words));
}
