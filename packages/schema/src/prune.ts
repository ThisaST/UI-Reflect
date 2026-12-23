/**
 * Canonical structural pruning for the UI-Reflect IR.
 *
 * These are the omission rules from `docs/schema-spec.md` that go beyond
 * field-level default omission (which lives in `serialize.ts`). The reflector
 * (`@ui-reflect/reflect-web`) reuses this so the wire tree is pruned exactly
 * once, in one place, and both sides agree.
 *
 * All functions are pure and free of any DOM/Node dependency — the reflect core
 * must stay transport-agnostic.
 */

import type { Aff, UINode, UITree } from "./types.js";
import { NAME_MAX, VAL_MAX, truncate } from "./serialize.js";

/** Roles that are pure structural wrappers with no semantics of their own. */
const WRAPPER_ROLES = new Set(["generic", "none", "presentation"]);

/**
 * Roles that are collapsible wrappers ONLY when nameless (and otherwise bare).
 * `grp` is a semantic container once it has a name; `txt` carries its text via
 * `name`, so a nameless `txt` is an empty paragraph/inline wrapper that real
 * pages (e.g. example.com) emit and that costs tokens in both formats.
 */
const NAMELESS_WRAPPER_ROLES = new Set(["grp", "txt"]);

/** How many identical siblings to keep before collapsing to a sentinel. */
export const DEDUP_THRESHOLD = 10;
/** How many to keep verbatim when collapsing. */
export const DEDUP_KEEP = 3;

interface Ctx {
  byId: Map<string, UINode>;
  /** parent id for every node, for reparenting during wrapper collapse */
  parentOf: Map<string, string>;
}

function buildCtx(tree: UITree): Ctx {
  const byId = new Map<string, UINode>();
  const parentOf = new Map<string, string>();
  for (const n of tree.nodes) byId.set(n.id, n);
  for (const n of tree.nodes) {
    for (const c of n.ch ?? []) parentOf.set(c, n.id);
  }
  return { byId, parentOf };
}

function hasState(n: UINode): boolean {
  const s = n.state;
  return (
    !!s &&
    (s.chk !== undefined ||
      s.dis !== undefined ||
      s.exp !== undefined ||
      s.sel !== undefined ||
      (typeof s.val === "string" && s.val.length > 0))
  );
}

function isActionable(n: UINode): boolean {
  return !!n.aff && n.aff.length > 0;
}

/** A wrapper is a semantic-free container safe to collapse. */
function isCollapsibleWrapper(n: UINode): boolean {
  const isWrapperRole =
    WRAPPER_ROLES.has(n.role) || (NAMELESS_WRAPPER_ROLES.has(n.role) && !n.name);
  if (!isWrapperRole) return false;
  if (n.name) return false;
  if (isActionable(n)) return false;
  if (hasState(n)) return false;
  return (n.ch?.length ?? 0) <= 1;
}

/**
 * Rule 2 — wrapper collapse. Drop `generic`/`none`/nameless-`grp`/nameless-`txt`
 * nodes that have no name, no affordance, no state, and ≤1 child; reparent the
 * child. Applied to a fixed point (collapsing one wrapper can expose another).
 */
function collapseWrappers(tree: UITree): UITree {
  const { byId, parentOf } = buildCtx(tree);
  const gone = new Set<string>();
  // One worklist instead of rescanning after every edit, which was quadratic
  // and took seconds on pages with thousands of wrappers.
  const queue = tree.nodes.map((n) => n.id);
  for (let i = 0; i < queue.length; i++) {
    const n = byId.get(queue[i]!)!;
    if (n.id === tree.root || gone.has(n.id) || !isCollapsibleWrapper(n)) continue;
    const parentId = parentOf.get(n.id);
    if (parentId === undefined) continue;
    const parent = byId.get(parentId)!;
    const at = parent.ch?.indexOf(n.id) ?? -1;
    if (at === -1) continue;
    const child = n.ch?.[0];
    parent.ch = [...parent.ch!.slice(0, at), ...(child ? [child] : []), ...parent.ch!.slice(at + 1)];
    if (child) parentOf.set(child, parentId);
    gone.add(n.id);
    // Losing a child can make the parent collapsible in turn.
    queue.push(parentId);
  }
  return { ...tree, nodes: tree.nodes.filter((n) => !gone.has(n.id)) };
}

/**
 * A pressable wrapper around one text is that text: `generic "Delete" [c]`
 * instead of a nameless line with "Delete" under it.
 */
function hoistOnlyText(tree: UITree): UITree {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const gone = new Set<string>();
  for (const n of tree.nodes) {
    if (n.name || !isActionable(n) || !(WRAPPER_ROLES.has(n.role) || NAMELESS_WRAPPER_ROLES.has(n.role)) || n.ch?.length !== 1) continue;
    const c = byId.get(n.ch[0]!);
    if (c?.role !== "txt" || !c.name || c.ch?.length || isActionable(c) || hasState(c)) continue;
    n.name = c.name;
    delete n.ch;
    gone.add(c.id);
  }
  return gone.size === 0 ? tree : { ...tree, nodes: tree.nodes.filter((n) => !gone.has(n.id)) };
}

