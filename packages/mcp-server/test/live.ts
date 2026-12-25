import { launchBrowser } from "../src/launch-browser.js";
import { ManagedBrowser } from "../src/managed-browser.js";
import { ReflectSession, type SessionOptions } from "../src/session.js";
import { refFor } from "./fake-transport.js";
import { startFixtureServer, type FixtureServer } from "./fixtures/interaction-server.js";

export { refFor, launchBrowser };

export interface Live {
  site: FixtureServer;
  browser: ManagedBrowser;
  session: ReflectSession;
  /** Open a page of the given HTML. Answers its text. */
  open(body: string): Promise<string>;
  /** Have the page change by itself now: runs its `change()`. No timer to race on a busy machine. */
  change(): Promise<void>;
  /** What the page opened last recorded with `rec(...)`, oldest first. */
  records(): string[];
  stop(): Promise<void>;
}

/** A real browser with a small web site next to it. */
export async function live(opts: SessionOptions = {}, pages: Record<string, string> = {}): Promise<Live> {
  let n = 0;
  const site = await startFixtureServer(pages);
  const browser = new ManagedBrowser();
  const session = new ReflectSession(browser, opts);
  return {
    site,
    browser,
    session,
    async open(body) {
      const path = `/p${++n}`;
      pages[path] = body;
      return (await session.snapshot({ url: site.origin + path })).ir;
    },
    async change() {
      const page = (await browser.acquire()).list()[0]!.transport;
      const r = await page.send<{ exceptionDetails?: { text: string } }>("Runtime.evaluate", { expression: "change()" });
      if (r.exceptionDetails) throw new Error(`the page could not change: ${r.exceptionDetails.text}`);
    },
    records: () => site.records(`/p${n}`),
    async stop() {
      await browser.stop();
      await site.close();
    },
  };
}
