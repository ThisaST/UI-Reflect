/**
 * Affordance inference: what can an agent DO with this node?
 *
 *   c = clickable, t = typeable/editable, s = scrollable, f = focusable-only,
 *   h = hoverable-reveals (menus)
 *
 * Emitted only when the node is actionable; pure text/images get no `aff`.
 */

import type { Aff } from "@ui-reflect/schema";
import { boolProp, prop, roleOf, type AXNode } from "./transport.js";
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
 * Can text be typed here? Chrome answers `plaintext` or `richtext`, and says so
 * for everything inside an editor too; only the editor itself takes the focus.
 */
export function isEditor(node: AXNode): boolean {
  const kind = prop(node, "editable")?.value;
  return (kind === "plaintext" || kind === "richtext" || kind === true) && boolProp(node, "focusable") === true && !boolProp(node, "readonly");
}

/**
 * Derive the affordance set for an AX node. `scrollable` is passed in because it
 * depends on layout/overflow (the reflector detects scroll containers), not on
 * the AX node alone.
 */
export function affordancesFor(node: AXNode, opts: { scrollable?: boolean; clickable?: boolean } = {}): Aff[] {
  const role = roleOf(node);
  const set = new Set<Aff>();

  const editable = isEditor(node) || role === "textbox" || role === "searchbox";
  const focusable = boolProp(node, "focusable");

  if (editable) set.add("t");
  if (CLICKABLE_ROLES.has(role) || (opts.clickable && !editable)) set.add("c");
  if (HOVER_ROLES.has(role)) set.add("h");
  if (opts.scrollable || SCROLL_ROLES.has(role)) set.add("s");

  // Focusable-but-not-otherwise-actionable → mark it can receive focus, so the
  // agent knows it's reachable by keyboard even if we can't infer a click.
  if (set.size === 0 && focusable) set.add("f");

  // Emit in a stable canonical order for deterministic output.
  return AFF_ORDER.filter((a) => set.has(a));
}
