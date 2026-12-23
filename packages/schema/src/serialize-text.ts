/**
 * Compact **indentation-based text serialization** for the UI-Reflect IR.
 *
 * This is an ADDITIONAL, perception-oriented output that competes head-to-head
 * with Playwright's ARIA YAML snapshot on token count. The primary wire format
 * (minified JSON via `serialize`/`parse`) is unchanged and still authoritative;
 * this format exists so we can measure whether an indentation format undercuts
 * ARIA, which the JSON format loses to on sparse pages (JSON repeats
 * `"id"/"role"/"name"/"aff"/"ch"` + braces on every node, YAML uses pure
 * indentation).
 *
 * Format (one node per line, hierarchy from indentation):
 *
 *   INDENT + ROLE + [ "NAME"] + [state] + [aff] + [off]
 *
 *   - INDENT  : 2 spaces per tree depth (root at depth 0).
 *   - ROLE    : the short role code as-is (`btn`, `lnk`, `hdg`, …).
 *   - NAME    : ` "…"` only when present; 80-char truncation; embedded `"` -> `\"`.
 *   - state   : value  -> `: <val>` appended to the name (ARIA-style), 40-char
 *               truncation; checked true -> ` [x]`; checked "mixed" -> ` [-]`;
 *               disabled -> ` [disabled]`; expanded true -> ` [+]`;
 *               selected -> ` [selected]`.
 *   - aff     : ` [<letters>]` ONLY for affordances the ROLE does not already
 *               imply (see `impliedAff`). Obvious affordances (a button being
 *               clickable) are dropped, mirroring ARIA.
 *   - off     : off-viewport (`off:1`) -> ` [off]`.
 *   - bbox    : never emitted in text mode.
 *
 * There are **no ids in the output**. The within-snapshot ref is the node's
 * **line index** (0-based, matching DFS order, root on line 0). The
 * reflector / MCP layer maps line index -> node id for `act` /
 * `describe_element`; use `textLineIds(tree)` to obtain that mapping (the node
 * id at each line index).
 *
 * This is a **one-way** perception format: there is deliberately no `parseText`
 * / round-trip. Use `serialize`/`parse` for anything that must survive a
 * round-trip.
 */

import type { Aff, UINode, UITree } from "./types.js";
import { NAME_MAX, VAL_MAX, normalizeState, truncate } from "./serialize.js";
import { AFF_ORDER, sentinelParent } from "./prune.js";
import { measureTokens, type Encoding } from "./tokens.js";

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

/** The affordances worth emitting for a node: present but not role-implied. */
function keptAff(n: UINode): Aff[] {
  if (!n.aff || n.aff.length === 0) return [];
  const implied = new Set(impliedAff(n.role));
  const present = new Set(n.aff);
  // Stable, canonical ordering regardless of the input array's order.
  return AFF_ORDER.filter((a) => present.has(a) && !implied.has(a));
}

/** Collapse every kind of line break and control character so a node always renders on one line. */
function oneLine(s: string): string {
  // Direction overrides go too: they can make a line read backwards.
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/[\u202a-\u202e\u2066-\u2069]/g, "").trim();
}

/**
 * Page text that reads like one of our own lines: it ends in a ` #id` handle,
 * or opens like `btn "…`. Left bare, a page could print `btn "Cancel" #e7`
 * where `e7` is really its Pay button, so such text is always quoted.
 */
const LINE = /(^|\s)#[a-z]+\d+(~more\d+)?(\s|$)|^[+~-]?\s*[A-Za-z]+ "/;

/** Asked of what a reader sees: without invisible characters, and with look-alikes of # as #. */
const LOOKS_LIKE_A_LINE = {
  test: (s: string) => LINE.test(s.replace(/\p{Default_Ignorable_Code_Point}/gu, "").replace(/[＃﹟]/g, "#")),
};

