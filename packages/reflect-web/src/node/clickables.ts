/**
 * Elements a person can press or drag although nothing in their markup says so:
 * a `<div onclick>`, an `<a>` without an address, a row that opens a record, a
 * `draggable` card. The accessibility tree lists them as plain text, so an agent
 * would read "Delete" and have no way to press it.
 *
 * Chrome knows which elements listen for clicks (`isClickable`), and the hand
 * cursor marks the ones whose clicks are handled further up. Neither is enough
 * alone: a page's outermost element often listens for every click in it.
 */

import type { CDPTransport } from "../transport.js";
import type { FrameRef, FrameTracker } from "./frames.js";

/** The parts of `DOMSnapshot.captureSnapshot` that are used here. */
export interface DomSnapshot {
  strings: string[];
  documents: Array<{
    frameId: number;
    nodes: {
      parentIndex: number[];
      nodeType: number[];
      nodeName: number[];
      nodeValue: number[];
      backendNodeId: number[];
      attributes: number[][];
      isClickable: { index: number[] };
      shadowRootType?: { index: number[]; value: number[] };
    };
    layout: { nodeIndex: number[]; styles: number[][]; bounds: number[][] };
  }>;
}

const CONTROL_TAGS = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY", "OPTION", "IFRAME", "EMBED", "OBJECT"]);
const CONTROL_ROLES = new Set(
  "button link checkbox radio switch tab option menuitem menuitemcheckbox menuitemradio combobox listbox textbox searchbox slider spinbutton treeitem".split(" "),
);
/** Cursors that promise something happens on a press. */
const HANDS = new Set(["pointer", "grab", "move"]);
const PICTURES = new Set(["IMG", "SVG", "I", "CANVAS", "VIDEO"]);
/** More text than this is a region that listens, not a thing to press. */
const MAX_TEXT = 200;

/** What a snapshot has to say of each element, in the order the functions here read it. */
const STYLES = [
  "cursor", "opacity", "overflow-x", "overflow-y", "position", "display", "overlay", "transform", "overflow-clip-margin", "animation-name", "transition-delay",
];
const FIELDS = new Set(["INPUT", "SELECT", "TEXTAREA"]);

export interface Unseen {
  frameId: string;
  ids: number[];
  /** Those that hide something themselves, and not only by being in another. */
  hiding: number[];
  /** Those of them whose styles have an animation or a delay. A script can start one without. */
  moving: number[];
  /** A node of each document and closed shadow root that has them. A script cannot get into those from outside. */
  roots: number[];
  /** How many elements a style sheet animates. */
  animated: number;
}

/**
 * What the accessibility tree lists although nobody can see it, in backendNodeIds:
 * what is in something fully transparent, or in a box closed to no width or height.
 * Pages close dialogs, menus and panels like that. In doubt it counts as seen.
 * `alive` are elements that hide nothing: they blink, or are about to appear.
 */
