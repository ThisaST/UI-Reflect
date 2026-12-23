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

/** backendNodeIds per document of a snapshot taken with `computedStyles: ["cursor"]`. */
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

/** Encoded backendNodeIds (see {@link FrameTracker}) of such elements in every frame. */
export async function findClickables(t: CDPTransport, frames: FrameTracker): Promise<Set<number>> {
  const all = frames.current;
  const out = new Set<number>();
  await Promise.all(
    [...new Set(all.map((f: FrameRef) => f.sessionId))].map(async (sessionId) => {
      // An old or embedded Chrome may lack this; the page still reads without it.
      const snap = await t.send<DomSnapshot>("DOMSnapshot.captureSnapshot", { computedStyles: ["cursor"] }, sessionId).catch(() => undefined);
      if (!snap?.documents) return;
      for (const { frameId, ids } of clickablesIn(snap)) {
        const frame = all.find((f) => f.sessionId === sessionId && f.frameId === frameId);
        if (frame) for (const id of ids) out.add(frames.encode(frame, id));
      }
    }),
  );
  return out;
}
