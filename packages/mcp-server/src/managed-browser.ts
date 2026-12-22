import { BrowserTabs } from "@ui-reflect/reflect-web/node";
import { ActionError } from "./errors.js";
import { launchBrowser, type LaunchedBrowser } from "./launch-browser.js";
import type { BrowserSource } from "./session.js";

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

  constructor(private readonly attach?: { host: string; port: number }, private readonly timeoutMs?: number) {}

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
        this.browser = await launchBrowser();
        // The server was told to stop while Chrome was still starting.
        const stopping = () => {
          if (this.stopped) throw new Error("the server is shutting down");
        };
        stopping();
        this.tabs = await BrowserTabs.connect({ host: "127.0.0.1", port: this.browser.port, owned: true, timeoutMs: this.timeoutMs });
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
      // Ask the browser to close itself: clean, and the only way that works
      // on Windows, where the process we started is a stub.
      await Promise.race([this.tabs.browser.send("Browser.close").catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
    } else {
      await this.tabs?.disconnect().catch(() => {});
    }
    await this.browser?.close();
  }
}
