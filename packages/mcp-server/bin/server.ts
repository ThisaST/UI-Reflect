/**
 * UI-Reflect MCP server — stdio entry.
 *
 * Connects raw CDP to a Chrome/Chromium exposing --remote-debugging-port, then
 * serves the four UI-Reflect tools over stdio.
 *
 * Env:
 *   UIR_CHROME_HOST  (default "localhost")
 *   UIR_CHROME_PORT  (default 9222)
 *
 * Launch a browser first, e.g.:
 *   chrome --remote-debugging-port=9222 --user-data-dir=/tmp/uir-profile
 *
 * Then point an MCP client (Claude Desktop, MCP Inspector) at:
 *   node --experimental-strip-types bin/server.ts
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { buildServer, ReflectSession } from "../dist/index.js";

async function main(): Promise<void> {
  const host = process.env.UIR_CHROME_HOST ?? "localhost";
  const port = Number(process.env.UIR_CHROME_PORT ?? 9222);

  const { transport, close } = await connectCDP({ host, port });
  const session = new ReflectSession(transport);
  const server = buildServer(session);

  const shutdown = async () => {
    try {
      await close();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await server.connect(new StdioServerTransport());
  // stderr is safe for logs; stdout is the MCP transport.
  console.error(`ui-reflect MCP server ready (CDP ${host}:${port})`);
}

main().catch((err) => {
  console.error("ui-reflect MCP server failed to start:", err?.message ?? err);
  console.error("Is Chrome running with --remote-debugging-port? See bin/server.ts header.");
  process.exit(1);
});
