/**
 * All the tabs of one browser over one connection.
 *
 * Each tab gets a transport of its own that looks exactly like a connection to
 * that tab alone (its events carry no session id, its iframes' events do), so
 * everything written against a single page works per tab unchanged.
 */

import type { CDPTransport } from "../transport.js";
import { connectCDP } from "./cdp-transport.js";

export interface Tab {
  targetId: string;
  /** The tab that opened this one, if any. */
  openerId?: string;
  transport: CDPTransport;
  /** Opened by us or by our actions; false for a tab a person already had. */
  ours: boolean;
}

/** The browser itself, not just a page, has stopped answering. */
export class BrowserTimeoutError extends Error {
  constructor(ms: number) {
    super(`the browser has not answered for ${ms / 1000} s`);
    this.name = "BrowserTimeoutError";
  }
}

export interface TabInfo {
  targetId: string;
  url: string;
  title: string;
}

interface TargetInfo {
  targetId: string;
  type: string;
  url: string;
  title: string;
  openerId?: string;
}

export interface TabsOptions {
  host?: string;
  port?: number;
  /**
   * Treat every page in the browser as ours. Right for a browser we launched;
   * wrong for a person's own browser, where only tabs opened from the one we
   * drive belong to us.
   */
  owned?: boolean;
  /** Give up on a browser that does not answer. Default 20 s. */
  timeoutMs?: number;
}

