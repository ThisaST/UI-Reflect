/**
 * High-level page reflection: drive CDP through a CDPTransport to produce a
 * compact IR snapshot of the current page.
 *
 * Pipeline: enable domains → (optional navigate) → getFullAXTree →
 * (spatial only) gather geometry + viewport → reflectAXTree.
 */

import { reflectAXTree, type ReflectResult } from "../reflect.js";
import type { StableIds } from "../stable-ids.js";
import type { AXTreeResult, CDPTransport, PxBox, Viewport } from "../transport.js";

export interface ReflectPageOptions {
  /** Navigate here first; otherwise reflect the current page. */
  url?: string;
  /** Include bbox coordinates. Default false (lighter than ARIA snapshots). */
  spatial?: boolean;
  /** Snapshot version to stamp. */
  version?: number;
  /** Milliseconds to wait after navigation for the page to settle. */
  settleMs?: number;
  /** Parent ids whose `…×N more` collapse is lifted (see schema `sentinelParent`). */
  expand?: ReadonlySet<string>;
  /** Session-scoped id allocator, so nodes keep their ids between captures. */
  ids?: StableIds;
}

export interface ReflectPageResult extends ReflectResult {
  /** The raw AXTree, kept so callers can measure the baseline token cost. */
  rawAX: AXTreeResult;
}

/**
 * Chrome dropped the load and stayed on the page it was on, usually because the
 * URL returned no content (204) or started a download. Other failures (DNS, refused, empty 5xx)
 * do navigate, to Chrome's own error page, so a snapshot shows them.
 */
export class NavigationAbortedError extends Error {
  constructor() {
    // Trusted context: no URL and no page content in the message.
    super(
      "the page load was aborted (net::ERR_ABORTED), usually because the URL returns no content or starts a download. " +
        "No new page was opened; take a snapshot without `url` to read the page that is open now.",
    );
    this.name = "NavigationAbortedError";
  }
}

async function enableDomains(t: CDPTransport): Promise<void> {
  await t.send("Page.enable");
  await t.send("DOM.enable");
  await t.send("Accessibility.enable");
}

async function isLoaded(t: CDPTransport): Promise<boolean> {
  const { result } = await t.send<{ result?: { value?: unknown } }>("Runtime.evaluate", {
    expression: "document.readyState",
  });
  return result?.value === "complete";
}

async function getViewport(t: CDPTransport): Promise<Viewport> {
  const m = await t.send<{
    cssVisualViewport?: { clientWidth: number; clientHeight: number; pageX: number; pageY: number };
    cssLayoutViewport?: { clientWidth: number; clientHeight: number };
  }>("Page.getLayoutMetrics");
  const vv = m.cssVisualViewport ?? m.cssLayoutViewport;
  return {
    width: vv?.clientWidth ?? 1280,
    height: vv?.clientHeight ?? 800,
    scrollX: m.cssVisualViewport?.pageX ?? 0,
    scrollY: m.cssVisualViewport?.pageY ?? 0,
  };
}

/** Best-effort geometry for every AX node that has a backend DOM node. */
async function gatherGeometry(
  t: CDPTransport,
  ax: AXTreeResult,
): Promise<Map<number, PxBox>> {
  const geometry = new Map<number, PxBox>();
  const seen = new Set<number>();
  for (const n of ax.nodes) {
    const backendId = n.backendDOMNodeId;
    if (backendId === undefined || seen.has(backendId)) continue;
    seen.add(backendId);
    try {
      const { model } = await t.send<{ model: { content: number[] } }>("DOM.getBoxModel", {
        backendNodeId: backendId,
      });
      const q = model.content; // [x1,y1,x2,y2,x3,y3,x4,y4]
      const xs = [q[0]!, q[2]!, q[4]!, q[6]!];
      const ys = [q[1]!, q[3]!, q[5]!, q[7]!];
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      geometry.set(backendId, { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
    } catch {
      // Nodes without a layout box (display:none, detached) — simply skip.
    }
  }
  return geometry;
}

/** Re-reads allowed when a navigation lands mid-capture (redirect chains). */
const MAX_REREADS = 3;

export async function reflectPage(
  t: CDPTransport,
  opts: ReflectPageOptions = {},
): Promise<ReflectPageResult> {
  await enableDomains(t);

  if (opts.url) {
    let off = () => {};
    const navigated = new Promise<void>((resolve) => {
      off = t.on("Page.loadEventFired", () => resolve());
    });
    try {
      const { errorText, loaderId } = await t.send<{ errorText?: string; loaderId?: string }>(
        "Page.navigate",
        { url: opts.url },
      );
      if (errorText === "net::ERR_ABORTED") throw new NavigationAbortedError();
      // No loaderId means the URL only jumped within the open document (`#section`).
      // That fires no load event, so wait only if the document is still loading.
      if (loaderId || !(await isLoaded(t))) await Promise.race([navigated, delay(15000)]);
    } finally {
      off();
    }
    if (opts.settleMs) await delay(opts.settleMs);
  }

  let rawAX: AXTreeResult;
  let geometry: Map<number, PxBox> | undefined;
  let viewport: Viewport | undefined;
  // If the page navigates while it is being read, what we hold is the OLD
  // document; numbering it under the new one's ids would mix the two. Re-read.
  for (let attempt = 0; ; attempt++) {
    const generation = opts.ids?.generation;
    rawAX = await t.send<AXTreeResult>("Accessibility.getFullAXTree");
    if (opts.spatial) {
      viewport = await getViewport(t);
      geometry = await gatherGeometry(t, rawAX);
    }
    if (opts.ids?.generation === generation || attempt >= MAX_REREADS) break;
  }

  const result = reflectAXTree(rawAX, {
    spatial: opts.spatial,
    geometry,
    viewport,
    version: opts.version,
    expand: opts.expand,
    ids: opts.ids,
  });

  return { ...result, rawAX };
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
