import { BrowserTabs } from "@ui-reflect/reflect-web/node";
import { ActionError } from "./errors.js";
import { Downloads } from "./downloads.js";
import { launchBrowser, type LaunchedBrowser } from "./launch-browser.js";
import { ProfileInUseError, type Profile } from "./profile.js";
import type { BrowserSource } from "./session.js";

export interface ManagedOptions {
  /** Keep logins in this folder. Default: a throwaway profile. */
  profileDir?: string;
  /** Keep downloads in this folder. Default: a temporary one, removed on `stop`. */
  downloadDir?: string;
  /** How often new logins are noted down. Default 2 s. */
  keepEveryMs?: number;
}

/**
 * The browser behind the CLI: started on first need, started again if it dies.
 *
 * With `attach`, drives a browser that is already running instead, and never
 * starts or closes it.
 */
export class ManagedBrowser implements BrowserSource {
  private tabs: BrowserTabs | undefined;
  private browser: LaunchedBrowser | undefined;
  private starting: Promise<BrowserTabs> | undefined;
  private stopped = false;
  /** The profile in use, if logins are kept in one. */
  private kept: Profile | undefined;
  private keeper: NodeJS.Timeout | undefined;
  /** Something to tell the agent about the browser just started. */
  note: string | undefined;
  /** Undefined when attached: a person's downloads are theirs. */
  readonly downloads: Downloads | undefined;

  constructor(
    private readonly attach?: { host: string; port: number },
    private readonly timeoutMs?: number,
    private readonly opts: ManagedOptions = {},
  ) {
    if (!attach) this.downloads = new Downloads(opts.downloadDir);
  }

  /** Our own browser; signed out if another server has the logins open. */
  private async launch(): Promise<LaunchedBrowser> {
    const again = !!this.kept;
    this.note = undefined;
    this.kept = undefined;
    if (!this.opts.profileDir) return launchBrowser();
    try {
      const b = await launchBrowser({ profileDir: this.opts.profileDir });
      this.kept = b.profile;
      if (again) this.note = "the saved logins should still be there, except perhaps one made in the last half minute";
      return b;
    } catch (e) {
      if (!(e instanceof ProfileInUseError)) throw e;
      this.note = `${e.message}, so this browser is signed out and will not keep new logins. Close the other one and restart this server to use them`;
      return launchBrowser();
    }
  }

  /** Process id of the browser this started, if it runs. */
  get pid(): number | undefined {
    return this.browser?.pid;
  }

  acquire(): Promise<BrowserTabs> {
    // A call still running at shutdown must not bring the browser back.
    if (this.stopped) return Promise.reject(new ActionError("the server is shutting down"));
    if (this.tabs?.connected) return Promise.resolve(this.tabs);
    return (this.starting ??= this.start().finally(() => (this.starting = undefined)));
  }

  private async start(): Promise<BrowserTabs> {
    try {
      await this.browser?.close();
      this.browser = undefined;
      if (this.attach) {
        this.tabs = await BrowserTabs.connect({ ...this.attach, owned: false, timeoutMs: this.timeoutMs });
      } else {
        this.browser = await this.launch();
        // The server was told to stop while Chrome was still starting.
        const stopping = () => {
          if (this.stopped) throw new Error("the server is shutting down");
        };
        stopping();
        this.tabs = await BrowserTabs.connect({ host: "127.0.0.1", port: this.browser.port, owned: true, timeoutMs: this.timeoutMs });
        const { tabs } = this;
        await this.downloads!.watch(tabs.browser, () => tabs.connected);
        stopping();
        if (this.kept) this.keepLogins(tabs, this.kept);
      }
      return this.tabs;
    } catch (e) {
      await this.browser?.close();
      this.browser = undefined;
      const why = e instanceof Error ? e.message : String(e);
      throw new ActionError(
        this.attach
          ? `no browser answers at ${this.attach.host}:${this.attach.port} (UIR_CHROME_PORT). Start it with --remote-debugging-port=${this.attach.port}, or unset UIR_CHROME_PORT to use a managed one`
          : `could not start a browser: ${why}`,
      );
    }
  }

  /** Not only on `stop`: Chrome may crash, or be ended before us when the computer shuts down. */
  private keepLogins(tabs: BrowserTabs, profile: Profile): void {
    let busy = false;
    const timer = setInterval(() => this.sawPage(), this.opts.keepEveryMs ?? 2000);
    timer.unref();
    this.keeper = timer;
    this.sawPage = () => {
      if (!tabs.connected) return clearInterval(timer);
      if (busy) return;
      busy = true;
      void profile
        .save(tabs.browser)
        .catch(() => {})
        .finally(() => (busy = false));
    };
  }

  sawPage = (): void => {};

  async stop(): Promise<void> {
    this.stopped = true;
    await this.starting?.catch(() => {});
    clearInterval(this.keeper);
    let frozen = false;
    if (this.browser && this.tabs?.connected) {
      const { browser } = this.tabs;
      const inTime = (work: Promise<unknown>, ms: number) => Promise.race([work.then(() => true, () => true), new Promise<false>((r) => setTimeout(() => r(false), ms))]);
      // All of this has to fit in the 5 s the CLI gives it.
      frozen = !(await inTime(Promise.all([this.downloads!.cancelAll(), this.kept?.save(browser)]), 1000));
      // Ask the browser to close itself: clean, and the only way that works
      // on Windows, where the process we started is a stub.
      if (!frozen) await inTime(browser.send("Browser.close"), 1500);
    } else {
      await this.tabs?.disconnect().catch(() => {});
    }
    await this.browser?.close(frozen);
    this.downloads?.dispose();
  }
}
