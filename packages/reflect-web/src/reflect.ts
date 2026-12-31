/**
 * Core reflector pipeline (transport-agnostic, no Node-only imports).
 *
 *   AXTree + geometry
 *     → walk, skipping ignored/hidden (but keeping stateful) nodes
 *     → drop layout fragments (InlineTextBox/LineBreak) and text echoes
 *       (a StaticText leaf whose name equals its parent's) — reflector-side
 *       because it needs AX parent context (schema-spec.md omission rule 6)
 *     → map role/name/state/affordances
 *     → assign DFS ids (root = "root", else e1..eN)
 *     → attach bbox + off-viewport marker (spatial mode only)
 *     → mark canvas/opaque regions (vision hook)
 *     → annotate virtualized lists
 *     → schema.prune() (wrapper collapse, dedup, invisible drop, clamp)
 *     → UITree + id→backendDOMNodeId map for element resolution
 *
 * The default mode omits bbox to stay lighter than Playwright's ARIA snapshot
 * (see docs/schema-spec.md). Pass `spatial: true` for geometry.
 */

import {
  NAME_MAX,
  VAL_MAX,
  prune,
  toRoleCode,
  type BBox,
  type UINode,
  type UIState,
  type UITree,
} from "@ui-reflect/schema";
import {
  boolProp,
  nameOf,
  prop,
  roleOf,
  valueOf,
  visibleText,
  type AXNode,
  type AXTreeResult,
  type PxBox,
  type Viewport,
} from "./transport.js";
import { affordancesFor, isEditor } from "./affordances.js";
import { isOffViewport, isZeroArea, normalizeBox } from "./normalize.js";
import { StableIds } from "./stable-ids.js";

export interface ReflectOptions {
  /** Include bbox coordinates (spatial mode). Default false. */
  spatial?: boolean;
  /** backendDOMNodeId → CSS-pixel page box. Needed for bbox/off/opaque. */
  geometry?: Map<number, PxBox>;
  /** CSS viewport, required when `spatial` or geometry-based marking is used. */
  viewport?: Viewport;
  /** backendDOMNodeIds known to be scroll containers. */
  scrollContainers?: Set<number>;
  /** backendDOMNodeIds to treat as opaque (canvas/webgl) regions. */
  opaqueRegions?: Set<number>;
  /** Hook invoked for each opaque region; a vision parser can plug in here. */
  onOpaqueRegion?: (backendId: number, bbox: BBox | undefined) => void;
  /** Snapshot version to stamp on the tree. */
  version?: number;
  /** Parent ids whose `…×N more` collapse is lifted (see schema `sentinelParent`). */
  expand?: ReadonlySet<string>;
  /**
   * Id allocator. Pass the same one to every capture of a session and a node
   * keeps its id from one snapshot to the next. Omitted: ids are numbered from
   * `e1` for this capture only.
   */
  ids?: StableIds;
  /** backendDOMNodeIds that react to a press although their role does not say so. */
  clickable?: Set<number>;
  /** Also return the tree with every long list and text written out. */
  full?: boolean;
}

export interface ReflectResult {
  tree: UITree;
  /** id → backendDOMNodeId, for element resolution and actions. */
  backendIds: Map<string, number>;
  /** The same tree with nothing folded or cut short, and its ids; only with `full: true`. */
  full?: { tree: UITree; backendIds: Map<string, number>; pieces: ReadonlyMap<string, TextPiece[]> };
}

/** One of the DOM texts that were joined into one node. */
export interface TextPiece {
  backendId?: number;
  text: string;
}
type Joined = AXNode & { pieces?: TextPiece[] };

/** Extract non-default state from an AX node. */
function stateOf(node: AXNode): UIState | undefined {
  const s: UIState = {};
  // A toggle button's "pressed" is the same idea as a box's "checked".
  const checked = (prop(node, "checked") ?? prop(node, "pressed"))?.value;
  if (checked === "mixed") s.chk = "mixed";
  else if (checked === true || checked === "true") s.chk = true;

  if (boolProp(node, "disabled")) s.dis = true;

  const expanded = prop(node, "expanded")?.value;
  if (expanded === true || expanded === "true") s.exp = true;

  if (boolProp(node, "selected")) s.sel = true;

  const val = valueOf(node);
  if (val) s.val = val;

  return Object.keys(s).length > 0 ? s : undefined;
}

/**
 * AX roles that carry no information beyond their parent and are always dropped.
 * `InlineTextBox` fragments a StaticText across line boxes (the StaticText
 * already holds the full text); `LineBreak` is layout noise. Playwright's ARIA
 * snapshot excludes these too, so dropping them keeps the comparison fair.
 */
const DROP_ROLES = new Set(["InlineTextBox", "LineBreak"]);

