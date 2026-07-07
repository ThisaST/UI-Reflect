/**
 * Element resolution: map a snapshot id back to a live DOM node so an agent can
 * act on it. Session-scoped and invalidation-aware.
 *
 * Invalidation rules (from docs/web-reflector.md):
 *   - a navigation invalidates the WHOLE map (backendNodeIds are not stable
 *     across navigations),
 *   - a diff with `rm` entries invalidates those ids (and callers should treat
 *     ancestors of removed nodes as suspect).
 *
 * This class is transport-agnostic; the actual click/type is issued by the
 * caller (MCP server / bench) which owns the CDPTransport.
 */

import type { BBox } from "@ui-reflect/schema";

export class ElementResolver {
  private backendIds = new Map<string, number>();
  private version = 0;

  /** Replace the map for a new snapshot version. */
  update(backendIds: Map<string, number>, version: number): void {
    this.backendIds = new Map(backendIds);
    this.version = version;
  }

  /** Current snapshot version this resolver reflects. */
  get currentVersion(): number {
    return this.version;
  }

  /** True when `id` is present in the current snapshot. */
  has(id: string): boolean {
    return this.backendIds.has(id);
  }

  /** Resolve an id to a backendDOMNodeId, or undefined if unknown/stale. */
  resolveBackendId(id: string): number | undefined {
    return this.backendIds.get(id);
  }

  /** Drop the whole map (navigation). */
  invalidateAll(): void {
    this.backendIds.clear();
  }

  /** Drop specific ids (diff removals). */
  invalidateIds(ids: Iterable<string>): void {
    for (const id of ids) this.backendIds.delete(id);
  }

  /** Center point of a normalized bbox, for coordinate-click fallback. */
  static bboxCenter(bbox: BBox): { x: number; y: number } {
    return { x: bbox[0] + Math.round(bbox[2] / 2), y: bbox[1] + Math.round(bbox[3] / 2) };
  }
}
