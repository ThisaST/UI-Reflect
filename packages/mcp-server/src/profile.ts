/**
 * A browser profile that is kept, so that logins survive a restart.
 *
 * Off unless a folder is given. The folder holds live logins, so it is private
 * to the user, never shared with a second browser, and never one we did not make.
 */

import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { CDPTransport } from "@ui-reflect/reflect-web";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { ActionError } from "./errors.js";

const MARKER = "ui-reflect-profile.txt";
const LOCK = "ui-reflect.lock";
const PORT_FILE = "DevToolsActivePort";
const BEAT_MS = 5_000;
/** A lock not renewed for this long is dead, even if its pid lives on as something else. */
const STALE_MS = 30_000;
const DAY_S = 24 * 60 * 60;
/** How long a login lasts, after it was last used, that a site meant to end with the browser. */
const KEEP_SESSION_DAYS = 30;
/**
 * The end dates we set have this many microseconds, so that we know them again
 * and renew them, but never stretch one that a site has set.
 */
const OURS_US = 515_151;

/** Another browser or server has the profile open. */
export class ProfileInUseError extends ActionError {
  constructor() {
    super("the saved logins are in use by another ui-reflect server or browser");
    this.name = "ProfileInUseError";
  }
}

/** `~/x` as a shell would read it: MCP clients pass settings on as they are. */
export function expandHome(path: string): string {
  return /^~(?=$|[/\\])/.test(path) ? join(homedir(), path.slice(1)) : resolve(path);
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"; // someone else's, but running
  }
}

export interface Profile {
  dir: string;
  release(): void;
}

const held = new Map<string, () => void>();
process.on("exit", () => {
  for (const release of held.values()) release();
});

/** Prepare the folder and take it for this process. */
export async function openProfile(path: string): Promise<Profile> {
  const dir = expandHome(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const inside = readdirSync(dir).filter((f) => f !== ".DS_Store");
  if (inside.length && !inside.includes(MARKER)) {
    throw new ActionError("UIR_PROFILE_DIR is a folder with other files in it. Give it a new or empty folder; an everyday Chrome profile cannot be used");
  }
  chmodSync(dir, 0o700);
  if (!inside.length) {
    writeFileSync(join(dir, MARKER), "Browser profile of ui-reflect. It holds saved logins: do not share or commit it. Delete the folder to sign out everywhere.\n");
    writeFileSync(join(dir, ".gitignore"), "*\n");
  }
  const release = await lock(join(dir, LOCK));
  try {
    await closeOrphan(dir);
    rmSync(join(dir, PORT_FILE), { force: true });
  } catch (e) {
    release();
    throw e;
  }
  return { dir, release };
}

async function lock(file: string): Promise<() => void> {
  const token = `${process.pid} ${randomUUID()}`;
  const read = () => {
    try {
      return readFileSync(file, "utf8");
    } catch {
      return "";
    }
  };
  for (let tries = 0; ; tries++) {
    try {
      writeFileSync(file, token, { flag: "wx", mode: 0o600 });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      let age = Infinity;
      try {
        age = Date.now() - statSync(file).mtimeMs;
      } catch {
        // released just now
      }
      const pid = Number(read().split(" ")[0]);
      // An empty one is being written at this moment.
      // One with our own pid that we do not hold is from before a container restarted.
      const live = pid === process.pid ? held.has(file) : !pid || alive(pid);
      if (tries > 3 || (age < STALE_MS && live)) throw new ProfileInUseError();
      rmSync(file, { force: true });
    }
  }
  // Two servers may have cleared the same dead lock; the last one to write has it.
  await sleep(50);
  if (read() !== token) throw new ProfileInUseError();
  const beat = setInterval(() => {
    if (read() !== token) return clearInterval(beat);
    const now = new Date();
    try {
      utimesSync(file, now, now);
    } catch {
      // the folder was deleted
    }
  }, BEAT_MS);
  beat.unref();
  const release = () => {
    clearInterval(beat);
    held.delete(file);
    if (read() === token) rmSync(file, { force: true });
  };
  held.set(file, release);
  return release;
}

/** Where the browser of this profile listens, from the file Chrome writes. */
export function devToolsAddress(dir: string): { port: number; target: string } | undefined {
  try {
    const [port, path] = readFileSync(join(dir, PORT_FILE), "utf8").split("\n");
    if (!(Number(port) > 0) || !path) return undefined;
    return { port: Number(port), target: `ws://127.0.0.1:${Number(port)}${path.trim()}` };
  } catch {
    return undefined;
  }
}

/** A server that was killed leaves its browser running, and that keeps the profile. */
async function closeOrphan(dir: string): Promise<void> {
  const at = devToolsAddress(dir);
  if (!at) return;
  // The address has the browser's own random id in it, so nothing else answers.
  const conn = await Promise.race([connectCDP({ host: "127.0.0.1", ...at }).catch(() => undefined), sleep(2000).then(() => undefined)]);
  if (!conn) return;
  const t = conn.transport;
  const inTime = <T>(work: Promise<T>, ms: number) => Promise.race([work.catch(() => undefined), sleep(ms).then(() => undefined)]);
  const info = await inTime(t.send<{ processInfo: { type: string; id: number }[] }>("SystemInfo.getProcessInfo"), 1000);
  const pid = info?.processInfo.find((p) => p.type === "browser")?.id;
  await inTime(keepSessionCookies(t), 1000);
  await inTime(t.send("Browser.close"), 1000);
  await conn.close().catch(() => {});
  if (!pid) throw new ProfileInUseError();
  // The connection ends at once, the process perhaps not: a running download keeps it.
  for (let i = 0; alive(pid) && i < 100; i++) {
    if (i === 40) process.kill(pid, "SIGKILL");
    await sleep(50);
  }
  if (alive(pid)) throw new ProfileInUseError();
}

interface Cookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite?: string;
  session: boolean;
  expires: number;
  priority?: string;
  sourceScheme?: string;
  sourcePort?: number;
  partitionKey?: unknown;
}

/** Cookies that end with the browser, and those that we made last and are due again. */
export async function sessionCookies(browser: CDPTransport): Promise<Cookie[]> {
  const { cookies } = await browser.send<{ cookies: Cookie[] }>("Storage.getCookies");
  const old = Date.now() / 1000 + (KEEP_SESSION_DAYS - 1) * DAY_S;
  return cookies.filter((c) => c.session || (Math.round((c.expires % 1) * 1e6) === OURS_US && c.expires < old));
}

/**
 * Chrome forgets cookies without an end date when it closes, and many logins are
 * just that. Give them one, so Chrome keeps them itself, encrypted where it does so.
 */
export async function keepSessionCookies(browser: CDPTransport, cookies?: Cookie[]): Promise<void> {
  const expires = Math.floor(Date.now() / 1000) + KEEP_SESSION_DAYS * DAY_S + OURS_US / 1e6;
  await Promise.all(
    (cookies ?? (await sessionCookies(browser))).map((c) => {
      const { name, value, path, secure, httpOnly, sameSite, priority, sourceScheme, sourcePort, partitionKey } = c;
      // With a domain it would be sent to subdomains too, which a host-only cookie is not.
      const host = c.domain.startsWith(".") ? { domain: c.domain } : {};
      const url = `http${secure ? "s" : ""}://${c.domain.replace(/^\./, "")}/`;
      // One at a time: a cookie Chrome does not take must not cost the others.
      return browser
        .send("Storage.setCookies", { cookies: [{ name, value, url, ...host, path, secure, httpOnly, sameSite, priority, sourceScheme, sourcePort, partitionKey, expires }] })
        .catch(() => {});
    }),
  );
}
