/**
 * Coordinate normalization: CSS-pixel page boxes → integer 0–1000 viewport
 * coordinates. Only used in spatial mode (see the bbox decision in
 * docs/schema-spec.md); the default snapshot omits bbox entirely.
 */

import type { BBox } from "@ui-reflect/schema";
import type { PxBox, Viewport } from "./transport.js";

function clamp(n: number, lo: number, hi: number): number {
  return n < lo ? lo : n > hi ? hi : n;
}

/**
 * Normalize a CSS-pixel page box to a 0–1000 viewport-relative integer bbox.
 * X and Y are scaled independently against viewport width/height. Boxes are
 * clamped to [0,1000]; a fully off-screen box is still representable so callers
 * can mark it `off:1` rather than dropping it.
 */
export function normalizeBox(box: PxBox, vp: Viewport): BBox {
  const sx = vp.scrollX ?? 0;
  const sy = vp.scrollY ?? 0;
  const relX = box.x - sx;
  const relY = box.y - sy;
  const w = Math.max(1, vp.width);
  const h = Math.max(1, vp.height);

  const nx = clamp(Math.round((relX / w) * 1000), 0, 1000);
  const ny = clamp(Math.round((relY / h) * 1000), 0, 1000);
  const nw = clamp(Math.round((box.w / w) * 1000), 0, 1000);
  const nh = clamp(Math.round((box.h / h) * 1000), 0, 1000);
  return [nx, ny, nw, nh];
}

/**
 * True when a box lies (mostly) below or right of the viewport — i.e. an agent
 * must scroll to reach it. Such nodes get `off:1` rather than being dropped.
 */
export function isOffViewport(box: PxBox, vp: Viewport): boolean {
  const sy = vp.scrollY ?? 0;
  const sx = vp.scrollX ?? 0;
  const relTop = box.y - sy;
  const relLeft = box.x - sx;
  return relTop >= vp.height || relLeft >= vp.width || box.y + box.h < sy;
}

/** True when the box has zero area (invisible). */
export function isZeroArea(box: PxBox): boolean {
  return box.w <= 0 || box.h <= 0;
}
