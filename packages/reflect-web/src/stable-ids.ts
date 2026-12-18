/**
 * Snapshot ids that persist across captures of the same page.
 *
 * Ids used to be positional (`e1`, `e2`, … in walk order), so inserting one
 * node renumbered everything after it: an agent still holding `e53` for Submit
 * could click a different element, and nothing would notice. Here an id belongs
 * to a node, keyed by Chrome's own identifiers:
 *
 *   - `backendDOMNodeId`, fixed for the life of the DOM node;
 *   - else the AX `nodeId` (generated text has no DOM node of its own).
 *
 * The guarantee: within one StableIds, an id never names a different element.
 * It can disappear: a framework that re-creates an element gives it a new DOM
 * node, hence a new id. Ids are never reused, so one from an earlier page is
 * refused rather than matched by accident.
 *
 * Every handle is paid for in tokens, so ids stay short: not the raw Chrome
 * number, and not one ever-growing count either (`#e20412` costs a token more
 * than `#e53`, about 5% of a typical page). Each page restarts at 1 under its
 * own letters instead: `e1…`, then `f1…`, …, `z1…`, `aa1…`.
 */

import type { AXNode } from "./transport.js";

/** 0 → "e", 1 → "f", …, 21 → "z", 22 → "aa", 23 → "ab", … (never repeats). */
function pagePrefix(page: number): string {
  let s = "";
  for (let n = page + 5; n > 0; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(97 + ((n - 1) % 26)) + s;
  }
  return s;
}

export class StableIds {
  private ids = new Map<string, string>();
  private seq = 0;
  private gen = 0;

  /** Bumped by {@link navigated}; lets a capture notice it straddled one. */
  get generation(): number {
    return this.gen;
  }

  /** The document was replaced: its node identifiers mean nothing any more. */
  navigated(): void {
    this.ids.clear();
    this.seq = 0;
    this.gen += 1;
  }

  /** Begin one capture; the returned function gives each AX node its id. */
  capture(): (node: AXNode) => string {
    const seen = new Map<string, number>();
    return (node) => {
      const key =
        node.backendDOMNodeId !== undefined ? `dom:${node.backendDOMNodeId}` : `ax:${node.nodeId}`;
      // Two AX nodes backed by one DOM node must still get distinct ids.
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      const slot = `${key}/${n}`;
      let id = this.ids.get(slot);
      if (id === undefined) {
        id = `${pagePrefix(this.gen)}${++this.seq}`;
        this.ids.set(slot, id);
      }
      return id;
    };
  }
}