/** Two siblings are "identical" for dedup if role, name and affordances match. */
function sameShape(a: UINode, b: UINode): boolean {
  if (a.role !== b.role) return false;
  if ((a.name ?? "") !== (b.name ?? "")) return false;
  return (a.aff ?? []).join("") === (b.aff ?? []).join("");
}

/** Sentinel ids are `<parentId>~more<seq>`; this returns `<parentId>`. */
const SENTINEL_RE = /^(.+)~more\d+$/;

/**
 * The parent id a collapse sentinel stands for, or undefined if `id` is not a
 * sentinel. Pass that parent id in `PruneOptions.expand` to get the list back
 * in full (the MCP server does this when an agent acts on the sentinel).
 */
export function sentinelParent(id: string): string | undefined {
  return SENTINEL_RE.exec(id)?.[1];
}

/**
 * Rule 4 — sibling dedup. For a run of >10 shape-identical children, keep the
 * first 3 and replace the rest with one sentinel `…×N more` node. Shape is the
 * child's OWN role/name/affordances, so a run of unnamed list items whose
 * links differ still collapses: the sentinel is a deferral, not proof the
 * hidden items are uninteresting. Parents listed in `expand` are left whole —
 * that is how a collapsed list is fetched (act on the sentinel's id).
 */
function dedupSiblings(input: UITree, expand: ReadonlySet<string> = new Set()): UITree {
  // Work on shallow copies of the parents: the loop below rewrites `ch`, and
  // prune() must never mutate the caller's tree.
  const tree: UITree = { ...input, nodes: input.nodes.map((n) => (n.ch ? { ...n } : n)) };
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const keep = new Set<string>();
  const sentinels: UINode[] = [];

  for (const parent of tree.nodes) {
    const ch = parent.ch;
    if (!ch || ch.length <= DEDUP_THRESHOLD) continue;
    if (expand.has(parent.id)) continue;

    const newCh: string[] = [];
    // Numbered per parent, so another list folding elsewhere on the page does
    // not change this one's sentinel id.
    let sentinelSeq = 0;
    let i = 0;
    while (i < ch.length) {
      const first = byId.get(ch[i]!);
      if (!first) {
        newCh.push(ch[i]!);
        i++;
        continue;
      }
      // Extend a run of shape-identical siblings.
      let j = i + 1;
      while (j < ch.length) {
        const sib = byId.get(ch[j]!);
        if (!sib || !sameShape(first, sib)) break;
        j++;
      }
      const runLen = j - i;
      if (runLen > DEDUP_THRESHOLD) {
        const kept = ch.slice(i, i + DEDUP_KEEP);
        for (const id of kept) {
          keep.add(id);
          newCh.push(id);
        }
        const hidden = runLen - DEDUP_KEEP;
        const sentinelId = `${parent.id}~more${sentinelSeq++}`;
        sentinels.push({
          id: sentinelId,
          role: first.role,
          name: `…×${hidden} more`,
        });
        newCh.push(sentinelId);
      } else {
        for (let k = i; k < j; k++) {
          keep.add(ch[k]!);
          newCh.push(ch[k]!);
        }
      }
      i = j;
    }
    parent.ch = newCh;
  }

  // Drop nodes that were collapsed into a sentinel (and their subtrees), then
  // add the sentinels. A node survives if it is still referenced.
  const referenced = new Set<string>([tree.root]);
  for (const n of tree.nodes) for (const c of n.ch ?? []) referenced.add(c);
  for (const s of sentinels) referenced.add(s.id);

  const surviving = tree.nodes.filter((n) => referenced.has(n.id));
  // Prune orphaned subtrees left behind by removed duplicates.
  const finalNodes = pruneUnreachable(
    { ...tree, nodes: [...surviving, ...sentinels] },
    keep,
  );
  return { ...tree, nodes: finalNodes };
}

/** Keep only nodes reachable from the root via `ch`. */
function pruneUnreachable(tree: UITree, _keep: Set<string>): UINode[] {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const order: UINode[] = [];
  const stack = [tree.root];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    const node = byId.get(id);
    if (!node) continue;
    seen.add(id);
    order.push(node);
    for (const c of node.ch ?? []) stack.push(c);
  }
  // Preserve original DFS ordering for determinism.
  return tree.nodes.filter((n) => seen.has(n.id));
}

/**
 * Rule 3 — drop invisible nodes (zero-area bbox), EXCEPT ones that hold form
 * state or are actionable. `aria-hidden` is resolved upstream in the reflector;
 * here we act on geometry only.
 */
