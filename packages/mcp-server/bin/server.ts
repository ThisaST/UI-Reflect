/**
 * Back-compat dev entry: `node --experimental-strip-types bin/server.ts` (as
 * registered in the repo's .mcp.json). The real entry is src/cli.ts, compiled
 * to dist/cli.js — run `pnpm build` first.
 */
import "../dist/cli.js";
