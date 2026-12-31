// An agent for `ui-reflect eval`: headless Claude Code on the login of this machine, with a browser
// and nothing else. `node claude.mjs <model> [effort]`
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [model, effort] = process.argv.slice(2), { UIR_PROMPT, UIR_RUN_DIR } = process.env;
if (process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is set: this is meant to use the login");
const env = { ...process.env, ENABLE_TOOL_SEARCH: "false" };
// Nothing of the session or the eval this was started from: LARKMOOR_DATA, say, holds the database.
for (const k of Object.keys(env)) if (/^(CLAUDE|UIR_|LARKMOOR)/.test(k)) delete env[k];
const cwd = mkdtempSync(join(tmpdir(), "uir-goal-"));
const mcp = { mcpServers: { browser: { command: "node", args: [resolve(import.meta.dirname, "../../mcp-server/dist/cli.js")] } } };
const p = spawn("claude", ["-p", UIR_PROMPT, "--model", model, ...(effort ? ["--effort", effort] : []), "--mcp-config", JSON.stringify(mcp), "--strict-mcp-config", "--setting-sources", "", "--tools", "", "--allowedTools", "mcp__browser",
  "--disable-slash-commands", "--no-session-persistence", "--output-format", "stream-json", "--verbose"], { cwd, env, stdio: ["ignore", "pipe", "inherit"] });
let out = "", late = false;
// The time is up: end it, and still keep what it did.
process.on("SIGTERM", () => { late = true; p.kill("SIGTERM"); });
p.stdout.setEncoding("utf8").on("data", (d) => (out += d));
p.on("close", () => {
  rmSync(cwd, { recursive: true, force: true });
  writeFileSync(join(UIR_RUN_DIR, "events.jsonl"), out);
  const events = out.split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const r = events.findLast((e) => e.type === "result");
  const calls = events.flatMap((e) => (e.type === "assistant" ? e.message.content : [])).filter((c) => c.type === "tool_use").length;
  writeFileSync(join(UIR_RUN_DIR, "result.json"), JSON.stringify({ models: Object.keys(r?.modelUsage ?? {}), usd: r?.total_cost_usd, turns: r?.num_turns, calls }));
  if (late) process.exit(143);
  // A login, a limit or the network: not something the agent did.
  if (!r || r.is_error) { console.error(r?.result ?? "claude ended without a result"); process.exit(3); }
  console.log(r.result);
});
