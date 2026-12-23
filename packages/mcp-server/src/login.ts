/**
 * `ui-reflect-mcp login <url>`: a visible browser in which a person signs in, so
 * that no agent ever handles the password. The login is kept in UIR_PROFILE_DIR.
 */

import { setTimeout as sleep } from "node:timers/promises";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { ActionError } from "./errors.js";
import { launchBrowser } from "./launch-browser.js";
import { keepSessionCookies, sessionCookies } from "./profile.js";

export interface LoginOptions {
  profileDir: string;
  /** Resolves when the person says they are done. Closing the browser works too. */
  done: Promise<void>;
  /** Called when the browser is open. */
  onOpen?: () => void;
  /** For tests. */
  headless?: boolean;
}

export async function login(url: string, opts: LoginOptions): Promise<void> {
  let u: URL | undefined;
  try {
    u = new URL(url);
  } catch {
    // reported below
  }
  if (!u || !/^https?:$/.test(u.protocol)) throw new ActionError("login needs the http or https address of the page to sign in on");
  const { profileDir } = opts;
  const browser = await launchBrowser({ profileDir, headless: opts.headless ?? false, url: u.href });
  let last: Awaited<ReturnType<typeof sessionCookies>> = [];
  let kept = false;
  try {
    const { transport, onClose } = await connectCDP({ host: "127.0.0.1", port: browser.port, target: browser.target });
    let open = true;
    onClose(() => (open = false));
    opts.onOpen?.();
    let done = false;
    void opts.done.then(() => (done = true));
    while (open && !done) {
      await Promise.race([opts.done, sleep(500)]);
      last = (await answer(sessionCookies(transport))) ?? last;
      // On a Mac, Chrome keeps running after its last window is closed.
      const all = await answer(transport.send<{ targetInfos: { type: string }[] }>("Target.getTargets"));
      if (all && !all.targetInfos.some((t) => t.type === "page")) break;
    }
    if (open) {
      kept = (await answer(keepSessionCookies(transport).then(() => true))) ?? false;
      await answer(transport.send("Browser.close"));
    }
  } finally {
    await browser.close();
  }
  if (kept || !last.length) return;
  // The browser was closed first, and Chrome dropped the session cookies with it.
  const again = await launchBrowser({ profileDir, headless: true });
  try {
    const { transport } = await connectCDP({ host: "127.0.0.1", port: again.port, target: again.target });
    await answer(keepSessionCookies(transport, last));
    await answer(transport.send("Browser.close"));
  } finally {
    await again.close();
  }
}

/** Undefined when it fails or takes too long: a browser that is closing may never answer. */
function answer<T>(work: Promise<T>): Promise<T | undefined> {
  return Promise.race([work.catch(() => undefined), sleep(2000).then(() => undefined)]);
}
