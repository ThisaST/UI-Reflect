/**
 * Frames: reading one accessibility tree across every iframe on the page.
 *
 * `Accessibility.getFullAXTree` stops at a frame boundary, so a payment form or
 * an embedded editor used to be missing from the snapshot without a word. Same-
 * process frames are read through the page's own session; cross-site frames run
 * in another process and need a session of their own (`Target.setAutoAttach`).
 *
 * `backendNodeId` is only unique within one process, so a node outside the main
 * frame is identified by `frame index * STRIDE + backendNodeId`. The main frame
 * has index 0, which leaves its ids exactly as Chrome gave them.
 */

import type { AXNode, AXTreeResult, CDPTransport } from "../transport.js";

const STRIDE = 2 ** 32;
/** Ad-heavy pages carry dozens of frames; read at most this many. */
const MAX_FRAMES = 40;

export interface FrameRef {
  /** 0 is the main frame. */
  index: number;
  /** Undefined only for a transport that cannot list frames. */
  frameId?: string;
  /** CDP session that owns the frame; undefined = the page's own. */
  sessionId?: string;
  parent?: FrameRef;
  /** The `<iframe>` element, as a backendNodeId in the parent's session. */
  ownerBackendId?: number;
}

interface FrameTreeNode {
  frame: { id: string; loaderId?: string };
  childFrames?: FrameTreeNode[];
}

export class FrameTracker {
  private readonly main: FrameRef = { index: 0 };
  private frames: FrameRef[] = [this.main];
  private indexOf = new Map<string, number>();
  private nextIndex = 1;
  /** Attached out-of-process frame sessions → the session they hang off. */
  private sessions = new Map<string, { parentSession?: string }>();
  /** Frames left out of the last read because the page has too many. */
  skipped = 0;
  /** Sessions whose frames stopped answering, and are left out. */
  readonly mute = new Set<string>();
  private started: Promise<void> | undefined;
  /** Sessions still being set up; a read waits for them. */
  private pending = new Set<Promise<void>>();
  private listeners: Array<(sessionId: string) => Promise<unknown>> = [];

  constructor(private readonly t: CDPTransport) {}

  /** Run for every frame session that attaches, now or later. */
  onSession(fn: (sessionId: string) => Promise<unknown>): void {
    this.listeners.push(fn);
  }

  /** Leave out the frames of a session that does not answer. */
  drop(sessionId: string): void {
    if (this.sessions.delete(sessionId)) this.mute.add(sessionId);
  }

  start(): Promise<void> {
    return (this.started ??= this.attach());
  }

  private async attach(): Promise<void> {
    this.t.on("Target.attachedToTarget", (p, parentSession) => {
      const { sessionId, targetInfo } = p as { sessionId: string; targetInfo: { type: string } };
      if (targetInfo.type !== "iframe") return;
      this.sessions.set(sessionId, { parentSession });
      const work = this.prepare(sessionId).finally(() => this.pending.delete(work));
      this.pending.add(work);
    });
    this.t.on("Target.detachedFromTarget", (p) => {
      const { sessionId } = p as { sessionId: string };
      this.sessions.delete(sessionId);
      this.mute.delete(sessionId);
    });
    await this.autoAttach();
  }

  private async autoAttach(sessionId?: string): Promise<void> {
    await this.t
      .send(
        "Target.setAutoAttach",
        { autoAttach: true, waitForDebuggerOnStart: false, flatten: true, filter: [{ type: "iframe" }] },
        sessionId,
      )
      .catch(() => {}); // an old or embedded Chrome: same-process frames still work
  }

  private async prepare(sessionId: string): Promise<void> {
    try {
      await Promise.all([
        ...["Page.enable", "DOM.enable", "Accessibility.enable"].map((m) => this.t.send(m, {}, sessionId)),
        this.autoAttach(sessionId),
        ...this.listeners.map((f) => f(sessionId)),
      ]);
    } catch {
      this.sessions.delete(sessionId); // gone again before we got to it
    }
  }

  /** The frame and raw backendNodeId behind an encoded id; undefined once that frame is gone. */
  decode(encoded: number): { frame: FrameRef; backendNodeId: number } | undefined {
    const index = Math.floor(encoded / STRIDE);
    const frame = this.frames.find((f) => f.index === index);
    return frame && { frame, backendNodeId: encoded % STRIDE };
  }

  encode(frame: FrameRef, backendNodeId: number): number {
    return frame.index * STRIDE + backendNodeId;
  }

  /** The frames of the last read. */
  get current(): readonly FrameRef[] {
    return this.frames;
  }

  get mainFrame(): FrameRef {
    return this.main;
  }

