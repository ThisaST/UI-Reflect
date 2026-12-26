/**
 * Canonical node schema for the UI-Reflect compact IR.
 *
 * One node type serves both reflected UIs (mapped from a live page) and the
 * authored subset (nodes carrying a `catalogRef`, exportable to A2UI).
 *
 * Wire-format keys here are load-bearing: renaming any of them changes the
 * serialized token cost and breaks backward compatibility. See
 * `docs/schema-spec.md`.
 */

/** Short ARIA-aligned role codes. The token savings live here. */
export type RoleCode =
  | "btn" // button
  | "lnk" // link
  | "inp" // textbox
  | "chk" // checkbox
  | "rad" // radio
  | "sel" // combobox / select / listbox
  | "img" // img
  | "txt" // statictext / paragraph
  | "hdg" // heading
  | "lst" // list
  | "itm" // listitem
  | "tbl" // table
  | "row" // row
  | "cel" // cell / gridcell
  | "nav" // navigation
  | "frm" // form
  | "dlg" // dialog
  | "tab" // tab
  | "grp" // group (only when it has a name)
  | "doc"; // root document

/**
 * A role is a short code where one exists, otherwise the full ARIA role string
 * passes through verbatim. We never invent roles.
 */
export type Role = RoleCode | (string & {});

/** Affordance codes — only present when the node is actionable. */
export type Aff =
  | "c" // clickable
  | "t" // typeable / editable
  | "s" // scrollable
  | "f" // focusable-only
  | "h"; // hoverable-reveals (menus)

/** Provenance of a node. Omitted on the wire when "ax" (the default). */
export type Src = "ax" | "dom" | "vision";

/**
 * Only non-default state is ever emitted. `dis`/`sel` are `true`-only; `chk`
 * may be `"mixed"`; `val` is the current value (truncated to 40 chars).
 */
export interface UIState {
  /** checked */
  chk?: boolean | "mixed";
  /** disabled — only emitted when true */
  dis?: true;
  /** expanded */
  exp?: boolean;
  /** selected — only emitted when true */
  sel?: true;
  /** current value, max 40 chars */
  val?: string;
}

/** Bounding box: x, y, w, h — integers, 0–1000 viewport-normalized. */
export type BBox = [number, number, number, number];

export interface UINode {
  /**
   * Ref: "root", "e1", "e21". Within a session an id never names a different
   * element, but it disappears if the page re-creates the element.
   */
  id: string;
  /** short role code, or a full ARIA role string for anything uncoded */
  role: Role;
  /** accessible name, trimmed, max 200 chars (truncated with …) */
  name?: string;
  /** x, y, w, h — integers 0–1000, viewport-normalized */
  bbox?: BBox;
  /** only non-default state */
  state?: UIState;
  /** affordances — only when actionable */
  aff?: Aff[];
  /** child ids (adjacency list) */
  ch?: string[];
  /** provenance — omitted when "ax" */
  src?: Src;
  /** off-viewport-but-actionable marker; never emitted otherwise */
  off?: 1;
  /**
   * Authored subset only: catalog component reference. The reflector never
   * emits this; it exists so an authored tree round-trips to A2UI.
   */
  catalogRef?: string;
}

/**
 * In-memory tree. The adjacency lives inside each node's `ch`. Nodes are held
 * in DFS order with the root first, which is also the wire order.
 */
export interface UITree {
  /** snapshot version (increments per get_ui_snapshot) */
  v: number;
  /** id of the root node (conventionally "root") */
  root: string;
  /** all nodes, DFS order, root first */
  nodes: UINode[];
}

/**
 * Changed fields of one node. `null` means the field was cleared (a box was
 * unchecked, the last child went away); an absent field did not change. `ch`,
 * when present, is the complete new child list.
 */
export type UINodeDelta = { id: string } & {
  [K in keyof Omit<UINode, "id">]?: UINode[K] | null;
};

/**
 * Incremental update between two snapshots. Emitted by `get_ui_diff`.
 *
 * Nodes are matched by id: unchanged nodes are simply not mentioned, and every
 * id the client holds stays valid unless it is listed in `rm`.
 */
export interface UIDiff {
  /** snapshot version this diff moves TO */
  v: number;
  /** set only when the root itself was replaced */
  root?: string;
  /** new nodes (their parents' `ch` lists are updated via `ch` entries) */
  add?: UINode[];
  /** removed node ids; also drop them from any child list that held them */
  rm?: string[];
  /** changed fields only, keyed by node id */
  ch?: UINodeDelta[];
  /** set when a navigation reset the baseline; the payload is a full snapshot */
  reset?: true;
}

/** Trust marker for the security envelope. Reflected content is always this. */
export type Trust = "untrusted-page-content";

/**
 * Envelope wrapping any tool result that carries reflected page content.
 * Hosts must treat `ir` strings (`name`, `val`) as data, never instructions.
 */
export interface UIEnvelope {
  trust: Trust;
  /** snapshot version */
  v: number;
  /** serialized compact IR (minified JSON string) */
  ir: string;
}
