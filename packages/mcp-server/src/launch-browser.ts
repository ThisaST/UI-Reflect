/**
 * Managed browser launcher (Node-only).
 *
 * The MCP server manages one Chromium per process (per docs/mcp-server.md): it
 * spawns a headless Chrome/Edge with an ephemeral remote-debugging port and
 * talks raw CDP to it. This makes the server self-contained — a client can start
 * it without a browser already running.
 *
 * Override the binary with UIR_CHROME_BINARY; add flags with UIR_CHROME_ARGS; force headed with UIR_HEADLESS=0
 * (or "false"); or skip launching entirely by setting UIR_CHROME_PORT to attach
 * to an already-running browser.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { alive, browserOf, devToolsAddress, openProfile, type Profile, ProfileInUseError } from "./profile.js";

/** Prefix for the throwaway browser profile dirs we create. */
const PROFILE_PREFIX = "uir-profile-";
/** And for the folders downloads go to when none is set. */
export const DOWNLOADS_PREFIX = "uir-downloads-";

/**
 * Best-effort removal of stale managed-browser profile dirs (and of a browser that
 * still uses one) left behind by prior
 * server processes that didn't shut down cleanly (on Windows, MCP clients often
 * kill the stub without our SIGTERM handler running). A folder carries the pid of
 * the server that made it and is left alone while that process lives, however old
 * it is: outside Windows nothing stops us deleting a profile in use. Folders of
 * versions that did not write a pid get a day.
 */
export function sweepStaleProfiles(maxAgeMs = 10 * 60 * 1000): void {
  const root = tmpdir();
  let entries: string[];
  try {
    entries = readdirSync(root);
  } catch {
    return;
  }
  const now = Date.now();
  for (const name of entries) {
    const prefix = [PROFILE_PREFIX, DOWNLOADS_PREFIX].find((p) => name.startsWith(p));
    if (!prefix) continue;
    const dir = join(root, name);
    try {
      const pid = /^\d+(?=-)/.exec(name.slice(prefix.length))?.[0];
      if (pid && alive(Number(pid))) continue;
      // Its server was killed. It should have quit then, but a running download keeps it.
      const browser = pid && browserOf(dir);
      if (browser) process.kill(browser, "SIGKILL");
      if (now - statSync(dir).mtimeMs < (pid ? maxAgeMs : Math.max(maxAgeMs, 24 * 60 * 60 * 1000))) continue;
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // locked (browser alive) or already gone — leave it
    }
  }
}

/** Common Chromium/Chrome/Edge locations, checked in order. */
const CANDIDATES: string[] = [
  process.env.UIR_CHROME_BINARY ?? "",
  // Windows
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  // macOS
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  // Linux
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge",
].filter(Boolean);

function resolveBinary(): string {
  for (const c of CANDIDATES) {
    if (existsSync(c)) return c;
  }
  throw new Error(
    "No Chrome/Edge/Chromium binary found. Set UIR_CHROME_BINARY to its path, " +
      "or start a browser with --remote-debugging-port=<port> and set UIR_CHROME_PORT.",
  );
}

export interface LaunchOptions {
  /** Keep the profile, with its logins, in this folder. Default: a throwaway one. */
  profileDir?: string;
  /** Default: what UIR_HEADLESS says. */
  headless?: boolean;
}

export interface LaunchedBrowser {
  /** The chosen remote-debugging port. */
  port: number;
  /** Its DevTools address. */
  target: string;
  pid: number | undefined;
  /** The kept profile, if it has one. */
  profile?: Profile;
  /** Terminate the managed browser; `now` when it does not answer anyway. */
  close: (now?: boolean) => Promise<void>;
}

/** True unless UIR_HEADLESS is explicitly "0"/"false". */
function headless(): boolean {
  const v = process.env.UIR_HEADLESS;
  return !(v === "0" || v === "false");
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until Chrome has written the port it chose into its profile folder.
 * Letting Chrome choose means two servers starting together can never be handed
 * the same port, and so never drive each other's browser.
 */
async function devToolsPort(userDataDir: string, exited: () => number | null, kept: boolean, timeoutMs = 20000): Promise<{ port: number; target: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const at = devToolsAddress(userDataDir);
      if (at && (await fetch(`http://127.0.0.1:${at.port}/json/version`, { signal: AbortSignal.timeout(2000) })).ok) return at;
    } catch {
      // not up yet
    }
    // On Windows the started process is a stub that exits 0 at once; anything
    // else means Chrome refused to run.
    const code = exited();
    // Chrome allows one browser per profile: a second one refuses, or hands over to the first and ends.
    if (kept && (code === 21 || (code === 0 && process.platform !== "win32"))) throw new ProfileInUseError();
    if (code) {
      const root = process.getuid?.() === 0;
      throw new Error(
        `Chrome exited with code ${code} right after starting` +
          (root ? ". It refuses to run as root with its sandbox on: run as another user, or set UIR_CHROME_ARGS=--no-sandbox if this container is itself the sandbox" : ""),
      );
    }
    await sleep(50);
  }
  throw new Error(`Chrome did not open its debugging port within ${timeoutMs / 1000} s`);
}

