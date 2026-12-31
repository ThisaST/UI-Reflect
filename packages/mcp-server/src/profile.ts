/**
 * A browser profile that is kept, so that logins survive a restart.
 *
 * Off unless a folder is given. The folder holds live logins, so it is private
 * to the user, never shared with a second browser, and never one we did not make.
 */

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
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
/** How long a login lasts, after the profile was last used, that a site meant to end with the browser. */
const KEEP_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_FILE = "ui-reflect-session.json";
/** Holds the address of the browser that has been given its logins back. */
const RESTORED_FILE = "ui-reflect-restored.txt";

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
  /** Note down the logins that Chrome will forget. */
  save(browser: CDPTransport): Promise<void>;
  /** Give them back to a browser that has just started. */
  restore(browser: CDPTransport, target: string): Promise<void>;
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
  const { release, mine } = await lock(join(dir, LOCK));
  try {
    await closeOrphan(dir, mine);
    rmSync(join(dir, PORT_FILE), { force: true });
  } catch (e) {
    release();
    throw e;
  }
  return { dir, release, save: (b) => saveSession(dir, b, mine), restore: (b, target) => restoreSession(dir, b, target) };
}

/** What belongs to one running browser, and what is only there to save time. */
const NOT_COPIED = /^(Singleton.*|.*\.lock|lockfile|DevToolsActivePort|ui-reflect-restored\.txt|.*Cache|.*CacheStorage|component_crx_cache|Crashpad)$/;

/**
 * Copy saved logins to a new folder, for a browser that must not change them.
 * Refuses while a browser or server has them open: half-written files are no login.
 */
export async function copyProfile(from: string, to: string): Promise<void> {
  const dir = expandHome(from);
  if (!existsSync(join(dir, MARKER))) throw new ActionError("there are no saved logins in that folder; make them with: ui-reflect-mcp login <url>, with UIR_PROFILE_DIR set to it");
  // Another run may be copying it at this moment.
  let profile: Profile | undefined;
  for (let tries = 0; !profile; tries++) {
    try {
      profile = await openProfile(dir);
    } catch (e) {
      if (!(e instanceof ProfileInUseError) || tries >= 20) throw e;
      await sleep(250);
    }
  }
  try {
    cpSync(dir, to, { recursive: true, filter: (f) => f === dir || !NOT_COPIED.test(basename(f)) });
    chmodSync(to, 0o700);
  } finally {
    profile.release();
  }
}

function readText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

async function lock(file: string): Promise<{ release: () => void; mine: () => boolean }> {
  const token = `${process.pid} ${randomUUID()}`;
  const read = () => readText(file);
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
  return { release, mine: () => read() === token };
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

/**
 * The browser process that uses this profile folder, from the lock Chrome keeps in
 * it. The lock can be left over and its number long given to another program, so
 * the process must also have been started with this folder. Not known on Windows.
 */
export function browserOf(dir: string): number | undefined {
  if (process.platform === "win32") return undefined;
  try {
    const pid = Number(/-(\d+)$/.exec(readlinkSync(join(dir, "SingletonLock")))?.[1]);
    if (!pid || !alive(pid)) return undefined;
    const command =
      process.platform === "linux"
        ? readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ")
        : execFileSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" });
    return `${command.trim()} `.includes(`--user-data-dir=${dir} `) ? pid : undefined;
  } catch {
    return undefined; // no lock, or ended just now
  }
}

/**
 * Every browser process started with this profile folder. One that is only just
 * starting has no lock yet; missed, it would write its own address into the folder
 * and quit, and the next server would connect to it. Not known on Windows.
 */
export function browsersOn(dir: string): number[] {
  if (process.platform === "win32") return [];
  const found: number[] = [];
  const look = (pid: number, command: string) => {
    if (pid !== process.pid && `${command.trim()} `.includes(` --user-data-dir=${dir} `) && !command.includes(" --type=")) found.push(pid);
  };
  try {
    if (process.platform === "linux") {
      for (const pid of readdirSync("/proc").filter((f) => /^\d+$/.test(f))) look(Number(pid), readText(`/proc/${pid}/cmdline`).replaceAll("\0", " "));
    } else {
      const all = execFileSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 });
      for (const line of all.split("\n")) {
        const m = /^\s*(\d+) (.*)$/.exec(line);
        if (m) look(Number(m[1]), m[2]!);
      }
    }
  } catch {
    // no process list here: the lock has to do
  }
  const holder = browserOf(dir);
  return holder && !found.includes(holder) ? [...found, holder] : found;
}

/**
 * The browser of a server that was killed closes by itself, but it may still be at
 * it, or still starting, and a running download keeps it. It holds the profile
 * until it has gone.
 */