export function unseenIn(snap: DomSnapshot, alive?: ReadonlySet<number>): Unseen[] {
  const str = (i: number | undefined) => (i === undefined || i < 0 ? "" : (snap.strings[i] ?? ""));
  return snap.documents.map((doc) => {
    const { parentIndex, nodeType, nodeName, nodeValue, backendNodeId } = doc.nodes;
    const layout = new Map<number, number>();
    doc.layout.nodeIndex.forEach((n, i) => void (layout.has(n) || layout.set(n, i)));
    const size = parentIndex.length;
    const faint = new Uint8Array(size);
    // Cut off by a closed box. One that is not positioned does not cut what is
    // placed absolutely in it, and only one with a transform cuts what is fixed.
    const cut = new Uint8Array(size);
    const cutPlaced = new Uint8Array(size);
    const cutFixed = new Uint8Array(size);
    const ids: number[] = [];
    const hiding: number[] = [];
    const moving: number[] = [];
    const roots = new Set<number>();
    let animated = 0;
    // The snapshot leaves shadow roots out, and says of what is in one which kind it is.
    const shadow = doc.nodes.shadowRootType;
    const inClosed = new Set(shadow?.index.filter((_, k) => str(shadow.value[k]) === "closed"));
    const firstIn = new Map<number, number>();
    /** The first node of the closed shadow root it is in, or the document. */
    const root = new Int32Array(size);
    const isField = (i: number) => FIELDS.has(str(nodeName[i]).toUpperCase());
    // How many fields are in it, and whether there is any text beside them.
    const fields = new Uint32Array(size);
    const texts = new Uint8Array(size);
    for (let i = size - 1; i >= 0; i--) {
      if (isField(i)) [fields[i], texts[i]] = [1, 0];
      else if (nodeType[i] === 3 && str(nodeValue[i]).trim()) texts[i] = 1;
      const p = parentIndex[i]!;
      if (p >= 0) [fields[p], texts[p]] = [fields[p]! + fields[i]!, texts[p]! | texts[i]!];
    }
    // Parents come before their children.
    for (let i = 0; i < size; i++) {
      const p = parentIndex[i]!;
      const id = backendNodeId[i]!;
      const above = (of: Uint8Array) => (p < 0 ? 0 : of[p]!);
      root[i] = p < 0 ? 0 : root[p]!;
      if (inClosed.has(i) && !root[i]) {
        if (!firstIn.has(p)) firstIn.set(p, i);
        root[i] = firstIn.get(p)!;
      }
      const at = nodeType[i] === 1 ? layout.get(i) : undefined;
      if (at === undefined) {
        // A text, whose styles are those of its element, or something without a box.
        [faint[i], cut[i], cutPlaced[i], cutFixed[i]] = [above(faint), above(cut), above(cutPlaced), above(cutFixed)];
      } else {
        const [, opacity, overX, overY, position, display, overlay, transform, margin, animation, delay] = (doc.layout.styles[at] ?? []).map(str);
        const [, , w = 1, h = 1] = doc.layout.bounds[at] ?? [];
        const name = str(nodeName[i]).toUpperCase();
        // A modal dialog or an open popover is drawn over the page, whatever it is in.
        const top = overlay === "auto";
        const cuts = (over: string | undefined) => !!over && over !== "visible" && (over !== "clip" || !margin || margin === "0px");
        // What <body> cuts off is up to the window, and `overflow` does nothing to words in a line.
        const closed =
          (name === "IFRAME" && (w === 0 || h === 0)) ||
          (((cuts(overX) && w === 0) || (cuts(overY) && h === 0)) && display !== "inline" && name !== "HTML" && name !== "BODY");
        const clear = !!opacity && Number(opacity) < 0.01;
        // A field that something else is drawn for is still that field, also in a wrapper of its own.
        const hides = (clear || closed) && !(fields[i] === 1 && !texts[i]) && !alive?.has(id);
        const named = !!animation && animation !== "none";
        if (named) animated++;
        if (hides) hiding.push(id);
        if (hides) roots.add(backendNodeId[root[i]!]!);
        if (hides && (named || /[1-9]/.test(delay ?? ""))) moving.push(id);
        const from = top ? 0 : above(position === "fixed" ? cutFixed : position === "absolute" ? cutPlaced : cut);
        const held = !!transform && transform !== "none";
        faint[i] = (hides && clear) || (!top && above(faint)) ? 1 : 0;
        cut[i] = (hides && closed) || from ? 1 : 0;
        cutPlaced[i] = held || top || (position && position !== "static") ? cut[i]! : above(cutPlaced);
        cutFixed[i] = held ? cut[i]! : top ? 0 : above(cutFixed);
      }
      if (faint[i] || cut[i]) ids.push(id);
    }
    return { frameId: str(doc.frameId), ids, hiding, moving, roots: [...roots], animated };
  });
}

/** More of them than this are taken to be seen, rather than asked one by one. */
const MAX_ASKED = 200;
/** With more than this, Chrome takes too long to list what is animated. */
const MAX_ANIMATED = 1000;
/** Is it running, and does it change how much can be seen? One that follows the scrolling waits for a person. */
const SHOWS = `(a) => a.playState === "running" && a.timeline instanceof DocumentTimeline &&
    a.effect.getKeyframes().some((k) => ["opacity", "height", "width", "maxHeight", "maxWidth", "blockSize", "inlineSize"].some((p) => p in k))`;
const APPEARING = `function () {
  return this.getAnimations().some(${SHOWS});
}`;
/** The same for all that is in the document or shadow root of a node, and in the open ones in it. */
const APPEARING_IN = `function (max) {
  const roots = [this.getRootNode()];
  for (const root of roots) for (const el of root.querySelectorAll("*")) if (el.shadowRoot) roots.push(el.shadowRoot);
  const found = new Set(roots.flatMap((r) => r.getAnimations()).filter((a) => !(a instanceof CSSAnimation) && !a.effect.pseudoElement).filter(${SHOWS}).map((a) => a.effect.target));
  return [...found].slice(0, max);
}`;

