/**
 * `ui-reflect-mcp login <url>`: a visible browser in which a person signs in, so
 * that no agent ever handles the password. The login is kept in UIR_PROFILE_DIR.
 */

import { setTimeout as sleep } from "node:timers/promises";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { ActionError } from "./errors.js";
import { launchBrowser } from "./launch-browser.js";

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
  const browser = await launchBrowser({ profileDir: opts.profileDir, headless: opts.headless ?? false });
  const profile = browser.profile!;
  try {
    const { transport: t, onClose } = await connectCDP({ host: "127.0.0.1", port: browser.port, target: browser.target });
    let open = true;
    onClose(() => (open = false));
    const pages = async () => (await answer(t.send<{ targetInfos: { type: string; targetId: string }[] }>("Target.getTargets")))?.targetInfos.filter((x) => x.type === "page");
    // Only now, with the logins of last time in place.
    const blank = await pages();
    await t.send("Target.createTarget", { url: u.href });
    for (const p of blank ?? []) await answer(t.send("Target.closeTarget", { targetId: p.targetId }));
    opts.onOpen?.();
    let done = false;
    void opts.done.then(() => (done = true));
    // Again and again: if they close the browser, it is too late to ask.
    while (open && !done) {
      await Promise.race([opts.done, sleep(500)]);
      await answer(profile.save(t));
      // On a Mac, Chrome keeps running after its last window is closed.
      if ((await pages())?.length === 0) break;
    }
    if (open) await answer(t.send("Browser.close"));
  } finally {
    await browser.close();
  }
}

/** Undefined when it fails or takes too long: a browser that is closing may never answer. */
function answer<T>(work: Promise<T>): Promise<T | undefined> {
  return Promise.race([work.catch(() => undefined), sleep(2000).then(() => undefined)]);
}