  /** Every frame on the page, parents before children. */
  private async list(): Promise<FrameRef[]> {
    const out: FrameRef[] = [this.main];
    this.skipped = 0;
    const visit = (n: FrameTreeNode, sessionId: string | undefined, parent: FrameRef | undefined): void => {
      let ref = this.main;
      if (parent) {
        // Per document, not per frame: after a cross-site load the new process
        // may hand out a backendNodeId the old document already used.
        const doc = `${n.frame.id}/${n.frame.loaderId ?? ""}`;
        let index = this.indexOf.get(doc);
        if (index === undefined) this.indexOf.set(doc, (index = this.nextIndex++));
        ref = { index, frameId: n.frame.id, sessionId, parent };
        out.push(ref);
      } else {
        this.main.frameId = n.frame.id;
      }
      for (const c of n.childFrames ?? []) {
        if (out.length < MAX_FRAMES) visit(c, sessionId, ref);
        else this.skipped++;
      }
    };
    const tree = async (sessionId?: string) =>
      (await this.t.send<{ frameTree?: FrameTreeNode }>("Page.getFrameTree", {}, sessionId)).frameTree;

    const top = await tree();
    if (top) visit(top, undefined, undefined);
    // Sessions attach parent first, so a nested frame's parent is already listed.
    for (const [sessionId, { parentSession }] of this.sessions) {
      if (out.length >= MAX_FRAMES) {
        this.skipped++;
        continue;
      }
      const sub = await tree(sessionId).catch(() => undefined);
      if (!sub) continue;
      for (const parent of out.filter((f) => f.sessionId === parentSession)) {
        const owner = await this.owner(parent, sub.frame.id);
        if (owner === undefined) continue;
        visit(sub, sessionId, parent);
        break;
      }
    }
    return out;
  }

  private async owner(parent: FrameRef, frameId: string): Promise<number | undefined> {
    try {
      const r = await this.t.send<{ backendNodeId?: number }>("DOM.getFrameOwner", { frameId }, parent.sessionId);
      return r.backendNodeId;
    } catch {
      return undefined;
    }
  }

  /** The accessibility tree of the page with every readable frame grafted in. */
  async readTree(): Promise<AXTreeResult> {
    await Promise.all(this.pending);
    const [frames, root] = await Promise.all([
      this.list(),
      this.t.send<AXTreeResult>("Accessibility.getFullAXTree"),
    ]);
    const nodes: AXNode[] = [...(root.nodes ?? [])];
    const byBackend = new Map<number, AXNode>();
    const note = (ns: AXNode[]) => {
      for (const n of ns) if (n.backendDOMNodeId !== undefined && !n.ignored) byBackend.set(n.backendDOMNodeId, n);
    };
    note(nodes);

    const parts = await Promise.all(
      frames.slice(1).map(async (f) => {
        try {
          const [ownerId, ax] = await Promise.all([
            this.owner(f.parent!, f.frameId!),
            this.t.send<AXTreeResult>("Accessibility.getFullAXTree", { frameId: f.frameId }, f.sessionId),
          ]);
          return { f, ownerId, ax };
        } catch {
          return undefined; // removed while we were reading
        }
      }),
    );
    for (const part of parts) {
      if (!part || part.ownerId === undefined) continue;
      const { f, ownerId, ax } = part;
      f.ownerBackendId = ownerId;
      // A hidden iframe has no node in its parent's tree: leave it out as well.
      const host = byBackend.get(this.encode(f.parent!, ownerId));
      const top = ax.nodes[0];
      if (!host || !top || !top.childIds?.length) continue;
      const pre = (id: string) => `${f.index}:${id}`;
      const mine = ax.nodes.map((n) => ({
        ...n,
        nodeId: pre(n.nodeId),
        childIds: n.childIds?.map(pre),
        backendDOMNodeId: n.backendDOMNodeId === undefined ? undefined : this.encode(f, n.backendDOMNodeId),
      }));
      host.childIds = [...(host.childIds ?? []), pre(top.nodeId)];
      nodes.push(...mine);
      note(mine);
    }
    this.frames = frames;
    return { nodes };
  }

  /** Where an out-of-process frame's process starts, in page coordinates. */
  async originOf(frame: FrameRef): Promise<{ x: number; y: number }> {
    let f = frame;
    while (f.parent && f.parent.sessionId === f.sessionId) f = f.parent;
    return this.toPage(f, 0, 0, { w: 1, h: 1 });
  }

  /**
   * Map a point in a frame's own viewport to the page viewport. `size` is the
   * frame's inner size, so a CSS-scaled iframe maps correctly too.
   */
  async toPage(frame: FrameRef, x: number, y: number, size: { w: number; h: number }): Promise<{ x: number; y: number }> {
    let at = { x, y };
    let f = frame;
    let inner: { w: number; h: number } | undefined = size;
    while (f.parent && f.ownerBackendId !== undefined) {
      const { model } = await this.t.send<{ model: { content: number[]; width: number; height: number } }>(
        "DOM.getBoxModel",
        { backendNodeId: f.ownerBackendId },
        f.parent.sessionId,
      );
      const q = model.content;
      const w = inner?.w || model.width || 1;
      const h = inner?.h || model.height || 1;
      at = { x: q[0]! + (at.x * (q[2]! - q[0]!)) / w, y: q[1]! + (at.y * (q[7]! - q[1]!)) / h };
      // Chrome reports the box relative to the top of the parent's process, so
      // continue from the frame that process starts at.
      f = f.parent;
      while (f.parent && f.parent.sessionId === f.sessionId) f = f.parent;
      inner = undefined;
    }
    return at;
  }
}
