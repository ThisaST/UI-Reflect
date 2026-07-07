/**
 * Snapshot diffing for the UI-Reflect IR — the flagship multi-turn token saver.
 *
 * After an action, an agent asks for a diff, not a full snapshot. We match nodes
 * across snapshots by a (role, name, structural-path) heuristic. When a match is
 * ambiguous we prefer emitting rm+add over a wrong match — a wrong match would
 * silently mislead the agent, an rm+add merely costs a few tokens.
 *
 * IMPORTANT: node IDs are NOT stable across snapshots. `ch` entries therefore
 * reference the id the client already holds (the previous-snapshot id) so the
 * client can apply the change to the tree it has. `add` nodes carry their new
 * (next-snapshot) ids.
 */

import type { UIDiff, UINode, UITree } from "./types.js";

/**
 * Structural identity key: role + path of child indices from root.
 *
 * We deliberately DON'T include `name` in the identity — a node whose label
 * changes ("Submit" → "Submitting…") is the same node in the same place and
 * must diff as a field change, not a remove+add. `name` differences are
 * reported by `changedFields`. If two nodes ever share role+path (impossible in
 * a well-formed tree, but guarded downstream) the key is dropped so they fall
 * back to rm+add rather than a wrong match.
 */
function pathKeys(tree: UITree): Map<string, string> {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const keyOf = new Map<string, string>();

  const walk = (id: string, path: string): void => {
    const node = byId.get(id);
    if (!node) return;
    const key = `${node.role} ${path}`;
    keyOf.set(id, key);
    const ch = node.ch ?? [];
    for (let i = 0; i < ch.length; i++) walk(ch[i]!, `${path}.${i}`);
  };
  walk(tree.root, "0");
  return keyOf;
}

/** Fields compared when deciding whether a matched node changed. */
function changedFields(
  prev: UINode,
  next: UINode,
): (Partial<Omit<UINode, "id">>) | null {
  const out: Partial<Omit<UINode, "id">> = {};
  let changed = false;

  const j = (v: unknown) => JSON.stringify(v ?? null);
  if (prev.role !== next.role) {
    out.role = next.role;
    changed = true;
  }
  if ((prev.name ?? "") !== (next.name ?? "")) {
    out.name = next.name;
    changed = true;
  }
  if (j(prev.bbox) !== j(next.bbox)) {
    out.bbox = next.bbox;
    changed = true;
  }
  if (j(prev.state) !== j(next.state)) {
    out.state = next.state;
    changed = true;
  }
  if (j(prev.aff) !== j(next.aff)) {
    out.aff = next.aff;
    changed = true;
  }
  if (j(prev.off) !== j(next.off)) {
    out.off = next.off;
    changed = true;
  }
  return changed ? out : null;
}

/**
 * Compute the diff that moves a client from `prev` to `next`.
 *
 * Matching is by structural key; a key present in both is a match. Duplicate
 * keys (genuinely ambiguous) are treated as rm+add on both sides.
 */
export function computeDiff(prev: UITree, next: UITree): UIDiff {
  const prevKeys = pathKeys(prev);
  const nextKeys = pathKeys(next);

  // Reverse maps, dropping any key that occurs more than once (ambiguous).
  const prevByKey = uniqueByKey(prevKeys);
  const nextByKey = uniqueByKey(nextKeys);

  const prevById = new Map(prev.nodes.map((n) => [n.id, n]));
  const nextById = new Map(next.nodes.map((n) => [n.id, n]));

  const matchedNextIds = new Set<string>();
  const matchedPrevIds = new Set<string>();
  const ch: NonNullable<UIDiff["ch"]> = [];

  for (const [key, prevId] of prevByKey) {
    const nextId = nextByKey.get(key);
    if (nextId === undefined) continue; // removed → handled below
    matchedPrevIds.add(prevId);
    matchedNextIds.add(nextId);

    const delta = changedFields(prevById.get(prevId)!, nextById.get(nextId)!);
    if (delta) ch.push({ id: prevId, ...delta });
  }

  const add: UINode[] = next.nodes.filter((n) => !matchedNextIds.has(n.id));
  const rm: string[] = prev.nodes
    .filter((n) => !matchedPrevIds.has(n.id))
    .map((n) => n.id);

  const diff: UIDiff = { v: next.v };
  if (add.length) diff.add = add;
  if (rm.length) diff.rm = rm;
  if (ch.length) diff.ch = ch;
  return diff;
}

function uniqueByKey(keyOf: Map<string, string>): Map<string, string> {
  const seenOnce = new Map<string, string>();
  const dup = new Set<string>();
  for (const [id, key] of keyOf) {
    if (seenOnce.has(key)) dup.add(key);
    else seenOnce.set(key, id);
  }
  for (const key of dup) seenOnce.delete(key);
  return seenOnce; // key → id, ambiguous keys removed
}

/**
 * Apply a diff to the previous tree, producing the next tree. Used by clients
 * and by tests. `ch` entries are keyed by the id the client holds (prev id).
 */
export function applyDiff(prev: UITree, diff: UIDiff): UITree {
  if (diff.reset) {
    // A reset diff carries a full snapshot as its `add` payload.
    const nodes = diff.add ?? [];
    return { v: diff.v, root: nodes[0]?.id ?? prev.root, nodes };
  }

  const rm = new Set(diff.rm ?? []);
  const changes = new Map((diff.ch ?? []).map((c) => [c.id, c]));

  const nodes: UINode[] = [];
  for (const n of prev.nodes) {
    if (rm.has(n.id)) continue;
    const c = changes.get(n.id);
    if (c) {
      const { id: _ignore, ...delta } = c;
      nodes.push({ ...n, ...delta });
    } else {
      nodes.push(n);
    }
  }
  for (const a of diff.add ?? []) nodes.push(a);

  return { v: diff.v, root: prev.root, nodes };
}
