// What users get: install the packed tarballs into an empty project with npm,
// start the server's bin and ask it for its name over stdio.
//   node scripts/packed-smoke.mjs <dir with the tarballs>
// It drives the browser at UIR_CHROME_PORT if that is set, else starts its own.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const dir = resolve(process.argv[2] ?? ".");
const packs = readdirSync(dir).filter((f) => f.endsWith(".tgz")).map((f) => join(dir, f));
if (packs.length !== 3) throw new Error(`expected 3 tarballs in ${dir}, found ${packs.length}`);

const app = mkdtempSync(join(tmpdir(), "uir-consumer-"));
let code = 1;
let server;
try {
  writeFileSync(join(app, "package.json"), '{"name":"consumer","private":true,"type":"module"}');
  execFileSync("npm", ["install", "--no-audit", "--no-fund", ...packs], { cwd: app, stdio: "inherit" });
  server = spawn("npx", ["--no-install", "ui-reflect-mcp"], { cwd: app, stdio: ["pipe", "pipe", "pipe"] });
  const info = await new Promise((ok, fail) => {
    setTimeout(() => fail(new Error("no answer to initialize within 60 s")), 60_000).unref();
    server.on("exit", (c) => fail(new Error(`ui-reflect-mcp exited (code ${c}) before it answered`)));
    let log = "";
    let sent = false;
    server.stderr.on("data", (d) => {
      process.stderr.write(d);
      log += d;
      if (sent || !log.includes("ui-reflect MCP server ready")) return;
      sent = true;
      const params = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } };
      server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params }) + "\n");
    });
    let out = "";
    server.stdout.on("data", (d) => {
      out += d;
      if (out.includes("\n")) ok(JSON.parse(out.split("\n")[0]).result?.serverInfo);
    });
  });
  const want = packs.find((p) => p.includes("mcp-server"))?.match(/-(\d[^/]*)\.tgz$/)?.[1];
  if (info?.name !== "ui-reflect" || info.version !== want) throw new Error(`wrong server info: ${JSON.stringify(info)}`);
  console.log("serverInfo:", JSON.stringify(info));
  code = 0;
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
} finally {
  if (server && server.exitCode === null) {
    const gone = new Promise((r) => server.once("exit", r));
    server.stdin.end(); // the server stops, with its browser, when its client goes
    await Promise.race([gone, new Promise((r) => setTimeout(r, 10_000).unref())]);
  }
  rmSync(app, { recursive: true, force: true });
}
process.exit(code);