/** Which of these elements blink, or are about to appear? */
async function appearing(t: CDPTransport, sessionId: string | undefined, ids: number[]): Promise<Set<number>> {
  if (!ids.length || ids.length > MAX_ASKED) return new Set(ids);
  const objectGroup = "uir-appearing";
  const out = new Set<number>();
  await Promise.all(
    ids.map(async (backendNodeId) => {
      try {
        const { object } = await t.send<{ object: { objectId?: string } }>("DOM.resolveNode", { backendNodeId, objectGroup }, sessionId);
        const { result } = await t.send<{ result: { value?: unknown } }>("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: APPEARING, returnByValue: true }, sessionId);
        if (result.value !== false) out.add(backendNodeId);
      } catch {
        out.add(backendNodeId); // it went away meanwhile: no telling
      }
    }),
  );
  await t.send("Runtime.releaseObjectGroup", { objectGroup }, sessionId).catch(() => {});
  return out;
}

/**
 * The same for a page that hides more than can be asked one by one. What a style
 * sheet moves says so in its styles; for the rest, ask the documents and shadow
 * roots. (Not noticed: a closed one directly in another closed one.)
 */
async function appearingIn(t: CDPTransport, sessionId: string | undefined, hidden: Unseen[]): Promise<Set<number>> {
  const objectGroup = "uir-appearing-in";
  const out = await appearing(t, sessionId, hidden.flatMap((d) => d.moving));
  if (hidden.reduce((sum, d) => sum + d.animated, 0) > MAX_ANIMATED) return out;
  await Promise.all(
    hidden.flatMap((d) => d.roots).slice(0, MAX_ASKED).map(async (backendNodeId) => {
      try {
        const { object } = await t.send<{ object: { objectId?: string } }>("DOM.resolveNode", { backendNodeId, objectGroup }, sessionId);
        const { result } = await t.send<{ result: { objectId?: string } }>(
          "Runtime.callFunctionOn",
          { objectId: object.objectId, functionDeclaration: APPEARING_IN, arguments: [{ value: MAX_ASKED }], objectGroup },
          sessionId,
        );
        const list = await t.send<{ result: Array<{ name: string; value?: { objectId?: string } }> }>("Runtime.getProperties", { objectId: result.objectId, ownProperties: true }, sessionId);
        await Promise.all(
          list.result
            .filter((p) => /^\d+$/.test(p.name))
            .map(async (p) => {
              const { node } = await t.send<{ node: { backendNodeId: number } }>("DOM.describeNode", { objectId: p.value?.objectId }, sessionId);
              out.add(node.backendNodeId);
            }),
        );
      } catch {
        // It went away meanwhile.
      }
    }),
  );
  await t.send("Runtime.releaseObjectGroup", { objectGroup }, sessionId).catch(() => {});
  return out;
}

/** backendNodeIds per document of a snapshot whose first computed style is `cursor`. */
export function clickablesIn(snap: DomSnapshot): Array<{ frameId: string; ids: number[] }> {
  const str = (i: number | undefined) => (i === undefined || i < 0 ? "" : (snap.strings[i] ?? ""));
  return snap.documents.map((doc) => {
    const { parentIndex, nodeType, nodeName, nodeValue, backendNodeId, attributes } = doc.nodes;
    const size = parentIndex.length;
    const cursor = new Map<number, string>();
    const boxed = new Set<number>();
    doc.layout.nodeIndex.forEach((n, i) => {
      if (cursor.has(n)) return;
      cursor.set(n, str(doc.layout.styles[i]?.[0]));
      const b = doc.layout.bounds[i];
      if (b && b[2]! >= 2 && b[3]! >= 2) boxed.add(n);
    });
    // Chrome counts every label, whether or not anything comes of pressing it.
    const listens = new Set(doc.nodes.isClickable.index.filter((i) => str(nodeName[i]).toUpperCase() !== "LABEL"));

    // Parents come before their children, so one pass each way is enough.
    const control = new Uint8Array(size);
    const inControl = new Uint8Array(size);
    const holdsControl = new Uint8Array(size);
    const text = new Uint32Array(size);
    const picture = new Uint8Array(size);
    const drag = new Uint8Array(size);
    /** Fields that are not drawn, whose label is all a person can press. */
    const unseen = new Set<string>();
    const seen = new Set<string>();
    const labelFor = new Map<number, string>();
    const holdsUnseen = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      const p = parentIndex[i]!;
      if (nodeType[i] === 1) {
        const name = str(nodeName[i]).toUpperCase();
        const at: Record<string, string> = {};
        const raw = attributes[i] ?? [];
        for (let k = 0; k + 1 < raw.length; k += 2) at[str(raw[k])] = str(raw[k + 1]);
        const drawn = cursor.has(i);
        const isControl =
          CONTROL_TAGS.has(name) || ((name === "A" || name === "AREA") && at.href !== undefined) || CONTROL_ROLES.has(at.role ?? "") || (at.contenteditable !== undefined && at.contenteditable !== "false");
        if (isControl && drawn) {
          control[i] = 1;
          if (at.id) seen.add(at.id);
        }
        else if (isControl && name === "INPUT" && at.type !== "hidden") {
          if (at.id) unseen.add(at.id);
          for (let a = p; a >= 0; a = parentIndex[a]!) holdsUnseen[a] = 1;
        }
        if (PICTURES.has(name)) picture[i] = 1;
        if (name === "LABEL") labelFor.set(i, at.for ?? "");
        if (at.draggable === "true") drag[i] = 1;
      }
      inControl[i] = control[i]! | (p >= 0 ? inControl[p]! : 0);
    }
    for (let i = size - 1; i >= 0; i--) {
      if (nodeType[i] === 3 && cursor.has(i)) text[i]! += str(nodeValue[i]).trim().length;
      const p = parentIndex[i]!;
      if (p < 0) continue;
      text[p]! += text[i]!;
      picture[p]! |= picture[i]!;
      if (control[i] || holdsControl[i]) holdsControl[p] = 1;
    }
    // A label is pressed through its field, unless that field cannot be seen.
    const standsIn = (i: number) => labelFor.has(i) && (unseen.has(labelFor.get(i)!) || (!labelFor.get(i) && !!holdsUnseen[i] && !holdsControl[i]));
    for (const [i, id] of labelFor) if (!standsIn(i) && (seen.has(id) || (!id && holdsControl[i]))) inControl[i] = 1;
    for (let i = 0; i < size; i++) {
      const p = parentIndex[i]!;
      if (p >= 0 && inControl[p]) inControl[i] = 1;
    }

    const found = new Set<number>();
    /** Has an element inside that was found, so listening alone is not a reason. */
    const holdsFound = new Uint8Array(size);
    const hand = (i: number) => HANDS.has(cursor.get(i) ?? "");
    for (let i = size - 1; i >= 0; i--) {
      const p = parentIndex[i]!;
      const name = str(nodeName[i]).toUpperCase();
      if (nodeType[i] === 1 && boxed.has(i) && !inControl[i] && name !== "HTML" && name !== "BODY") {
        const edge = hand(i) && !(p >= 0 && hand(p));
        if (
          drag[i] ||
          standsIn(i) ||
          (listens.has(i) && hand(i)) ||
          // Something to see, not a bare layer that lies over a link.
          (edge && !holdsControl[i] && !holdsFound[i] && (text[i]! > 0 || !!picture[i])) ||
          (listens.has(i) && !holdsControl[i] && !holdsFound[i] && text[i]! > 0 && text[i]! <= MAX_TEXT)
        ) {
          found.add(i);
        }
      }
      if (p >= 0 && (found.has(i) || holdsFound[i])) holdsFound[p] = 1;
    }
    return { frameId: str(doc.frameId), ids: [...found].map((i) => backendNodeId[i]!) };
  });
}

