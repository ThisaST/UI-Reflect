/**
 * Compact serializer for the UI-Reflect IR.
 *
 * Primary wire format: minified JSON, array of nodes in DFS order (root first),
 * with the short keys from the schema and every default-valued field omitted.
 * Minified JSON beats TOON/YAML on nested, non-uniform trees — and UI trees are
 * exactly that. A pretty-printer is kept for debugging only.
 *
 * The single most important invariant, enforced by `omission.test.ts`: no field
 * is ever emitted at its default value.
 */

import type { UINode, UIState, UITree } from "./types.js";

/** Field limits (also applied by the pruner; enforced here defensively). */
export const NAME_MAX = 200;
export const VAL_MAX = 40;

/** Truncate to `max` chars, appending … when cut. */
export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}

/**
 * Reduce a state object to only its non-default entries. Returns `undefined`
 * when nothing survives (so `state` is omitted entirely).
 */
export function normalizeState(state: UIState | undefined): UIState | undefined {
  if (!state) return undefined;
  const out: UIState = {};
  if (state.chk === true || state.chk === "mixed") out.chk = state.chk;
  if (state.dis === true) out.dis = true;
  if (state.exp === true) out.exp = true;
  if (state.sel === true) out.sel = true;
  if (typeof state.val === "string" && state.val.length > 0) {
    out.val = truncate(state.val, VAL_MAX);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Project a node onto the minimal wire object: required `id`/`role`, plus any
 * field that is present and non-default. Key insertion order is fixed so that
 * serialized output is deterministic (stable token counts, clean diffs).
 */
export function toWire(node: UINode): Record<string, unknown> {
  const w: Record<string, unknown> = { id: node.id, role: node.role };

  if (node.name !== undefined && node.name.length > 0) {
    w.name = truncate(node.name, NAME_MAX);
  }
  if (node.bbox) w.bbox = node.bbox;

  const state = normalizeState(node.state);
  if (state) w.state = state;

  if (node.aff && node.aff.length > 0) w.aff = node.aff;
  if (node.ch && node.ch.length > 0) w.ch = node.ch;

  // src defaults to "ax" and is omitted then.
  if (node.src && node.src !== "ax") w.src = node.src;
  if (node.off === 1) w.off = 1;
  if (node.catalogRef !== undefined) w.catalogRef = node.catalogRef;

  return w;
}

/** Serialize a tree to the minified wire string (array of nodes). */
export function serialize(tree: UITree): string {
  return JSON.stringify(tree.nodes.map(toWire));
}

/** Serialize a bare node array (used by the diff `add` payload). */
export function serializeNodes(nodes: UINode[]): string {
  return JSON.stringify(nodes.map(toWire));
}

/**
 * Parse a wire string back into a tree. The root is, by convention, the first
 * node (the reflector emits DFS order, root first). `v` is carried by the
 * envelope, not the payload, so it defaults to 0 here.
 */
export function parse(str: string, v = 0): UITree {
  const nodes = JSON.parse(str) as UINode[];
  const root = nodes.length > 0 ? nodes[0]!.id : "root";
  return { v, root, nodes };
}

/** Human-readable serialization for debugging. Never sent on the wire. */
export function prettyPrint(tree: UITree): string {
  return JSON.stringify(tree.nodes.map(toWire), null, 2);
}
