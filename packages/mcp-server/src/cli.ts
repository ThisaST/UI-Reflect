#!/usr/bin/env node
/**
 * UI-Reflect MCP server — stdio CLI entry (published as the `ui-reflect-mcp` bin).
 *
 * Compiled to dist/cli.js so it runs from an installed package: Node refuses to
 * strip TypeScript types for files under node_modules, so a .ts bin would fail
 * under `npx`.
 *
 * Self-contained: by default it LAUNCHES its own managed headless browser and
 * talks raw CDP to it, so an MCP client can start it with no browser running.
 *
 * Env:
 *   UIR_CHROME_PORT    attach to an already-running browser on this port instead
 *                      of launching one (host via UIR_CHROME_HOST, default localhost)
 *   UIR_CHROME_BINARY  path to a Chrome/Edge/Chromium binary (else auto-detected)
 *   UIR_HEADLESS       set to "0"/"false" to launch a visible browser
 *   UIR_CHROME_ARGS    extra Chrome flags, separated by spaces (in a container
 *                      that runs as root: --no-sandbox)
 *   UIR_ALLOW_FILE     set to "1" to allow file: urls
 *   UIR_UPLOAD_DIR     folder uploads may come from (default: working directory)
 *   UIR_PROFILE_DIR    folder to keep logins in (default: signed out every time)
 *   UIR_DOWNLOAD_DIR   folder to keep downloads in (default: a temporary one)
 *   UIR_STYLE          set to "1" to offer get_ui_style (or start with --style)
 *
 * `ui-reflect-mcp login <url>` opens a visible browser to sign in by hand; the
 * login is kept in UIR_PROFILE_DIR.
 *
 * Point an MCP client (Claude Desktop/Code, MCP Inspector) at:
 *   npx -y @ui-reflect/mcp-server        (installed)
 *   node packages/mcp-server/dist/cli.js (from a built checkout)
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer, checkDownloadDir, login, ManagedBrowser, ReflectSession, sweepStaleProfiles } from "./index.js";

async function signIn(url: string | undefined): Promise<void> {
  const profileDir = process.env.UIR_PROFILE_DIR;
  if (!profileDir) throw new Error("set UIR_PROFILE_DIR to the folder the login should be kept in");
  const done = new Promise<void>((r) => {
    process.stdin.once("data", () => r());
    process.once("SIGINT", () => r());
    process.once("SIGTERM", () => r());
    process.once("SIGHUP", () => r());
  });
  const onOpen = () => console.error("Sign in in the browser window. When you are signed in, press Enter here or close the window.");
  await login(url ?? "", { profileDir, done, onOpen });
  console.error("Done. Start the MCP server with the same UIR_PROFILE_DIR to stay signed in.");
  process.exit(0);
}

async function main(): Promise<void> {
  if (process.argv[2] === "login") return signIn(process.argv[3]);
  // Reclaim any profile dirs orphaned by a previous process that didn't shut
  // down cleanly (keeps tmp bounded regardless of how the last server died).
  sweepStaleProfiles();

  const portText = process.env.UIR_CHROME_PORT;
  const port = Number(portText);
  if (portText && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new Error("UIR_CHROME_PORT is not a port number");
  const profileDir = process.env.UIR_PROFILE_DIR || undefined;
  if (process.env.UIR_DOWNLOAD_DIR) checkDownloadDir(process.env.UIR_DOWNLOAD_DIR, profileDir);
  if (portText && profileDir) throw new Error("UIR_PROFILE_DIR is for the browser this server starts; it cannot be used with UIR_CHROME_PORT");
  const browser = new ManagedBrowser(portText ? { host: process.env.UIR_CHROME_HOST ?? "localhost", port } : undefined, undefined, {
    profileDir,
    downloadDir: process.env.UIR_DOWNLOAD_DIR || undefined,
  });
  const session = new ReflectSession(browser, {
    allowFile: process.env.UIR_ALLOW_FILE === "1",
    uploadDir: process.env.UIR_UPLOAD_DIR || undefined,
  });
  const server = buildServer(session, { style: process.argv.includes("--style") || process.env.UIR_STYLE === "1" });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    // Never outlive the client because a browser will not close.
    setTimeout(() => process.exit(0), 5000).unref();
    try {
      await browser.stop();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGHUP", shutdown);
  // Writing to a client that is gone fails here first.
  process.stdout.on("error", () => void shutdown());
  // The reliable MCP stop signal on every platform: the client closes the pipe.
  // Hook both the SDK transport and stdin EOF directly (belt and suspenders —
  // Windows doesn't deliver SIGTERM to Node handlers).
  process.stdin.on("end", () => void shutdown());
  process.stdin.on("close", () => void shutdown());

  const stdio = new StdioServerTransport();
  stdio.onclose = () => void shutdown();
  await server.connect(stdio);
  // stderr is safe for logs; stdout is the MCP transport.
  console.error("ui-reflect MCP server ready");
  // Start the browser now so the first call is quick, but do not make the
  // client wait for it. If it fails, that first call says why.
  browser.acquire().then(
    () => console.error(portText ? `ui-reflect: attached to the browser on port ${port}` : `ui-reflect: managed browser started${browser.note ? ` (${browser.note})` : ""}`),
    (e: Error) => console.error(`ui-reflect: ${e.message}`),
  );
}

main().catch((err) => {
  console.error(process.argv[2] === "login" ? "ui-reflect login failed:" : "ui-reflect MCP server failed to start:", err?.message ?? err);
  process.exit(1);
});
