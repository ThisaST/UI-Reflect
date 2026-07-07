/**
 * A2UI export for the authored subset.
 *
 * UI-Reflect is a perception layer, not an authoring format — A2UI owns
 * authoring. To stay publicly complementary ("a reflection profile"), the
 * authored subset of our schema (nodes carrying `catalogRef`) must export
 * losslessly to A2UI's flat adjacency-list format.
 *
 * Reflected-only fields (bbox, src, aff, off, state) are dropped on export by
 * design — A2UI describes intended structure, not a live render.
 */

import type { UINode, UITree } from "./types.js";
import { fromRoleCode } from "./roles.js";

/** A single node in A2UI's flat adjacency list. */
export interface A2UINode {
  id: string;
  /** catalog component; from `catalogRef`, falling back to the ARIA role */
  component: string;
  children?: string[];
  accessibility?: { label?: string };
}

export interface A2UIDocument {
  root: string;
  nodes: A2UINode[];
}

/** True when a node belongs to the authored subset (has a catalog reference). */
export function isAuthored(node: UINode): boolean {
  return node.catalogRef !== undefined;
}

/**
 * Export the authored subset of a tree to an A2UI document. Only nodes with a
 * `catalogRef` are included; `ch` links are filtered to authored nodes so the
 * adjacency list stays closed.
 */
export function toA2UI(tree: UITree): A2UIDocument {
  const authored = new Set(
    tree.nodes.filter(isAuthored).map((n) => n.id),
  );

  const nodes: A2UINode[] = [];
  for (const n of tree.nodes) {
    if (!authored.has(n.id)) continue;

    const node: A2UINode = {
      id: n.id,
      component: n.catalogRef ?? fromRoleCode(n.role),
    };
    const children = (n.ch ?? []).filter((c) => authored.has(c));
    if (children.length > 0) node.children = children;
    if (n.name !== undefined && n.name.length > 0) {
      node.accessibility = { label: n.name };
    }
    nodes.push(node);
  }

  const root = authored.has(tree.root)
    ? tree.root
    : (nodes[0]?.id ?? tree.root);
  return { root, nodes };
}
