/**
 * Affordance inference: what can an agent DO with this node?
 *
 *   c = clickable, t = typeable/editable, s = scrollable, f = focusable-only,
 *   h = hoverable-reveals (menus)
 *
 * Emitted only when the node is actionable; pure text/images get no `aff`.
 */

import type { Aff } from "@ui-reflect/schema";
import { boolProp, roleOf, type AXNode } from "./transport.js";
import { AFF_ORDER } from "@ui-reflect/schema";

/** Roles that are inherently clickable. */
const CLICKABLE_ROLES = new Set([
  "button",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "tab",
  "checkbox",
  "radio",
  "switch",
  "option",
  "combobox",
  "listbox",
  "treeitem",
  "slider",
]);

/** Roles that reveal content on hover (menus/submenus). */
const HOVER_ROLES = new Set(["menu", "menubar"]);

/** Roles typically containing a scrollable region. */
const SCROLL_ROLES = new Set(["list", "listbox", "grid", "table", "tree", "main", "region"]);

/**
 * Derive the affordance set for an AX node. `scrollable` is passed in because it
 * depends on layout/overflow (the reflector detects scroll containers), not on
 * the AX node alone.
 */
export function affordancesFor(node: AXNode, opts: { scrollable?: boolean } = {}): Aff[] {
  const role = roleOf(node);
  const set = new Set<Aff>();

  const editable = boolProp(node, "editable") || role === "textbox" || role === "searchbox";
  const focusable = boolProp(node, "focusable");

  if (editable) set.add("t");
  if (CLICKABLE_ROLES.has(role)) set.add("c");
  if (HOVER_ROLES.has(role)) set.add("h");
  if (opts.scrollable || SCROLL_ROLES.has(role)) set.add("s");

  // Focusable-but-not-otherwise-actionable → mark it can receive focus, so the
  // agent knows it's reachable by keyboard even if we can't infer a click.
  if (set.size === 0 && focusable) set.add("f");

  // Emit in a stable canonical order for deterministic output.
  return AFF_ORDER.filter((a) => set.has(a));
}