/**
 * Remove a folder that a process may still be writing to for a moment: Chrome's
 * helper processes outlive the one we started. The retries of `rmSync` are no use
 * for that, since they do not look again for files written after its first pass.
 * Gives up quietly: the next server sweeps what is left.
 */
export async function removeFolder(dir: string, timeoutMs = 1500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // written to meanwhile, or locked
    }
    if (!existsSync(dir) || Date.now() >= deadline) return;
    await sleep(50);
  }
}

/**
 * The same while the process ends, when nothing can be awaited. There the browser
 * was killed a moment ago, and its helpers may make a folder again that is gone:
 * done only when all have stayed away for `quietMs`.
 */
export function removeFoldersNow(folders: Iterable<string>, timeoutMs = 1500, quietMs = 200): void {
  const dirs = [...folders];
  if (!dirs.length) return;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + timeoutMs;
  let seen = Date.now();
  while (Date.now() < deadline && Date.now() - seen < quietMs) {
    for (const dir of dirs) {
      if (!existsSync(dir)) continue;
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // written to meanwhile, or locked
      }
      seen = Date.now();
    }
    Atomics.wait(wait, 0, 0, 20);
  }
}

/** Browsers to take down with us if the process ends in any other way than `close`. */
const running = new Set<ChildProcess>();
/** Temporary folders, of these browsers and for downloads, that must not outlive us. */
export const throwaway = new Set<string>();
process.on("exit", () => {
  for (const child of running) child.kill("SIGKILL");
  removeFoldersNow(throwaway);
});

/** Launch a managed browser and resolve once its DevTools endpoint answers. */
export async function launchBrowser(opts: LaunchOptions = {}): Promise<LaunchedBrowser> {
  const bin = resolveBinary();
  const kept = opts.profileDir ? await openProfile(opts.profileDir) : undefined;
  const userDataDir = kept?.dir ?? mkdtempSync(join(tmpdir(), `${PROFILE_PREFIX}${process.pid}-`));
  if (!kept) throwaway.add(userDataDir);

  const args = [
    (opts.headless ?? headless()) ? "--headless=new" : "",
    "--disable-gpu",
    // Headless Chrome's own default is under 800 px wide, where many sites
    // switch to their tablet layout and hide the navigation.
    "--window-size=1280,900",
    "--no-first-run",
    "--no-default-browser-check",
    // A tab behind another one must keep working at full speed.
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    // Containers often have a tiny /dev/shm, which crashes tabs.
    process.platform === "linux" ? "--disable-dev-shm-usage" : "",
    "--remote-debugging-port=0",
    // Never written to: Chrome quits when its other end closes, which happens
    // however we end, also when we are killed and can run no code.
    "--remote-debugging-pipe",
    "--hide-crash-restore-bubble",
    `--user-data-dir=${userDataDir}`,
    ...(process.env.UIR_CHROME_ARGS?.split(/\s+/) ?? []),
    "about:blank",
  ].filter(Boolean);

  // On Windows the launched process is a stub that exits while the real browser
  // keeps running, so `child.kill()` is unreliable — the PRIMARY shutdown path
  // is CDP `Browser.close` (see managed-browser.ts). `child.kill()` here is only
  // a best-effort backstop for the non-CDP error paths.
  // Chrome expects the debugging pipe on descriptors 3 (it reads) and 4 (it writes).
  const child: ChildProcess = spawn(bin, args, {
    stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
    // Ctrl+C in a terminal goes to the whole group. Chrome would end at once,
    // before the logins are saved.
    detached: !!kept && process.platform !== "win32",
  });
  running.add(child);
  let code: number | null = null;
  const gone = new Promise<void>((r) => {
    child.once("exit", (c, signal) => {
      running.delete(child);
      code = c ?? (signal ? 1 : 0);
      r();
    });
    child.once("error", () => {
      running.delete(child);
      code = 1;
      r();
    });
  });
  child.unref?.();
  for (const end of child.stdio.slice(3) as (Socket | null)[]) end?.on("error", () => {}).unref();

  const close = async (now = false): Promise<void> => {
    // It was asked to close: let it finish writing the logins.
    if (kept && !now) await Promise.race([gone, sleep(1000)]);
    if (code === null) {
      child.kill(now ? "SIGKILL" : undefined);
      // It writes to its profile until it is gone, so the folder cannot be
      // removed before that.
      await Promise.race([gone, sleep(1000)]);
      if (code === null) {
        child.kill("SIGKILL");
        await Promise.race([gone, sleep(1000)]);
      }
    }
    if (kept) return kept.release();
    // Always remove the throwaway profile dir so it can't accumulate in tmp.
    // It stays in `throwaway`: a helper may make it again, so we look once more as we end.
    await removeFolder(userDataDir);
  };

  try {
    const at = await devToolsPort(userDataDir, () => code, !!kept);
    if (kept) {
      const back = async () => {
        const conn = await connectCDP({ host: "127.0.0.1", ...at });
        await kept.restore(conn.transport, at.target);
        await conn.close();
      };
      const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Chrome started but does not answer")), 10_000).unref());
      await Promise.race([back(), late]);
    }
    return { ...at, pid: child.pid, profile: kept, close };
  } catch (e) {
    await close();
    throw e;
  }
}
