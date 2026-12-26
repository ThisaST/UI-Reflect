/**
 * What an action did, as text: the lines that appeared, changed and went away.
 *
 * Computed on the unfolded trees, so a change inside a `…×N more` part of a
 * long list is reported and never passes for "nothing changed".
 *
 *   + in lst "Cart" #e9
 *       itm "Blue shirt"
 *   ~ btn "Save" [disabled] #e4
 *   - txt "Your cart is empty"
 */

import { NAME_MAX, sentinelParent, serializeNode, type UINode, type UITree } from "@ui-reflect/schema";

/** Past this many lines a full page is the better read, unless it is far longer. */
export const MAX_LINES = 60;
/** Past this many it always is. */
const HARD_LIMIT = 200;

/** A list this short (in characters) is welcome even where the page is shorter still: it says what happened. */
const SHORT = 600;

/** Is the list of changes complete, and a better read than the page itself? */
export function worthListing(changes: string, page: string): boolean {
  const lines = changes.split("\n").length;
  return lines <= MAX_LINES ? changes.length < Math.max(page.length, SHORT) : lines <= HARD_LIMIT && changes.length <= page.length / 4;
}
/** Texts alike for this long look alike on a line (`NAME_MAX` characters are shown). */
const SAME_START = NAME_MAX - 10;
/** Similar new or removed siblings written out before they are counted instead. */
const MAX_SIBLINGS = 10;

interface Indexed {
  byId: Map<string, UINode>;
  parent: Map<string, string>;
}

function index(tree: UITree): Indexed {
  const parent = new Map<string, string>();
  for (const n of tree.nodes) for (const c of n.ch ?? []) parent.set(c, n.id);
  return { byId: new Map(tree.nodes.map((n) => [n.id, n])), parent };
}

/** A state that was switched off leaves no trace on the new line, so say it. */
function cleared(p: UINode, n: UINode): string {
  const a = p.state ?? {};
  const b = n.state ?? {};
  let s = "";
  if (a.chk && !b.chk) s += " [unchecked]";
  if (a.dis && !b.dis) s += " [enabled]";
  if (a.exp && !b.exp) s += " [collapsed]";
  if (a.sel && !b.sel) s += " [unselected]";
  if (a.val && !b.val) s += " [empty]";
  return s;
}

/**
 * How a changed node is written. When the change lies beyond what a line shows,
 * the line would look the same as before: show the part around the change.
 */
function changed(p: UINode, n: UINode): string {
  const a = p.name ?? "";
  const b = n.name ?? "";
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const from = Math.max(0, i - 20);
  return serializeNode(i > SAME_START && a !== b ? { ...n, name: `…${b.slice(from)}` } : n) + cleared(p, n);
}

const face = (n: UINode) => JSON.stringify([n.role, n.name ?? "", n.state?.chk ?? 0, n.state?.dis ?? 0, n.state?.exp ?? 0, n.state?.sel ?? 0, n.state?.val ?? ""]);

/**
 * The change report from `prev` to `next`, or "" when nothing an agent could
 * see is different. `shown` is the folded tree, for the handles of its folds.
 */