function dropInvisible(tree: UITree): UITree {
  const drop = new Set<string>();
  for (const n of tree.nodes) {
    if (n.id === tree.root) continue;
    const b = n.bbox;
    const zeroArea = !!b && (b[2] === 0 || b[3] === 0);
    if (zeroArea && !hasState(n) && !isActionable(n) && !n.off) {
      drop.add(n.id);
    }
  }
  if (drop.size === 0) return tree;

  const nodes = tree.nodes
    .filter((n) => !drop.has(n.id))
    .map((n) =>
      n.ch ? { ...n, ch: n.ch.filter((c) => !drop.has(c)) } : n,
    );
  return { ...tree, nodes: pruneUnreachable({ ...tree, nodes }, new Set()) };
}

/**
 * Rule 7 — drop label-echo text. A `txt` leaf whose name exactly matches a
 * sibling actionable control's name is that control's visible label rendered as
 * separate static text (e.g. `<label>Email <input></label>` yields both a
 * StaticText "Email" and a textbox named "Email"). The control already carries
 * the name, so the standalone text is redundant — ARIA snapshots do the same,
 * folding the label into the control's accessible name rather than emitting it
 * twice. Runs before wrapper collapse so the now-only-child label wrapper can
 * itself collapse away.
 */
function dropLabelEchoes(tree: UITree): UITree {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const drop = new Set<string>();

  for (const parent of tree.nodes) {
    const ch = parent.ch;
    if (!ch || ch.length < 2) continue;

    const controlNames = new Set<string>();
    for (const cid of ch) {
      const c = byId.get(cid);
      if (c && isActionable(c) && c.name) controlNames.add(c.name);
    }
    if (controlNames.size === 0) continue;

    for (const cid of ch) {
      const c = byId.get(cid);
      if (!c) continue;
      const isLeafTxt = c.role === "txt" && (c.ch?.length ?? 0) === 0 && !hasState(c);
      if (isLeafTxt && c.name && controlNames.has(c.name)) drop.add(c.id);
    }
  }
  if (drop.size === 0) return tree;

  const nodes = tree.nodes
    .filter((n) => !drop.has(n.id))
    .map((n) => (n.ch ? { ...n, ch: n.ch.filter((x) => !drop.has(x)) } : n));
  return { ...tree, nodes: pruneUnreachable({ ...tree, nodes }, new Set()) };
}

/** Rule 5 — clamp name/val lengths (defensive; serialize also clamps). */
function clampText(tree: UITree): UITree {
  const nodes = tree.nodes.map((n) => {
    let out = n;
    if (n.name && n.name.length > NAME_MAX) {
      out = { ...out, name: truncate(n.name, NAME_MAX) };
    }
    if (n.state?.val && n.state.val.length > VAL_MAX) {
      out = { ...out, state: { ...out.state, val: truncate(n.state.val, VAL_MAX) } };
    }
    return out;
  });
  return { ...tree, nodes };
}

/**
 * Drop `ch` when pruning emptied it. The passes above splice children out
 * (a collapsed wrapper with no child, an invisible node, a label echo) and can
 * leave `ch: []`. An absent `ch` already means "no children" everywhere, and
 * `applyDiff` produces the absent form, so keeping `[]` would make a tree
 * rebuilt from diffs differ from the live one and cost tokens in `add` entries.
 */
function dropEmptyChildLists(tree: UITree): UITree {
  if (!tree.nodes.some((n) => n.ch && n.ch.length === 0)) return tree;
  const nodes = tree.nodes.map((n) => {
    if (!n.ch || n.ch.length > 0) return n;
    const { ch: _empty, ...rest } = n;
    return rest;
  });
  return { ...tree, nodes };
}

/** Freeze the affordance array order for stable output. */
export const AFF_ORDER: Aff[] = ["c", "t", "s", "f", "h"];

export interface PruneOptions {
  /** Parent ids whose children must not be collapsed into a `…×N more` sentinel. */
  expand?: ReadonlySet<string>;
  /** Fold no list and cut no text short: for searching and comparing, not for sending. */
  whole?: boolean;
}

/**
 * Apply the full structural pruning pipeline. Order matters: drop label echoes
 * first (so an emptied label wrapper can then collapse), collapse wrappers,
 * drop invisible, dedup, clamp text, then drop child lists left empty.
 */
export function prune(tree: UITree, opts: PruneOptions = {}): UITree {
  // The passes rewrite child lists in place, so work on copies.
  let t = dropLabelEchoes({ ...tree, nodes: tree.nodes.map((n) => ({ ...n })) });
  t = collapseWrappers(t);
  t = hoistOnlyText(t);
  t = dropInvisible(t);
  if (!opts.whole) t = clampText(dedupSiblings(t, opts.expand));
  t = dropEmptyChildLists(t);
  return t;
}