function within<T>(work: Promise<T>, ms: number, late?: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      late?.();
      reject(new BrowserTimeoutError(ms));
    }, ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export class BrowserTabs {
  private readonly tabs = new Map<string, Tab>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly openedHandlers: Array<(tab: Tab) => void> = [];
  private readonly closedHandlers: Array<(tab: Tab) => void> = [];
  private alive = true;

  /** For commands to the browser as a whole. One that goes unanswered ends the connection. */
  readonly browser: CDPTransport;
  /** Undo for every listener a tab has added. */
  private readonly cleanup = new Map<string, Array<() => void>>();

  private constructor(
    private readonly raw: CDPTransport,
    timeoutMs: number,
    private readonly shut: () => Promise<void>,
    private readonly owned: boolean,
  ) {
    this.browser = {
      on: (m, h) => raw.on(m, h),
      send: (m, p, sid) => within(raw.send(m, p, sid), timeoutMs, () => (this.alive = false)),
    };
  }

  static async connect(opts: TabsOptions = {}): Promise<BrowserTabs> {
    const host = opts.host ?? "localhost";
    const port = opts.port ?? 9222;
    const timeoutMs = opts.timeoutMs ?? 20_000;
    const res = await fetch(`http://${host}:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
    const { webSocketDebuggerUrl } = (await res.json()) as { webSocketDebuggerUrl: string };
    // Chrome names itself by its own idea of the address; keep the one we reached it by.
    const target = `ws://${host}:${port}${new URL(webSocketDebuggerUrl).pathname}`;
    const conn = await within(connectCDP({ host, port, target }), timeoutMs);
    const self = new BrowserTabs(conn.transport, timeoutMs, () => conn.close(), opts.owned ?? false);
    conn.onClose(() => (self.alive = false));
    await self.start();
    return self;
  }

  private async start(): Promise<void> {
    const b = this.browser;
    b.on("Target.targetCreated", (p) => {
      const info = (p as { targetInfo: TargetInfo }).targetInfo;
      if (info.type !== "page" || !this.ready) return;
      if (this.owned || (info.openerId && this.tabs.has(info.openerId))) void this.attach(info).catch(() => {});
    });
    const drop = (targetId: string) => {
      const tab = this.tabs.get(targetId);
      if (!tab) return;
      this.forget(tab);
      for (const h of this.closedHandlers) h(tab);
    };
    b.on("Target.targetDestroyed", (p) => drop((p as { targetId: string }).targetId));
    b.on("Target.targetCrashed", (p) => drop((p as { targetId: string }).targetId));
    await b.send("Target.setDiscoverTargets", { discover: true });
    const first = (await this.targets()).find((t) => !t.url.startsWith("devtools://") && !t.url.startsWith("chrome-extension://"));
    if (first) await this.attach(first, this.owned || first.url === "about:blank");
    else await this.open();
    this.ready = true;
  }
  private ready = false;

  private async targets(): Promise<TargetInfo[]> {
    const { targetInfos } = await this.browser.send<{ targetInfos: TargetInfo[] }>("Target.getTargets");
    return targetInfos.filter((t) => t.type === "page");
  }

  private attach(info: TargetInfo, ours = true): Promise<void> {
    const known = this.pending.get(info.targetId);
    if (known) return known;
    if (this.tabs.has(info.targetId)) return Promise.resolve();
    const work = (async () => {
      const { sessionId } = await this.browser.send<{ sessionId: string }>("Target.attachToTarget", {
        targetId: info.targetId,
        flatten: true,
      });
      const tab: Tab = { targetId: info.targetId, openerId: info.openerId, transport: this.scoped(sessionId, info.targetId), ours };
      this.tabs.set(info.targetId, tab);
      if (this.ready) for (const h of this.openedHandlers) h(tab);
    })().finally(() => this.pending.delete(info.targetId));
    this.pending.set(info.targetId, work);
    return work;
  }

  /** The browser connection narrowed to one tab and the iframes inside it. */
  private scoped(root: string, targetId: string): CDPTransport {
    const family = new Map<string, string | undefined>([[root, undefined]]);
    const offs: Array<() => void> = [];
    this.cleanup.set(targetId, offs);
    // Chrome does not answer what a tab was asked just before it closed.
    const closed = new Promise<never>((_, reject) => offs.push(() => reject(new Error("the tab closed"))));
    closed.catch(() => {});
    offs.push(
      this.raw.on("Target.attachedToTarget", (p, parent) => {
        if (parent && family.has(parent)) family.set((p as { sessionId: string }).sessionId, parent);
      }),
    );
    const inside = (id: string): string[] => [...family].filter(([, parent]) => parent === id).flatMap(([child]) => [...inside(child), child]);
    return {
      // Not through `browser`: a page that hangs is no reason to give up on the rest.
      send: <T>(method: string, params?: Record<string, unknown>, sessionId?: string) => Promise.race([this.raw.send<T>(method, params, sessionId ?? root), closed]),
      on: (method, handler) => {
        const off = this.raw.on(method, (params, sid) => {
          if (!sid || !family.has(sid)) return;
          // When a page is left, Chrome says that its frames are gone but not
          // the frames inside those, and never answers what they were asked.
          if (method === "Target.detachedFromTarget")
            for (const id of inside((params as { sessionId: string }).sessionId)) handler({ sessionId: id }, family.get(id));
          handler(params, sid === root ? undefined : sid);
        });
        offs.push(off);
        return off;
      },
    };
  }

  private forget(tab: Tab): void {
    this.tabs.delete(tab.targetId);
    for (const off of this.cleanup.get(tab.targetId) ?? []) off();
    this.cleanup.delete(tab.targetId);
  }

  /** False once the browser has gone away. */
  get connected(): boolean {
    return this.alive;
  }

  list(): Tab[] {
    return [...this.tabs.values()];
  }

  has(tab: Tab): boolean {
    return this.tabs.has(tab.targetId);
  }

  async describe(): Promise<TabInfo[]> {
    const infos = new Map((await this.targets()).map((t) => [t.targetId, t]));
    return this.list().map((t) => ({
      targetId: t.targetId,
      url: infos.get(t.targetId)?.url ?? "",
      title: infos.get(t.targetId)?.title ?? "",
    }));
  }

  /** Resolves when every tab that has appeared so far is ready to use. */
  async settled(): Promise<void> {
    await Promise.allSettled(this.pending.values());
  }

  async open(): Promise<Tab> {
    const { targetId } = await this.browser.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
    await this.attach({ targetId, type: "page", url: "about:blank", title: "" });
    return this.tabs.get(targetId)!;
  }

  async close(tab: Tab): Promise<void> {
    await this.browser.send("Target.closeTarget", { targetId: tab.targetId });
    for (let i = 0; i < 40 && this.has(tab); i++) await new Promise((r) => setTimeout(r, 25));
  }

  /** Stop counting a tab that no longer answers, and have Chrome get rid of it. */
  abandon(tab: Tab): void {
    this.forget(tab);
    // A person's own tab may only be slow, and is not ours to close.
    if (tab.ours) void this.browser.send("Target.closeTarget", { targetId: tab.targetId }).catch(() => {});
  }

  onOpened(fn: (tab: Tab) => void): void {
    this.openedHandlers.push(fn);
  }
  onClosed(fn: (tab: Tab) => void): void {
    this.closedHandlers.push(fn);
  }

  /** Drop the connection; the browser itself keeps running. */
  async disconnect(): Promise<void> {
    this.alive = false;
    await this.shut();
  }
}
