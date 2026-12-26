/**
 * whole-text — our snapshot of an open tab with every list opened and no text
 * clipped, printed to stdout. The product clips a text at NAME_MAX characters;
 * this is for measuring what that saves. Used by rival-formats.
 *
 *   node --experimental-strip-types bin/whole-text.ts <port> <tab's ws url>
 */
import { registerHooks } from "node:module";

let lifted = false;
registerHooks({
  load(url, context, next) {
    const r = next(url, context);
    if (!url.endsWith("/schema/dist/serialize.js")) return r;
    const source = String(r.source).replace(/NAME_MAX = \d+/, "NAME_MAX = 1e9");
    lifted = source.includes("NAME_MAX = 1e9");
    return { ...r, source };
  },
});
const { ReflectSession } = await import("@ui-reflect/mcp-server");
const { connectCDP } = await import("@ui-reflect/reflect-web/node");
const { openLists } = await import("../dist/index.js");
if (!lifted) throw new Error("the limit was not lifted: has NAME_MAX moved?");

const [port, target] = process.argv.slice(2);
const cdp = await connectCDP({ host: "127.0.0.1", port: Number(port), target: target! });
const ir = await openLists(new ReflectSession(cdp.transport));
await new Promise<void>((r) => process.stdout.write(ir, () => r()));
await cdp.close();
process.exit(0);
