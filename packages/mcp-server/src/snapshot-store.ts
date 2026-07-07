/**
 * Snapshot store: keeps the last few IR snapshots so `get_ui_diff` can return
 * only what changed. Versions increment per snapshot; a main-frame navigation
 * marks the baseline dirty so the next diff returns a full snapshot with
 * `reset: true`.
 */

import { computeDiff, type UIDiff, type UITree } from "@ui-reflect/schema";

export interface StoredSnapshot {
  tree: UITree;
  /** id → backendDOMNodeId at this version, for element resolution. */
  backendIds: Map<string, number>;
}

/** How many snapshots to retain for diffing. */
const KEEP = 3;

export class SnapshotStore {
  private snapshots = new Map<number, StoredSnapshot>();
  private order: number[] = [];
  private version = 0;
  private navigatedSince = new Set<number>();

  /** The current (latest) version, or 0 if nothing captured yet. */
  get currentVersion(): number {
    return this.version;
  }

  get current(): StoredSnapshot | undefined {
    return this.snapshots.get(this.version);
  }

  /** Record a fresh snapshot, assigning it the next version number. */
  record(tree: UITree, backendIds: Map<string, number>): number {
    this.version += 1;
    const v = this.version;
    const stamped: UITree = { ...tree, v };
    this.snapshots.set(v, { tree: stamped, backendIds });
    this.order.push(v);
    while (this.order.length > KEEP) {
      const evicted = this.order.shift()!;
      this.snapshots.delete(evicted);
      this.navigatedSince.delete(evicted);
    }
    return v;
  }

  /** Mark that the main frame navigated — diffs across this boundary reset. */
  markNavigated(): void {
    // Every currently-known version is now across a navigation boundary.
    for (const v of this.order) this.navigatedSince.add(v);
  }

  private crossedNavigation(since: number): boolean {
    return this.navigatedSince.has(since);
  }

  /**
   * Diff the current snapshot against `since`. Returns `{ reset: true }` in the
   * diff when `since` is unknown, evicted, or separated by a navigation — the
   * caller then sends the full current snapshot.
   */
  diffFrom(since: number): { diff: UIDiff; reset: boolean } {
    const cur = this.current;
    if (!cur) throw new Error("no snapshot recorded yet");

    const prev = this.snapshots.get(since);
    if (!prev || this.crossedNavigation(since)) {
      return {
        reset: true,
        diff: { v: cur.tree.v, reset: true, add: cur.tree.nodes },
      };
    }
    return { reset: false, diff: computeDiff(prev.tree, cur.tree) };
  }
}
