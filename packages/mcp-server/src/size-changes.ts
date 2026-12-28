/**
 * Which controls come and go between screen sizes. A menu that folds away is
 * the design; an "Export" button that a phone never shows is a lost feature.
 * Which of the two it is, the reader decides: this only says what is where.
 */

import { serializeNode, type UINode, type UITree } from "@ui-reflect/schema";

export interface Shown {
  /** The size, as it is called in the answer. */
  name: string;
  tree: UITree;
}

/** More than this in one line and the rest is a number. */
const LIST = 6;

const fold = (name: string) => name.trim().toLowerCase();

/** Named controls by id, each with whether it sits in navigation. */
interface View {
  list: Map<string, { node: UINode; nav: boolean }>;
  names: Set<string>;
}

function view(tree: UITree): View {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const list: View["list"] = new Map();
  const names: View["names"] = new Set();
  const seen = new Set<string>();
  const walk = (id: string, nav: boolean) => {
    const node = byId.get(id);
    if (!node || seen.has(id)) return;
    seen.add(id);
    const inNav = nav || node.role === "nav";
    if (node.name && node.aff?.some((a) => a === "c" || a === "t")) {
      list.set(id, { node, nav: inNav });
      names.add(fold(node.name));
    }
    for (const child of node.ch ?? []) walk(child, inNav);
  };
  walk(tree.root, false);
  return { list, names };
}

/**
 * The controls of `all` that `other` lacks. The same element under another name
 * is still there. So is one with the same name that is new in `other`, one for
 * one: of two "Export" buttons, one may be gone.
 */
function lacking(all: View, other: View): Set<string> {
  const spare = new Map<string, number>();
  for (const [id, { node }] of other.list) if (!all.list.has(id)) spare.set(fold(node.name!), (spare.get(fold(node.name!)) ?? 0) + 1);
  const out = new Set<string>();
  for (const [id, { node }] of all.list) {
    if (other.list.has(id)) continue;
    const left = spare.get(fold(node.name!)) ?? 0;
    if (left > 0) spare.set(fold(node.name!), left - 1);
    else out.add(id);
  }
  return out;
}

/**
 * One line per group of sizes, from narrow to wide. `again` is a second look at
 * the widest after all sizes were tried: what differs from the first look is a
 * rotating banner or a feed, or never came back, and is told apart. On such a
 * page a control seen at one size only proves nothing either.
 */
export function whatChanges(sizes: Shown[], again?: UITree): string {
  const views = sizes.map((s) => ({ name: s.name, ...view(s.tree) }));
  const widest = views.at(-1)!;
  const second = again && view(again);
  const gone = second ? lacking(widest, second) : new Set<string>();
  const restless = second !== undefined && (gone.size > 0 || lacking(second, widest).size > 0);

  const groups = new Map<string, UINode[]>();
  const unsure = new Map<string, UINode>();
  const put = (node: UINode, nav: boolean, on: string[], off: string[]) => {
    const key = `at ${on.join(", ")}px, not at ${off.join(", ")}px${nav ? ", in navigation" : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), node]);
  };

  // What the widest has and others lack.
  const without = views.slice(0, -1).map((v) => ({ name: v.name, ids: lacking(widest, v) }));
  for (const [id, { node, nav }] of widest.list) {
    const off = without.filter((w) => w.ids.has(id)).map((w) => w.name);
    if (!off.length) continue;
    if (gone.has(id)) unsure.set(fold(node.name!), node);
    else put(node, nav, views.map((v) => v.name).filter((n) => !off.includes(n)), off);
  }
  // What only narrower ones have. A second link of a name the widest has too is
  // no news there.
  const told = new Set<string>();
  for (const v of views.slice(0, -1).reverse()) {
    for (const [id, { node, nav }] of v.list) {
      const name = fold(node.name!);
      if (told.has(name) || widest.list.has(id) || widest.names.has(name)) continue;
      told.add(name);
      const on = views.filter((o) => o.list.has(id) || o.names.has(name)).map((o) => o.name);
      if (second?.names.has(name) || (restless && on.length === 1)) unsure.set(name, node);
      else put(node, nav, on, views.map((o) => o.name).filter((n) => !on.includes(n)));
    }
  }
  const lines = [...groups].map(([where, nodes]) => `${where}: ${brief(nodes)}`);
  if (unsure.size) lines.push(`the page also changes by itself, or did not come back as it was, so these may have nothing to do with the size: ${brief([...unsure.values()])}`);
  else if (restless && lines.length) lines.push("the page also changes by itself, so some of this may have nothing to do with the size");
  return lines.join("\n");
}

/** As in a snapshot, so that they can be recognised there, but short. */
function brief(nodes: UINode[]): string {
  const alike = new Map<string, { node: UINode; n: number }>();
  for (const node of nodes) {
    const key = `${node.role} ${fold(node.name!)}`;
    alike.set(key, { node: alike.get(key)?.node ?? node, n: (alike.get(key)?.n ?? 0) + 1 });
  }
  let list = [...alike.values()];
  const more = list.length - LIST;
  // Where not all are named, a lost button matters more than one of many links.
  if (more > 0) list = [...list.filter((x) => x.node.role !== "lnk"), ...list.filter((x) => x.node.role === "lnk")];
  const one = ({ node: { id, role, name }, n }: { node: UINode; n: number }) =>
    serializeNode({ id, role, name: name!.length > 40 ? `${name!.slice(0, 39)}…` : name, aff: ["c"] }) + (n > 1 ? ` ×${n}` : "");
  return `${list.slice(0, LIST).map(one).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}
