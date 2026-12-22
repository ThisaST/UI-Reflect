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
}

export class BrowserTabs {
  private readonly tabs = new Map<string, Tab>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly openedHandlers: Array<(tab: Tab) => void> = [];
  private readonly closedHandlers: Array<(tab: Tab) => void> = [];
  private alive = true;

  private constructor(
    /** The browser-level transport. */
    readonly browser: CDPTransport,
    private readonly shut: () => Promise<void>,
    private readonly owned: boolean,
  ) {}

  static async connect(opts: TabsOptions = {}): Promise<BrowserTabs> {
    const host = opts.host ?? "localhost";
    const port = opts.port ?? 9222;
    const res = await fetch(`http://${host}:${port}/json/version`);
    const { webSocketDebuggerUrl } = (await res.json()) as { webSocketDebuggerUrl: string };
    // Chrome names itself by its own idea of the address; keep the one we reached it by.
    const target = `ws://${host}:${port}${new URL(webSocketDebuggerUrl).pathname}`;
    const conn = await connectCDP({ host, port, target });
    const self = new BrowserTabs(conn.transport, () => conn.close(), opts.owned ?? false);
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
      this.tabs.delete(targetId);
      for (const h of this.closedHandlers) h(tab);
    };
    b.on("Target.targetDestroyed", (p) => drop((p as { targetId: string }).targetId));
    b.on("Target.targetCrashed", (p) => drop((p as { targetId: string }).targetId));
    await b.send("Target.setDiscoverTargets", { discover: true });
    const first = (await this.targets()).find((t) => !t.url.startsWith("devtools://") && !t.url.startsWith("chrome-extension://"));
    if (first) await this.attach(first);
    else await this.open();
    this.ready = true;
  }
  private ready = false;

  private async targets(): Promise<TargetInfo[]> {
    const { targetInfos } = await this.browser.send<{ targetInfos: TargetInfo[] }>("Target.getTargets");
    return targetInfos.filter((t) => t.type === "page");
  }

  private attach(info: TargetInfo): Promise<void> {
    const known = this.pending.get(info.targetId);
    if (known) return known;
    if (this.tabs.has(info.targetId)) return Promise.resolve();
    const work = (async () => {
      const { sessionId } = await this.browser.send<{ sessionId: string }>("Target.attachToTarget", {
        targetId: info.targetId,
        flatten: true,
      });
      const tab: Tab = { targetId: info.targetId, openerId: info.openerId, transport: this.scoped(sessionId) };
      this.tabs.set(info.targetId, tab);
      if (this.ready) for (const h of this.openedHandlers) h(tab);
    })().finally(() => this.pending.delete(info.targetId));
    this.pending.set(info.targetId, work);
    return work;
  }

  /** The browser connection narrowed to one tab and the iframes inside it. */
  private scoped(root: string): CDPTransport {
    const family = new Set([root]);
    this.browser.on("Target.attachedToTarget", (p, parent) => {
      if (parent && family.has(parent)) family.add((p as { sessionId: string }).sessionId);
    });
    return {
      send: (method, params, sessionId) => this.browser.send(method, params, sessionId ?? root),
      on: (method, handler) =>
        this.browser.on(method, (params, sid) => {
          if (sid && family.has(sid)) handler(params, sid === root ? undefined : sid);
        }),
    };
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
    this.tabs.delete(tab.targetId);
    void this.browser.send("Target.closeTarget", { targetId: tab.targetId }).catch(() => {});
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
