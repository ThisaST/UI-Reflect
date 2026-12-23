import { BrowserTabs } from "@ui-reflect/reflect-web/node";
import { ActionError } from "./errors.js";
import { Downloads } from "./downloads.js";
import { launchBrowser, type LaunchedBrowser } from "./launch-browser.js";
import { keepSessionCookies, ProfileInUseError } from "./profile.js";
import type { BrowserSource } from "./session.js";

export interface ManagedOptions {
  /** Keep logins in this folder. Default: a throwaway profile. */
  profileDir?: string;
  /** Keep downloads in this folder. Default: a temporary one, removed on `stop`. */
  downloadDir?: string;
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
  private keeps = false;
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
    this.note = undefined;
    this.keeps = false;
    if (!this.opts.profileDir) return launchBrowser();
    try {
      const b = await launchBrowser({ profileDir: this.opts.profileDir });
      this.keeps = true;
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
        await this.downloads!.watch(this.tabs.browser);
        stopping();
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

  async stop(): Promise<void> {
    this.stopped = true;
    await this.starting?.catch(() => {});
    if (this.browser && this.tabs?.connected) {
      const { browser } = this.tabs;
      if (this.keeps) await Promise.race([keepSessionCookies(browser).catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
      // Ask the browser to close itself: clean, and the only way that works
      // on Windows, where the process we started is a stub.
      await Promise.race([browser.send("Browser.close").catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
    } else {
      await this.tabs?.disconnect().catch(() => {});
    }
    await this.browser?.close();
    this.downloads?.dispose();
  }
}
