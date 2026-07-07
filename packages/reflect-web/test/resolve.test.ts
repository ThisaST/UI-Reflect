import { describe, it, expect } from "vitest";
import { ElementResolver } from "../src/resolve.js";
import { normalizeBox, isOffViewport, isZeroArea } from "../src/normalize.js";
import type { Viewport } from "../src/transport.js";

describe("ElementResolver", () => {
  it("resolves ids to backend node ids and tracks version", () => {
    const r = new ElementResolver();
    r.update(new Map([["e1", 42], ["e2", 43]]), 3);
    expect(r.currentVersion).toBe(3);
    expect(r.resolveBackendId("e1")).toBe(42);
    expect(r.has("e2")).toBe(true);
    expect(r.resolveBackendId("nope")).toBeUndefined();
  });

  it("invalidates the whole map on navigation", () => {
    const r = new ElementResolver();
    r.update(new Map([["e1", 1]]), 1);
    r.invalidateAll();
    expect(r.has("e1")).toBe(false);
  });

  it("invalidates specific ids on diff removals", () => {
    const r = new ElementResolver();
    r.update(new Map([["e1", 1], ["e2", 2]]), 1);
    r.invalidateIds(["e1"]);
    expect(r.has("e1")).toBe(false);
    expect(r.has("e2")).toBe(true);
  });

  it("computes a bbox center for coordinate-click fallback", () => {
    expect(ElementResolver.bboxCenter([100, 200, 40, 20])).toEqual({ x: 120, y: 210 });
  });
});

describe("normalize", () => {
  const vp: Viewport = { width: 1000, height: 500, scrollX: 0, scrollY: 0 };

  it("scales page px to 0–1000 viewport ints", () => {
    expect(normalizeBox({ x: 500, y: 250, w: 100, h: 50 }, vp)).toEqual([500, 500, 100, 100]);
  });

  it("accounts for scroll offset", () => {
    const scrolled: Viewport = { ...vp, scrollY: 250 };
    expect(normalizeBox({ x: 0, y: 250, w: 100, h: 50 }, scrolled)).toEqual([0, 0, 100, 100]);
  });

  it("clamps out-of-range coordinates", () => {
    const [x, y] = normalizeBox({ x: 5000, y: 5000, w: 10, h: 10 }, vp);
    expect(x).toBe(1000);
    expect(y).toBe(1000);
  });

  it("detects off-viewport and zero-area boxes", () => {
    expect(isOffViewport({ x: 0, y: 600, w: 10, h: 10 }, vp)).toBe(true);
    expect(isOffViewport({ x: 0, y: 10, w: 10, h: 10 }, vp)).toBe(false);
    expect(isZeroArea({ x: 0, y: 0, w: 0, h: 10 })).toBe(true);
    expect(isZeroArea({ x: 0, y: 0, w: 10, h: 10 })).toBe(false);
  });
});
