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

/**
 * Why a diff could not be computed incrementally and had to return a full
 * snapshot. Clients need to tell these apart: `navigated` is normal and
 * expected, while `evicted` means the caller held a baseline too long (or
 * perceived too often) and is silently paying for full re-reads.
 */
export type ResetReason = "navigated" | "evicted" | "unknown-version";

/**
 * How many snapshots to retain for diffing.
 *
 * This was 3, which is barely enough to survive the intended strict
 * perceive→act→diff alternation and nothing else: a client that looked at the
 * page a couple of extra times between diffs had its baseline evicted and got a
 * silent full re-read — the exact cost `get_ui_diff` exists to avoid. Retaining
 * more trades a few MB of trees for a diff that keeps working under realistic
 * usage; the cap is constructor-configurable for memory-sensitive hosts.
 */
export const DEFAULT_KEEP = 10;

export class SnapshotStore {
  private snapshots = new Map<number, StoredSnapshot>();
  private order: number[] = [];
  private version = 0;
  private navigatedSince = new Set<number>();

  /** @param keep how many snapshots to retain for diffing (default {@link DEFAULT_KEEP}) */
  constructor(private readonly keep: number = DEFAULT_KEEP) {
    if (!Number.isInteger(keep) || keep < 2) {
      throw new RangeError(`SnapshotStore: keep must be an integer >= 2 (got ${keep})`);
    }
  }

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
    while (this.order.length > this.keep) {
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
  diffFrom(since: number): { diff: UIDiff; reset: boolean; reason?: ResetReason } {
    const cur = this.current;
    if (!cur) throw new Error("no snapshot recorded yet");

    const prev = this.snapshots.get(since);
    // Navigation is checked first: it is the legitimate reason to reset, and a
    // version can be both navigated-past and evicted.
    const reason: ResetReason | undefined = this.crossedNavigation(since)
      ? "navigated"
      : prev
        ? undefined
        : since > 0 && since <= this.version
          ? "evicted"
          : "unknown-version";

    if (reason) {
      return {
        reset: true,
        reason,
        diff: { v: cur.tree.v, reset: true, add: cur.tree.nodes },
      };
    }
    return { reset: false, diff: computeDiff(prev!.tree, cur.tree) };
  }
}