async function closeOrphan(dir: string, mine: () => boolean): Promise<void> {
  const pids = browsersOn(dir);
  const at = devToolsAddress(dir);
  // The address has the browser's own random id in it, so nothing else answers.
  const conn = at && (await Promise.race([connectCDP({ host: "127.0.0.1", ...at }).catch(() => undefined), sleep(2000).then(() => undefined)]));
  if (conn) {
    const t = conn.transport;
    const inTime = <T>(work: Promise<T>, ms: number) => Promise.race([work.catch(() => undefined), sleep(ms).then(() => undefined)]);
    const info = await inTime(t.send<{ processInfo: { type: string; id: number }[] }>("SystemInfo.getProcessInfo"), 1000);
    const pid = info?.processInfo.find((p) => p.type === "browser")?.id;
    if (pid && !pids.length) pids.push(pid);
    // Killed while it started, it never got the logins; what it has is not worth keeping.
    if (readText(join(dir, RESTORED_FILE)) === at.target) await inTime(saveSession(dir, t, mine), 1000);
    await inTime(t.send("Browser.close"), 1000);
    await conn.close().catch(() => {});
    if (!pids.length && process.platform === "win32") throw new ProfileInUseError();
  }
  const left = () => pids.filter(alive);
  // The connection ends at once, the process perhaps not.
  for (let i = 0; left().length && i < 40; i++) await sleep(50);
  for (const pid of left()) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // ended just now
    }
  }
  // It may go on looking alive until its parent takes note. If it really is,
  // Chrome refuses to start a second one, and says so.
  for (let i = 0; left().length && i < 10; i++) await sleep(50);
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
  priority?: string;
  sourceScheme?: string;
  sourcePort?: number;
  partitionKey?: unknown;
}

const cookiesOf = async (browser: CDPTransport) => (await browser.send<{ cookies: Cookie[] }>("Storage.getCookies")).cookies;
const sameCookie = (a: Cookie, b: Cookie) =>
  a.name === b.name && a.domain === b.domain && a.path === b.path && JSON.stringify(a.partitionKey) === JSON.stringify(b.partitionKey);

/**
 * Chrome forgets cookies without an end date when it closes, and many logins are
 * just that. Note them down. Only ever reads from the browser: writing to a cookie
 * in use could undo what the site did to it a moment ago, a sign-out included.
 */
async function saveSession(dir: string, browser: CDPTransport, mine: () => boolean): Promise<void> {
  const cookies = (await cookiesOf(browser)).filter((c) => c.session);
  const file = join(dir, SESSION_FILE);
  const old = readSession(file);
  if (old && Date.now() - old.savedAt < 60 * 60 * 1000 && JSON.stringify(old.cookies) === JSON.stringify(cookies)) return;
  if (!old && !cookies.length) return;
  // Another server may have taken over while this computer slept.
  if (!mine()) return;
  const next = `${file}.new`;
  rmSync(next, { force: true });
  writeFileSync(next, JSON.stringify({ savedAt: Date.now(), cookies }), { flag: "wx", mode: 0o600 });
  renameSync(next, file); // whole or not at all
}

function readSession(file: string): { savedAt: number; cookies: Cookie[] } | undefined {
  try {
    const s = JSON.parse(readText(file)) as { savedAt: number; cookies: Cookie[] };
    const age = Date.now() - s.savedAt;
    // A clock may have been put right since, but not by more than a day.
    if (!(age < KEEP_SESSION_MS && age > -24 * 60 * 60 * 1000)) return undefined;
    return { savedAt: s.savedAt, cookies: s.cookies.filter((c) => [c?.name, c?.value, c?.domain, c?.path].every((x) => typeof x === "string")) };
  } catch {
    return undefined; // none yet, or damaged
  }
}

/**
 * Put them back, before any page is open. The file decides: after a crash Chrome
 * brings back session cookies by itself, from a copy up to half a minute old, in
 * which a login may be one that was replaced or signed out since.
 */
async function restoreSession(dir: string, browser: CDPTransport, target: string): Promise<void> {
  const file = join(dir, SESSION_FILE);
  const saved = readSession(file);
  if (!saved) rmSync(file, { force: true });
  const cookies = saved?.cookies ?? [];
  const stale = (await cookiesOf(browser)).filter((c) => c.session && !cookies.some((s) => sameCookie(s, c)));
  const set = (c: Cookie, expires?: number) => {
    const { name, value, path, secure, httpOnly, sameSite, priority, sourceScheme, sourcePort, partitionKey } = c;
    // With a domain it would be sent to subdomains too, which a host-only cookie is not.
    const host = c.domain.startsWith(".") ? { domain: c.domain } : {};
    const url = `http${secure ? "s" : ""}://${c.domain.replace(/^\./, "")}/`;
    // One at a time: a cookie Chrome does not take must not cost the others.
    return browser
      .send("Storage.setCookies", { cookies: [{ name, value, url, ...host, path, secure, httpOnly, sameSite, priority, sourceScheme, sourcePort, partitionKey, expires }] })
      .catch(() => {});
  };
  await Promise.all([...stale.map((c) => set(c, 1)), ...cookies.map((c) => set(c))]);
  writeFileSync(join(dir, RESTORED_FILE), target);
}
