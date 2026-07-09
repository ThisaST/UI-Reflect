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
import { AFF_ORDER } from "./prune.js";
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

/** Collapse newlines/tabs to spaces so a node always renders on one line. */
function oneLine(s: string): string {
  return s.replace(/[\r\n\t]+/g, " ").trim();
}

/** Escape a name for the `"…"` wrapper (embedded quotes only). */
function escapeName(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * A node an agent can act on: it either carries an explicit affordance or its
 * role implies one. Only these get a `#id` ref in `refs` mode.
 */
export function isActionable(n: UINode): boolean {
  return (n.aff?.length ?? 0) > 0 || impliedAff(n.role).length > 0;
}

/** Render one node to its single output line at the given tree depth. */
function renderLine(n: UINode, depth: number, refs: boolean): string {
  let line = "  ".repeat(depth) + n.role;

  const name = n.name ? truncate(oneLine(n.name), NAME_MAX) : "";
  if (name.length > 0) line += ` "${escapeName(name)}"`;

  const st = normalizeState(n.state);
  if (st) {
    // Value attaches directly to the name via a colon (ARIA-style):
    //   inp "Email": ada@example.com
    if (typeof st.val === "string" && st.val.length > 0) {
      line += `: ${truncate(oneLine(st.val), VAL_MAX)}`;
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
}

/**
 * Serialize a tree to the compact indentation text format. Deterministic:
 * DFS from the root, children in `ch` order, 2-space indent per depth.
 */
export function serializeText(tree: UITree, opts: SerializeTextOptions = {}): string {
  const refs = opts.refs ?? false;
  return walk(tree)
    .map(({ node, depth }) => renderLine(node, depth, refs))
    .join("\n");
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
