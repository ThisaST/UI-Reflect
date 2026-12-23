/**
 * Transport abstraction for the reflector core.
 *
 * The core reflect logic must stay transport-agnostic and free of Node-only
 * imports (no `fs`), so that the same code can run behind:
 *   - a Node CDP client (chrome-remote-interface) in the MCP server / bench, and
 *   - a Chrome extension using the `debugger` permission (post-MVP).
 *
 * A `CDPTransport` is just "send a CDP command, get a result; subscribe to
 * events". Nothing else about the environment leaks in.
 */

/** Minimal Chrome DevTools Protocol transport. */
export interface CDPTransport {
  /** Send a CDP command and await its result. */
  send<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
  ): Promise<T>;
  /** Subscribe to a CDP event. Returns an unsubscribe function. */
  on(
    method: string,
    handler: (params: unknown, sessionId?: string) => void,
  ): () => void;
}

// ---------------------------------------------------------------------------
// Accessibility domain types (subset we consume).
// ---------------------------------------------------------------------------

export interface AXValue {
  type: string;
  value?: unknown;
}

export interface AXProperty {
  name: string; // e.g. "focusable", "checked", "expanded", "disabled", "hidden"
  value: AXValue;
}

/** A node from `Accessibility.getFullAXTree`. */
export interface AXNode {
  nodeId: string;
  ignored?: boolean;
  role?: AXValue;
  name?: AXValue;
  description?: AXValue;
  value?: AXValue;
  properties?: AXProperty[];
  childIds?: string[];
  backendDOMNodeId?: number;
  /** frame this node belongs to (present on cross-frame trees) */
  frameId?: string;
}

export interface AXTreeResult {
  nodes: AXNode[];
}

// ---------------------------------------------------------------------------
// Geometry.
// ---------------------------------------------------------------------------

/** A box in CSS pixels (page coordinates), as gathered from DOM.getBoxModel. */
export interface PxBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** CSS viewport dimensions, from Page.getLayoutMetrics.cssVisualViewport. */
export interface Viewport {
  width: number;
  height: number;
  /** current scroll offsets, so page coords can be made viewport-relative */
  scrollX?: number;
  scrollY?: number;
}

/** Read a named boolean AX property. */
export function boolProp(node: AXNode, name: string): boolean | undefined {
  const p = node.properties?.find((x) => x.name === name);
  if (!p) return undefined;
  return p.value.value === true || p.value.value === "true";
}

/** Read a named AX property's raw value. */
export function prop(node: AXNode, name: string): AXValue | undefined {
  return node.properties?.find((x) => x.name === name)?.value;
}

/** The role string of an AX node (ARIA-ish), or "generic" when absent. */
export function roleOf(node: AXNode): string {
  const r = node.role?.value;
  return typeof r === "string" && r.length > 0 ? r : "generic";
}

/**
 * Text without the characters of icon fonts. They stand for a picture in one
 * font and for nothing anywhere else, so `btn "\uf007"` reads as an empty name.
 */
export function visibleText(s: string): string {
  const t = s.replace(/\p{Co}/gu, "");
  return /^\p{Default_Ignorable_Code_Point}*$/u.test(t) ? "" : t;
}

/** The accessible name, trimmed. */
export function nameOf(node: AXNode): string {
  const n = node.name?.value;
  return typeof n === "string" ? visibleText(n).trim() : "";
}

/** The current value (for inputs), as a string. */
export function valueOf(node: AXNode): string {
  const v = node.value?.value;
  if (v === undefined || v === null) return "";
  return String(v);
}
