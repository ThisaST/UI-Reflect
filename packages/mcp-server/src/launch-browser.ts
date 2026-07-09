/**
 * Managed browser launcher (Node-only).
 *
 * The MCP server manages one Chromium per process (per docs/mcp-server.md): it
 * spawns a headless Chrome/Edge with an ephemeral remote-debugging port and
 * talks raw CDP to it. This makes the server self-contained — a client can start
 * it without a browser already running.
 *
 * Override the binary with UIR_CHROME_BINARY; force headed with UIR_HEADLESS=0
 * (or "false"); or skip launching entirely by setting UIR_CHROME_PORT to attach
 * to an already-running browser.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

/** Prefix for the throwaway browser profile dirs we create. */
const PROFILE_PREFIX = "uir-profile-";

/**
 * Best-effort removal of stale managed-browser profile dirs left behind by prior
 * server processes that didn't shut down cleanly (on Windows, MCP clients often
 * kill the stub without our SIGTERM handler running). Only touches dirs older
 * than `maxAgeMs` so a concurrently-starting server's active profile is spared;
 * dirs still locked by a running browser simply fail to delete and are skipped.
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
    if (!name.startsWith(PROFILE_PREFIX)) continue;
    const dir = join(root, name);
    try {
      if (now - statSync(dir).mtimeMs < maxAgeMs) continue;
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

export interface LaunchedBrowser {
  /** The chosen remote-debugging port. */
  port: number;
  /** Terminate the managed browser. */
  close: () => Promise<void>;
}

/** True unless UIR_HEADLESS is explicitly "0"/"false". */
function headless(): boolean {
  const v = process.env.UIR_HEADLESS;
  return !(v === "0" || v === "false");
}

/** Ask the OS for a free TCP port. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Poll the DevTools HTTP endpoint until it answers or we time out. */
async function waitForDevTools(port: number, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await sleep(150);
  }
  throw new Error(`browser DevTools endpoint on port ${port} never became ready`);
}

/**
 * Launch a managed browser and resolve once its DevTools endpoint answers.
 *
 * We choose a free port explicitly and POLL `…/json/version` rather than parsing
 * stderr or watching the child's exit — on Windows the launched process detaches
 * (the stub exits 0 while the real browser keeps running), which makes both of
 * those signals unreliable.
 */
export async function launchBrowser(): Promise<LaunchedBrowser> {
  const bin = resolveBinary();
  const userDataDir = mkdtempSync(join(tmpdir(), PROFILE_PREFIX));
  const port = await freePort();

  const args = [
    headless() ? "--headless=new" : "",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ].filter(Boolean);

  // On Windows the launched process is a stub that exits while the real browser
  // keeps running, so `child.kill()` is unreliable — the PRIMARY shutdown path
  // is CDP `Browser.close` (see bin/server.ts). `child.kill()` here is only a
  // best-effort backstop for the non-CDP error paths.
  const child: ChildProcess = spawn(bin, args, { stdio: "ignore" });
  child.unref?.();

  const close = async (): Promise<void> => {
    try {
      if (child.pid && !child.killed) child.kill();
    } catch {
      // best effort — CDP Browser.close is the primary path
    }
    // Always remove the throwaway profile dir so it can't accumulate in tmp.
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // the browser may still hold a lock momentarily; a leftover temp dir is
      // harmless and the OS reclaims tmp — don't fail shutdown over it.
    }
  };

  await waitForDevTools(port);
  return { port, close };
}
