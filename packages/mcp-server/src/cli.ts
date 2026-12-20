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
 *
 * Point an MCP client (Claude Desktop/Code, MCP Inspector) at:
 *   npx -y @ui-reflect/mcp-server        (installed)
 *   node packages/mcp-server/dist/cli.js (from a built checkout)
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { buildServer, ReflectSession, launchBrowser, sweepStaleProfiles } from "./index.js";

// Hoisted so the startup-error handler can still tear down a browser we
// launched before the failure (otherwise it orphans a headless Chrome + tmp dir).
let closeBrowser: (() => Promise<void>) | undefined;

async function main(): Promise<void> {
  const explicitPort = process.env.UIR_CHROME_PORT;

  // Reclaim any profile dirs orphaned by a previous process that didn't shut
  // down cleanly (keeps tmp bounded regardless of how the last server died).
  sweepStaleProfiles();

  let port: number;
  let host = process.env.UIR_CHROME_HOST ?? "localhost";

  if (explicitPort) {
    port = Number(explicitPort);
    console.error(`ui-reflect: attaching to existing browser at ${host}:${port}`);
  } else {
    const browser = await launchBrowser();
    port = browser.port;
    host = "localhost";
    closeBrowser = browser.close;
    console.error(`ui-reflect: launched managed browser on port ${port}`);
  }

  const { transport, close: closeCdp } = await connectCDP({ host, port });
  const session = new ReflectSession(transport);
  const server = buildServer(session);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      // Ask a managed browser to close itself (clean, cross-platform), then drop
      // the CDP client. Don't do this when attached to a user's own browser.
      if (closeBrowser) {
        try {
          await transport.send("Browser.close");
        } catch {
          /* fall back to killing the process */
        }
      }
      await closeCdp();
      if (closeBrowser) await closeBrowser();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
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
}

main().catch(async (err) => {
  console.error("ui-reflect MCP server failed to start:", err?.message ?? err);
  console.error("Set UIR_CHROME_BINARY to a Chrome/Edge path, or UIR_CHROME_PORT to attach to a running browser.");
  // Tear down a browser we managed to launch before the failure.
  if (closeBrowser) {
    try {
      await closeBrowser();
    } catch {
      /* best effort */
    }
  }
  process.exit(1);
});