export function describeChanges(prev: UITree, next: UITree, shown: UITree): string {
  const a = index(prev);
  const b = index(next);
  const folds = new Map<string, string>();
  for (const n of shown.nodes) {
    const p = sentinelParent(n.id);
    if (p !== undefined && !folds.has(p)) folds.set(p, n.id);
  }
  const lines: string[] = [];
  const gone = prev.nodes.filter((n) => (n.name?.length ?? 0) > SAME_START && !b.byId.has(n.id));

  /**
   * Anonymous wrappers come and go as their child count changes (a wrapper of
   * one is collapsed), so look through them, and past what is in both trees.
   */
  const bare = (n: UINode) => n.role === "generic" && !n.name && !n.aff?.length && !n.state;
  const see = (ids: string[], tree: Indexed, other?: Indexed): string[] =>
    ids.flatMap((id) => {
      const n = tree.byId.get(id);
      if (!n || other?.byId.has(id)) return [];
      return bare(n) ? see(n.ch ?? [], tree, other) : [id];
    });

  /** The first text inside a node, to tell nameless rows and items apart. */
  const words = (n: UINode, tree: Indexed): string | undefined => {
    for (const c of n.ch ?? []) {
      const child = tree.byId.get(c);
      const text = child && (child.name || words(child, tree));
      if (text) return text;
    }
    return undefined;
  };

  /** The nearest ancestor that means something, or the root. */
  const home = (id: string, tree: Indexed): string | undefined => {
    let p = tree.parent.get(id);
    while (p !== undefined && p !== next.root && bare(tree.byId.get(p)!)) p = tree.parent.get(p);
    return p;
  };

  const under = (id: string, top: string, tree: Indexed): boolean => {
    for (let p = tree.parent.get(id); p !== undefined; p = tree.parent.get(p)) if (p === top) return true;
    return false;
  };

  /** Write a new subtree, counting instead of listing a long run of siblings. */
  const write = (from: string[], depth: number, mark: string, tree: Indexed, refs: boolean, parentId?: string, other?: Indexed): void => {
    const ids = see(from, tree, other);
    ids.slice(0, MAX_SIBLINGS).forEach((id) => {
      const n = tree.byId.get(id);
      if (!n || lines.length > HARD_LIMIT) return;
      // Long text the page wrote anew: say where it differs from what it replaced.
      const twin = refs && other && (n.name?.length ?? 0) > SAME_START ? gone.find((g) => g.role === n.role && g.name!.slice(0, SAME_START) === n.name!.slice(0, SAME_START)) : undefined;
      lines.push(mark + "  ".repeat(depth) + (twin ? changed(twin, n) : serializeNode(refs || n.name ? n : { ...n, name: words(n, tree) }, { refs })));
      if (refs) write(n.ch ?? [], depth + 1, mark, tree, refs, id, other);
    });
    const rest = ids.length - MAX_SIBLINGS;
    if (rest > 0) {
      const fold = refs && parentId !== undefined ? folds.get(parentId) : undefined;
      lines.push(`${mark}${"  ".repeat(depth)}…×${rest} more${fold ? ` #${fold}` : ""}`);
    }
  };
  /** The closest ancestor worth naming, for context. */
  const where = (id: string, tree: Indexed): string => {
    for (let p = tree.parent.get(id); p !== undefined && p !== next.root; p = tree.parent.get(p)) {
      const n = tree.byId.get(p)!;
      if (n.name || n.aff?.length) return serializeNode({ ...n, state: undefined });
    }
    return "";
  };

  for (const n of next.nodes) {
    const p = a.byId.get(n.id);
    if (!p) continue; // written with its parent
    if (face(p) !== face(n)) lines.push(`~ ${changed(p, n)}`);
    const from = home(n.id, a);
    const to = home(n.id, b);
    // Wrappers that gain or lose a meaning change what is "nearest"; only a new
    // place among elements that were there all along is a move.
    const moved = (to !== undefined && a.byId.has(to) && !under(n.id, to, a)) || (from !== undefined && b.byId.has(from) && !under(n.id, from, b));
    if (from !== to && moved && n.id !== next.root) {
      const at = to === next.root || to === undefined ? "" : b.byId.get(to)!;
      lines.push(`~ moved: ${serializeNode({ ...n, name: n.name ?? words(n, b) })}${at ? ` into ${serializeNode({ ...at, state: undefined })}` : ""}`);
    }
    const added = see(n.ch ?? [], b, a);
    if (added.length > 0) {
      const at = n.id === next.root ? "" : n.name || n.aff?.length ? serializeNode({ ...n, state: undefined }) : where(n.id, b);
      if (at) lines.push(`+ in ${at}`);
      write(added, at ? 1 : 0, "+ ", b, true, n.id, a);
    }
    const kept = (p.ch ?? []).filter((c) => b.byId.has(c));
    const now = (n.ch ?? []).filter((c) => a.byId.has(c));
    if (kept.length === now.length && kept.some((c, i) => c !== now[i])) {
      lines.push(`~ new order in ${n.name || n.aff?.length ? serializeNode({ ...n, state: undefined }) : n.role}:`);
      write(now, 1, "~ ", b, true, n.id);
    }
  }
  // Only the top of each removed subtree; the rest went with it.
  const removed = new Map<string, string[]>();
  for (const n of prev.nodes) {
    if (b.byId.has(n.id)) continue;
    const p = a.parent.get(n.id) ?? "";
    if (p && !b.byId.has(p)) continue;
    removed.set(p, [...(removed.get(p) ?? []), n.id]);
  }
  for (const ids of removed.values()) write(ids, 0, "- ", a, false, undefined, b);
  return lines.join("\n");
}