/** A node holds state we must never silently drop (stateful form control). */
function isStateful(node: AXNode): boolean {
  const s = stateOf(node);
  return !!s && (s.chk !== undefined || (typeof s.val === "string" && s.val.length > 0));
}

/** aria-hidden or a11y-ignored — skip unless it carries form state. */
function isSkippable(node: AXNode): boolean {
  const hidden = boolProp(node, "hidden") === true;
  const ignored = node.ignored === true;
  return (hidden || ignored) && !isStateful(node);
}

/**
 * Join text that the page shows as one run but keeps in several DOM text nodes:
 * React renders `{n} orders` as "3" and " orders". Apart, they cost a line each
 * and nothing on the page reads "3 orders". Joined only where the text itself has
 * a space or a sign that belongs to its neighbour ("$" and "5", "50" and "%"),
 * since "3" and "12" in two styled spans are not 312, and only while the result is
 * short enough to be shown whole.
 */
function joinTexts(children: Array<AXNode | undefined>, byId: Map<string, AXNode>): Joined[] {
  const out: Joined[] = [];
  const piece = (n: AXNode): TextPiece => ({ backendId: n.backendDOMNodeId, text: raw(n) });
  const plain = (n: AXNode) =>
    roleOf(n) === "StaticText" && !isSkippable(n) && (n.childIds ?? []).every((c) => !byId.has(c) || DROP_ROLES.has(roleOf(byId.get(c)!)));
  const raw = (n: AXNode) => visibleText(String(n.name?.value ?? ""));
  for (const n of children) {
    if (!n) continue;
    const last = out.at(-1);
    if (last && plain(last) && plain(n) && (/[\s$€£¥₹#@([/]$/.test(raw(last)) || /^[\s%)\],.;:!?°]/.test(raw(n))) && raw(last).length + raw(n).length <= NAME_MAX) {
      out[out.length - 1] = { ...last, name: { type: "computedString", value: raw(last) + raw(n) }, pieces: [...(last.pieces ?? [piece(last)]), piece(n)] };
    } else out.push(n);
  }
  return out;
}

export function reflectAXTree(ax: AXTreeResult, opts: ReflectOptions = {}): ReflectResult {
  const byId = new Map<string, AXNode>();
  for (const n of ax.nodes) byId.set(n.nodeId, n);

  // Root: the RootWebArea/WebArea, else the first node.
  const root =
    ax.nodes.find((n) => {
      const r = roleOf(n);
      return r === "RootWebArea" || r === "WebArea" || r === "document";
    }) ?? ax.nodes[0];

  const nodes: UINode[] = [];
  const backendIds = new Map<string, number>();
  const pieces = new Map<string, TextPiece[]>();
  const idFor = (opts.ids ?? new StableIds()).capture();

  const geometry = opts.geometry;
  const vp = opts.viewport;

  /** Also of a wrapper that is not shown itself: Chrome ignores a floated or block `<span>`. */
  const childrenOf = (n: AXNode) => joinTexts((n.childIds ?? []).map((c) => byId.get(c)), byId);

  /**
   * Recursively build UINodes. Returns the assigned id, or null when the node
   * itself is skipped (its surviving children are attached to `parentChildren`).
   */
  const build = (
    axNode: Joined,
    isRoot: boolean,
    parentChildren: string[],
    parentName: string,
    parentValue = "",
  ): void => {
    // Drop pure layout-fragment roles outright (they're leaves; nothing to keep).
    // Safe without a stateful guard ONLY because these roles never carry form
    // state — if you ever add a role here, add an isStateful() check first.
    if (!isRoot && DROP_ROLES.has(roleOf(axNode))) return;
    // A bullet says nothing; a number ("3.") may be referred to in the text.
    if (roleOf(axNode) === "ListMarker" && !/[\p{L}\p{N}]/u.test(nameOf(axNode))) return;

    // Skip hidden/ignored wrappers, but descend so stateful descendants survive.
    if (!isRoot && isSkippable(axNode)) {
      for (const child of childrenOf(axNode)) build(child, false, parentChildren, parentName, parentValue);
      return;
    }

    // Drop a StaticText leaf that merely echoes its parent's accessible name
    // (e.g. heading "X" → StaticText "X"): pure redundancy once the parent
    // carries the name. Keep it when it adds text the parent doesn't have.
    const thisName = nameOf(axNode);
    const isTextEcho =
      !isRoot &&
      (roleOf(axNode) === "StaticText" || roleOf(axNode) === "text") &&
      thisName.length > 0 &&
      // A text field repeats its value as text inside itself.
      (thisName === parentName || thisName === parentValue) &&
      !isStateful(axNode) &&
      (axNode.childIds ?? []).every((cid) => {
        const c = byId.get(cid);
        return c ? DROP_ROLES.has(roleOf(c)) : true;
      });
    if (isTextEcho) return;

    const id = isRoot ? "root" : idFor(axNode);
    const backendId = axNode.backendDOMNodeId;
    const box = backendId !== undefined ? geometry?.get(backendId) : undefined;

    // Drop zero-area, non-actionable, non-stateful nodes outright (only when we
    // actually have geometry to know they're invisible).
    const zeroArea = box ? isZeroArea(box) : false;

    const opaque =
      (backendId !== undefined && opts.opaqueRegions?.has(backendId)) ||
      roleOf(axNode) === "canvas" ||
      roleOf(axNode) === "Canvas";

    const node: UINode = opaque
      ? { id, role: "img", name: nameOf(axNode) || "canvas", aff: ["c"] }
      : buildSemanticNode(id, axNode, opts);

    if (backendId !== undefined) backendIds.set(id, backendId);
    if (axNode.pieces) pieces.set(id, axNode.pieces);

    // Geometry-derived fields (spatial mode / opaque regions).
    let bbox: BBox | undefined;
    if (box && vp) {
      bbox = normalizeBox(box, vp);
      if (opts.spatial || opaque) node.bbox = bbox;
      if (isOffViewport(box, vp) && node.aff && node.aff.length > 0) node.off = 1;
    }
    if (opaque) opts.onOpaqueRegion?.(backendId!, bbox);

    // Invisible, unimportant node → don't emit it, but keep its children.
    const keepDespiteZero = opaque || isStateful(axNode) || (node.aff?.length ?? 0) > 0;
    if (zeroArea && !keepDespiteZero) {
      for (const child of childrenOf(axNode)) build(child, false, parentChildren, parentName);
      return;
    }

    parentChildren.push(id);
    nodes.push(node);

    const children: string[] = [];
    if (!opaque) {
      // Kept when the value is cut short on its own line, as the text then says more.
      const own = valueOf(axNode).trim();
      const value = own ? (own.length <= VAL_MAX ? own : "") : roleOf(axNode) === "generic" ? parentValue : "";
      for (const child of childrenOf(axNode)) build(child, false, children, thisName, value);
    }
    if (children.length > 0) node.ch = children;

    annotateVirtualized(node, axNode, children.length);
  };

  if (root) {
    const rootChildren: string[] = [];
    build(root, true, rootChildren, "");
  }

  const rawTree: UITree = {
    v: opts.version ?? 1,
    root: nodes[0]?.id ?? "root",
    nodes,
  };

  // Canonical structural pruning lives in the schema package so the wire tree is
  // pruned exactly once and both sides agree.
  const tree = prune(rawTree, { expand: opts.expand });

  // Keep the resolution map in sync with pruned-away ids.
  const surviving = (t: UITree): Map<string, number> => {
    const out = new Map<string, number>();
    for (const n of t.nodes) {
      const b = backendIds.get(n.id);
      if (b !== undefined) out.set(n.id, b);
    }
    return out;
  };
  const result: ReflectResult = { tree, backendIds: surviving(tree) };
  if (opts.full) {
    const all = prune(rawTree, { whole: true });
    result.full = { tree: all, backendIds: surviving(all), pieces };
  }
  return result;
}

function buildSemanticNode(id: string, axNode: AXNode, opts: ReflectOptions): UINode {
  // An editor without a role of its own is still a field to type in.
  const node: UINode = { id, role: roleOf(axNode) === "generic" && isEditor(axNode) ? "inp" : toRoleCode(roleOf(axNode)) };
  const name = nameOf(axNode);
  if (name) node.name = name;

  const state = stateOf(axNode);
  if (state) node.state = state;

  const scrollable =
    axNode.backendDOMNodeId !== undefined &&
    opts.scrollContainers?.has(axNode.backendDOMNodeId);
  const clickable = axNode.backendDOMNodeId !== undefined && opts.clickable?.has(axNode.backendDOMNodeId);
  const aff = affordancesFor(axNode, { scrollable, clickable });
  if (aff.length > 0) node.aff = aff;

  return node;
}

/**
 * Virtualized-list honesty: when a list/grid reports more items via `setsize`
 * than it has rendered children, annotate the name so the agent knows the tree
 * is incomplete. We never claim completeness.
 */
function annotateVirtualized(node: UINode, axNode: AXNode, rendered: number): void {
  if (!(node.role === "lst" || node.role === "tbl")) return;
  const setsizeVal = prop(axNode, "setsize")?.value;
  const total = typeof setsizeVal === "number" ? setsizeVal : Number(setsizeVal);
  if (Number.isFinite(total) && total > rendered && rendered > 0) {
    const base = node.name ? `${node.name} ` : "";
    node.name = `${base}(virtualized, ${rendered} of ${total})`;
  }
}