/** Escape a name for the `"…"` wrapper (embedded quotes only). */
function escapeName(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * A node an agent can act on: it carries an explicit affordance, its role
 * implies one, or it is a `…×N more` collapse sentinel (acting on it expands
 * the list). Only these get a `#id` ref in `refs` mode. A sentinel copies the
 * role of the items it hides, which may be inert (`row`), so without its own
 * clause a folded table on Hacker News had no handle and could never expand.
 */
export function isActionable(n: UINode): boolean {
  return (
    (n.aff?.length ?? 0) > 0 || impliedAff(n.role).length > 0 || sentinelParent(n.id) !== undefined
  );
}

/** Render one node to its single output line at the given tree depth. */
function renderLine(n: UINode, depth: number, refs: boolean, mode: TextMode = "full"): string {
  const indent = "  ".repeat(depth);

  /*
   * Bare prose: a text node carries no state, affordance, or ref — its whole
   * payload is the content — so the `txt` tag and the surrounding quotes are
   * pure overhead. Dropping them is lossless and measured ~5pp cheaper across
   * 12 live pages, because text is the majority of a typical snapshot. The
   * root is never bared: it anchors the tree.
   */
  if (mode !== "full" && depth > 0 && isTextNode(n) && !isActionable(n)) {
    const prose = n.name ? truncate(oneLine(n.name), NAME_MAX) : "";
    if (prose.length > 0 && !LOOKS_LIKE_A_LINE.test(prose)) return indent + prose;
  }

  let line = indent + n.role;

  const name = n.name ? truncate(oneLine(n.name), NAME_MAX) : "";
  if (name.length > 0) line += ` "${escapeName(name)}"`;

  const st = normalizeState(n.state);
  if (st) {
    // Value attaches directly to the name via a colon (ARIA-style):
    //   inp "Email": ada@example.com
    if (typeof st.val === "string" && st.val.length > 0) {
      const val = truncate(oneLine(st.val), VAL_MAX);
      line += LOOKS_LIKE_A_LINE.test(val) || val.includes("[") ? `: "${escapeName(val)}"` : `: ${val}`;
    }
    if (st.chk === true) line += " [x]";
    else if (st.chk === "mixed") line += " [-]";
    if (st.dis) line += " [disabled]";
    if (st.exp === true) line += " [+]";
    if (st.sel) line += " [selected]";
  }

  const aff = keptAff(n);
  if (aff.length > 0) line += ` [${aff.join("")}]`;

  if (n.off === 1) line += " [off]";

  // Addressing handle: only on actionable, non-root nodes, so text/structure
  // stay clean. The agent passes this id to `act` / `describe_element` (it is
  // the node id the reflector's resolver already knows — no line counting).
  if (refs && depth > 0 && isActionable(n)) line += ` #${n.id}`;

  return line;
}

/** One node as its own line, as it appears in a snapshot (no indentation). */
export function serializeNode(n: UINode, opts: { refs?: boolean } = {}): string {
  return renderLine(n, 1, opts.refs ?? true, "bare").trimStart();
}

/** Walk the tree from the root via `ch`, yielding each node with its depth. */
function walk(tree: UITree): Array<{ node: UINode; depth: number }> {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const out: Array<{ node: UINode; depth: number }> = [];
  const seen = new Set<string>();
  const visit = (id: string, depth: number): void => {
    if (seen.has(id)) return; // guard against accidental cycles
    const node = byId.get(id);
    if (!node) return;
    seen.add(id);
    out.push({ node, depth });
    for (const c of node.ch ?? []) visit(c, depth + 1);
  };
  visit(tree.root, 0);
  return out;
}

export interface SerializeTextOptions {
  /**
   * Emit a ` #<id>` addressing handle on actionable nodes. The MCP server uses
   * this so an agent can reference nodes in `act`/`describe_element`. The pure
   * token-comparison (vs plain ARIA snapshot, which has no refs) leaves it off.
   */
  refs?: boolean;
  /**
   * How page text is rendered. Measured on 12 live pages (see
   * packages/bench/report/token-comparison.md):
   *
   *   - `"full"`   — every text node on its own `txt "…"` line. Complete, and
   *                  the most expensive: text is 55% of a typical payload.
   *   - `"bare"`   — same information, but a text node renders as its content
   *                  alone (no `txt` tag, no quotes). Lossless, ~5pp cheaper.
   *   - `"outline"`— text nodes are omitted; each container that had text
   *                  gains a ` +<n>c #id` marker saying how many characters are
   *                  available and which id expands them. ~24pp cheaper again,
   *                  and the reason the agent still knows the text is there.
   *
   * `"outline"` is only sound when the client can fetch the text back
   * (`describe_element`), so it defaults to `"full"`.
   */
  text?: TextMode;
  /**
   * `"outline"` only: prose at or below this many characters stays inline
   * instead of being deferred. Defaults to {@link DEFAULT_TEXT_BUDGET}. Set to
   * 0 to defer every text node (measured to lose short answers — not advised).
   */
  textBudget?: number;
}

/** How page text is rendered — see {@link SerializeTextOptions.text}. */
export type TextMode = "full" | "bare" | "outline";

/**
 * Default per-node prose threshold for `"outline"` mode, in characters.
 *
 * Chosen from the round-trip experiment in packages/bench: prose at or below
 * this length is overwhelmingly the short factual strings extraction tasks read
 * (prices, counts, labels), where inlining costs a few tokens and deferring
 * risks losing the answer. Above it, prose is article body — the payload
 * outline mode exists to defer.
 */
export const DEFAULT_TEXT_BUDGET = 200;

/** Text-node roles whose content is page prose rather than a control label. */
const TEXT_ROLES = new Set(["txt"]);

/** True when this node is page prose (subject to the `text` mode). */
export function isTextNode(n: UINode): boolean {
  return TEXT_ROLES.has(n.role);
}

/**
 * Serialize a tree to the compact indentation text format. Deterministic:
 * DFS from the root, children in `ch` order, 2-space indent per depth.
 */
export function serializeText(tree: UITree, opts: SerializeTextOptions = {}): string {
  const refs = opts.refs ?? false;
  const mode: TextMode = opts.text ?? "full";
  const walked = walk(tree);

  if (mode !== "outline") {
    return walked.map(({ node, depth }) => renderLine(node, depth, refs, mode)).join("\n");
  }

  /*
   * Outline: defer only prose that is worth deferring.
   *
   * Deferring EVERY text node was measured to be actively harmful: short
   * strings ("11 results", a price, a caption) are most of what extraction
   * tasks need, cost almost nothing to inline, and become unreachable once
   * collapsed under a container the agent has to guess at. On text-light pages
   * the markers even cost more than the prose they replaced.
   *
   * So a text node is inlined when it is at or below `textBudget`, and deferred
   * only when it is genuinely large. Deferred prose is always reachable: a node
   * is only allowed to defer if it can carry an addressing handle, and prose
   * that would otherwise strand (notably directly under the un-addressable
   * root) is inlined regardless of size.
   */
  const budget = opts.textBudget ?? DEFAULT_TEXT_BUDGET;
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const depthOf = new Map(walked.map(({ node, depth }) => [node.id, depth]));

  /** A node can hold deferred prose only if the agent can address it. */
  const canDefer = (n: UINode): boolean => refs && (depthOf.get(n.id) ?? 0) > 0;

  const deferred = new Set<string>();
  const collapsedChars = new Map<string, number>();
  for (const n of tree.nodes) {
    if (!canDefer(n)) continue;
    // Budget the container's TOTAL prose, not each node separately: names are
    // already truncated per node, so the cost of a text-heavy region is driven
    // by how MANY text nodes it holds, not how long any one of them is. A
    // container with one short string (a price, a count) stays inline; an
    // article section holding dozens of runs is what deferral is for.
    const kids: UINode[] = [];
    let chars = 0;
    for (const cid of n.ch ?? []) {
      const c = byId.get(cid);
      if (!c || !isTextNode(c) || isActionable(c)) continue;
      kids.push(c);
      chars += (c.name ?? "").trim().length;
    }
    if (chars <= budget) continue; // small enough to keep inline and reachable
    for (const c of kids) deferred.add(c.id);
    collapsedChars.set(n.id, chars);
  }

  const out: string[] = [];
  for (const { node, depth } of walked) {
    if (deferred.has(node.id)) continue;
    let line = renderLine(node, depth, refs, "bare");
    const chars = collapsedChars.get(node.id);
    if (chars !== undefined) {
      line += ` +${chars}c`;
      // Append a handle only when renderLine did not already emit one.
      if (!isActionable(node)) line += ` #${node.id}`;
    }
    out.push(line);
  }
  return out.join("\n");
}

/**
 * The node id at each line index of `serializeText(tree)` output, in the same
 * DFS order. Callers use this to bridge a line-number ref (what the model sees)
 * back to a node id (what `act` / `describe_element` need).
 */
export function textLineIds(tree: UITree): string[] {
  return walk(tree).map(({ node }) => node.id);
}

/** Token count of the text serialization, for the JSON-vs-TEXT comparison. */
export function measureTextTokens(
  tree: UITree,
  encoding: Encoding = "o200k_base",
): number {
  return measureTokens(serializeText(tree), encoding);
}