/**
 * Encoded backendNodeIds (see {@link FrameTracker}) of such elements in every frame.
 * `unseen` is filled with those of what cannot be seen (see {@link unseenIn}).
 */
export async function findClickables(t: CDPTransport, frames: FrameTracker, unseen?: Set<number>): Promise<Set<number>> {
  const all = frames.current;
  const out = new Set<number>();
  await Promise.all(
    [...new Set(all.map((f: FrameRef) => f.sessionId))].map(async (sessionId) => {
      // An old or embedded Chrome may lack this; the page still reads without it.
      const snap = await t.send<DomSnapshot>("DOMSnapshot.captureSnapshot", { computedStyles: STYLES }, sessionId).catch(() => undefined);
      if (!snap?.documents) return;
      const collect = (found: Array<{ frameId: string; ids: number[] }>, into: Set<number>) => {
        for (const { frameId, ids } of found) {
          const frame = all.find((f) => f.sessionId === sessionId && f.frameId === frameId);
          if (frame) for (const id of ids) into.add(frames.encode(frame, id));
        }
      };
      collect(clickablesIn(snap), out);
      if (!unseen) return;
      let hidden = unseenIn(snap);
      const hiding = hidden.flatMap((d) => d.hiding);
      // Pages with a faint button in each of a thousand rows are not asked about every one.
      const alive = await (hiding.length <= MAX_ASKED ? appearing(t, sessionId, hiding) : appearingIn(t, sessionId, hidden));
      if (alive.size) hidden = unseenIn(snap, alive);
      collect(hidden, unseen);
    }),
  );
  return out;
}
