// Is a browser or a temporary folder left behind when the MCP server stops?
//   node scripts/shutdown-check.mjs      (after `pnpm build`; about 20 s)
// Looks only at what the server it started made. Stops and removes nothing itself.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, realpathSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const windows = process.platform === "win32";
const cli = fileURLToPath(new URL("../packages/mcp-server/dist/cli.js", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Command lines of running processes that mention this folder. */
function users(dir) {
  const out = windows
    ? execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | % { \"$($_.ProcessId) $($_.CommandLine)\" }"], { encoding: "utf8", maxBuffer: 1e8 })
    : execFileSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 });
  return out.split(/\r?\n/).filter((l) => l.includes(`user-data-dir=${dir}`));
}

async function run(name, stop, killed = false) {
  // A temp folder of its own, so another server's browser is never counted.
  const temp = realpathSync.native(mkdtempSync(join(tmpdir(), "uir-shutdown-")));
  const env = { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp };
  for (const k of ["UIR_CHROME_PORT", "UIR_PROFILE_DIR", "UIR_DOWNLOAD_DIR"]) delete env[k];
  const server = spawn(process.execPath, [cli], { env, stdio: ["pipe", "pipe", "pipe"] });
  const gone = new Promise((r) => server.once("exit", r));
  server.stdin.on("error", () => {});
  server.stdout.resume();
  const started = await new Promise((r) => {
    let log = "";
    server.stderr.on("data", (d) => (log += d).includes("managed browser started") && r(true));
    server.once("exit", () => r(false));
    setTimeout(() => r(false), 30_000).unref();
  });
  const before = users(temp).length;
  if (!started || before === 0) {
    server.kill();
    console.log(`FAILED TO TEST  ${name}: no browser was seen (temp folder: ${temp})`);
    return false;
  }
  stop(server);
  await Promise.race([gone, sleep(10_000)]);
  await sleep(2000);
  const [left, folders] = [users(temp), readdirSync(temp).filter((f) => f.startsWith("uir-"))];
  // A killed server cannot remove its folders: a later start of the server does.
  const ok = left.length === 0 && (killed || folders.length === 0);
  console.log(`${ok ? "ok  " : "LEFT"}  ${name}: ${left.length} of ${before} browser processes, ${folders.length} folders${ok ? "" : ` in ${temp}`}`);
  for (const l of left.filter((l) => !l.includes("--type="))) console.log(`      still running: ${l.trim().slice(0, 100)}`);
  try {
    rmdirSync(temp); // only if empty
  } catch {}
  return ok;
}

const send = (server, ...messages) => messages.forEach((m) => server.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"));
const closed = await run("the client closes the connection", (s) => s.stdin.end());
const midCall = await run("the client goes in the middle of a call", (s) => {
  send(s, { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "0" } } }, { method: "notifications/initialized" }, { id: 2, method: "tools/call", params: { name: "get_ui_snapshot", arguments: { url: "https://example.com" } } });
  setTimeout(() => s.stdin.end(), 150);
});
const kill = await run("the server is killed", (s) => s.kill("SIGKILL"), true);
process.exit(closed && midCall && kill ? 0 : 1);
