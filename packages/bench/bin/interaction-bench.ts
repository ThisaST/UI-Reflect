/**
 * Interaction gauntlet across browser tools.
 *
 * Runs every case in `mcp-server/test/fixtures/interaction-cases.ts` through
 * UI-Reflect and, when installed, Playwright MCP and agent-browser. Each tool is
 * driven the way its own docs say an agent should drive it: look at the page,
 * take the ref, act on the ref. The verdict comes from what the page recorded.
 *
 *   pass    — the page did what was asked (or a bad request was refused)
 *   error   — it did not, and the tool said so (an agent can recover)
 *   silent  — it did not, but the tool answered as if it had (an agent cannot)
 *
 *   pnpm --filter @ui-reflect/bench interaction-bench [-- --only=click-iframe --out=report/x.md]
 *   PLAYWRIGHT_MCP=<path to @playwright/mcp/cli.js>  AGENT_BROWSER=<path to binary>
 */

import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const serverPkg = join(here, "../../mcp-server/");
const req = createRequire(join(serverPkg, "package.json"));
const { Client } = await import(pathToFileURL(req.resolve("@modelcontextprotocol/sdk/client/index.js")).href);
const { StdioClientTransport } = await import(pathToFileURL(req.resolve("@modelcontextprotocol/sdk/client/stdio.js")).href);
// Node strips the types; the fixture imports its sibling with a .js suffix, so load through a tiny resolver.
const { registerHooks } = await import("node:module");
registerHooks({
  resolve: (spec: string, ctx: unknown, next: (s: string, c: unknown) => unknown) =>
    next(spec === "./interaction-cases.js" ? "./interaction-cases.ts" : spec, ctx),
} as never);
const { CASES } = await import(pathToFileURL(join(serverPkg, "test/fixtures/interaction-cases.ts")).href);
const { startFixtureServer } = await import(pathToFileURL(join(serverPkg, "test/fixtures/interaction-server.ts")).href);

interface Tool {
  name: string;
  open(url: string): Promise<void>;
  /** Do one step. Throws when the tool reports a failure. */
  step(s: Record<string, string>): Promise<void>;
  close(): Promise<void>;
}

const uploadDir = mkdtempSync(join(tmpdir(), "uir-upload-"));
const uploadFile = join(uploadDir, "upload.txt");
writeFileSync(uploadFile, "hello");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const STEP_TIMEOUT = 15_000;
const limited = <T>(p: Promise<T>, what: string): Promise<T> =>
  Promise.race([p, sleep(STEP_TIMEOUT).then(() => { throw new Error(`HUNG: ${what} gave no answer in ${STEP_TIMEOUT / 1000} s`); })]);

async function mcp(args: string[], env: Record<string, string> = {}, cwd = uploadDir) {
  const client = new Client({ name: "gauntlet", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args, env: { ...process.env, ...env } as Record<string, string>, cwd, stderr: "ignore" }));
  const call = async (name: string, a: Record<string, unknown> = {}): Promise<string> => {
    const r = (await client.callTool({ name, arguments: a })) as { isError?: boolean; content: { text?: string }[] };
    const text = r.content.map((c) => c.text ?? "").join("\n");
    if (r.isError) throw new Error(text.slice(0, 300));
    return text;
  };
  const tools = new Set(((await client.listTools()) as { tools: { name: string }[] }).tools.map((t) => t.name));
  return { client, call, tools };
}

/** Retry a lookup briefly: an agent would look again before giving up. */
async function lookup(look: () => Promise<string>, find: (text: string) => string | undefined, on: string): Promise<string> {
  for (let i = 0; i < 4; i++) {
    const ref = find(await look());
    if (ref) return ref;
    await sleep(300);
  }
  throw new Error(`not in the snapshot: ${on}`);
}
const lineWith = (text: string, on: string, ref: RegExp) =>
  text.split("\n").filter((l) => l.includes(`"${on}"`) || l.includes(`"${on} `)).map((l) => ref.exec(l)?.[1]).find(Boolean);

async function uiReflect(): Promise<Tool> {
  const s = await mcp([process.env.UI_REFLECT ?? join(serverPkg, "dist/cli.js")]);
  const ref = (on: string) =>
    lookup(async () => JSON.parse(await s.call("get_ui_snapshot")).ir, (t) => lineWith(t, on, /#([\w~]+)\s*$/), on);
  return {
    name: "UI-Reflect",
    open: async (url) => void (await s.call("get_ui_snapshot", { url })),
    async step(x) {
      if (x.op === "back") return void (await s.call("browser", { op: "back" }));
      if (x.op === "key") return void (await s.call("act", { action: "key", text: x.key }));
      const id = await ref(x.on!);
      const extra = x.op === "drag" ? { to: await ref(x.to!) } : x.op === "upload" ? { files: [uploadFile] } : {};
      await s.call("act", { id, action: x.op === "select" ? "type" : x.op, ...(x.text !== undefined ? { text: x.text } : {}), ...extra });
    },
    close: () => s.client.close(),
  };
}

async function playwright(cli: string): Promise<Tool> {
  const s = await mcp([cli, "--headless", "--isolated", "--browser", "chrome"]);
  const target = (on: string) => lookup(() => s.call("browser_snapshot"), (t) => lineWith(t, on, /\[ref=(\w+)\]/), on);
  const act = async (name: string, a: Record<string, unknown>) => {
    const out = await s.call(name, a);
    // It parks on a dialog until told what to do, so tell it, as an agent would.
    if (/does not handle the modal state|Modal state/i.test(out) && /dialog/i.test(out)) await s.call("browser_handle_dialog", { accept: true });
  };
  return {
    name: "Playwright MCP",
    open: (url) => act("browser_navigate", { url }),
    async step(x) {
      if (x.op === "back") return act("browser_navigate_back", {});
      if (x.op === "key") return act("browser_press_key", { key: x.key });
      const t = await target(x.on!);
      if (x.op === "click") return act("browser_click", { target: t });
      if (x.op === "dblclick") return act("browser_click", { target: t, doubleClick: true });
      if (x.op === "rightclick") return act("browser_click", { target: t, button: "right" });
      if (x.op === "hover") return act("browser_hover", { target: t });
      if (x.op === "type") return act("browser_type", { target: t, text: x.text });
      if (x.op === "select") return act("browser_select_option", { target: t, values: [x.text] });
      if (x.op === "drag") return act("browser_drag", { startTarget: t, endTarget: await target(x.to!) });
      await s.call("browser_click", { target: t });
      return act("browser_file_upload", { paths: [uploadFile] });
    },
    close: () => s.client.close(),
  };
}

async function agentBrowser(bin: string): Promise<Tool> {
  const session = `gauntlet-${process.pid}`;
  const run = (...a: string[]) =>
    new Promise<string>((ok, no) =>
      execFile(bin, ["--session", session, ...a], { timeout: STEP_TIMEOUT, cwd: uploadDir }, (e, out, err) =>
        e ? no(new Error(`${e.killed ? "HUNG " : ""}${(err || out).slice(0, 300)}`)) : ok(out)));
  const ref = async (on: string) => `@${await lookup(() => run("snapshot"), (t) => lineWith(t, on, /\bref=(\w+)/), on)}`;
  return {
    name: "agent-browser",
    open: async (url) => void (await run("open", url)),
    async step(x) {
      if (x.op === "back") return void (await run("back"));
      if (x.op === "key") return void (await run("press", x.key!));
      const r = await ref(x.on!);
      if (x.op === "rightclick") {
        const box = JSON.parse(await run("get", "box", r, "--json"));
        const b = box.data?.box ?? box.data ?? box;
        await run("mouse", "move", String(b.x + b.width / 2), String(b.y + b.height / 2));
        await run("mouse", "down", "right");
        return void (await run("mouse", "up", "right"));
      }
      if (x.op === "type") return void (await run("fill", r, x.text!));
      if (x.op === "select") return void (await run("select", r, x.text!));
      if (x.op === "drag") return void (await run("drag", r, await ref(x.to!)));
      if (x.op === "upload") return void (await run("upload", r, uploadFile));
      await run(x.op!, r);
    },
    close: async () => void (await run("close").catch(() => "")),
  };
}

type Verdict = { v: "pass" | "error" | "silent"; note?: string };
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = arg("only")?.split(",");
const cases = CASES.filter((c: { id: string }) => !only || only.includes(c.id));

async function runTool(make: () => Promise<Tool>): Promise<{ name: string; out: Map<string, Verdict> }> {
  // Its own server, so records never mix and tools can run side by side.
  const site = await startFixtureServer();
  let tool = await make();
  const out = new Map<string, Verdict>();
  for (const c of cases) {
    let error: string | undefined;
    site.clear(c.id);
    try {
      await limited(tool.open(site.url(c.id)), "open");
      for (const s of c.steps) await limited(tool.step(s), s.op);
    } catch (e) {
      error = (e as Error).message.replace(/\s+/g, " ").slice(0, 160);
    }
    let got = false;
    const deadline = Date.now() + (error ? 0 : 1200);
    do {
      got = c.refuse ? site.records(c.id).length > 0 : site.records(c.id).at(-1) === c.want;
      if (got) break;
      await sleep(50);
    } while (Date.now() < deadline);
    out.set(c.id, c.refuse
      ? error && !got ? { v: "pass" } : { v: "silent", note: got ? `page changed: ${site.records(c.id).at(-1)}` : "answered ok" }
      : got ? { v: "pass" } : error ? { v: "error", note: error } : { v: "silent", note: `page recorded ${JSON.stringify(site.records(c.id).at(-1) ?? "nothing")}` });
    if (error?.startsWith("HUNG")) {
      await Promise.race([tool.close().catch(() => {}), sleep(3000)]);
      tool = await make();
    }
  }
  await Promise.race([tool.close().catch(() => {}), sleep(3000)]);
  await site.close();
  return { name: tool.name, out };
}

const makers: Array<() => Promise<Tool>> = [uiReflect];
if (process.env.PLAYWRIGHT_MCP) makers.push(() => playwright(process.env.PLAYWRIGHT_MCP!));
if (process.env.AGENT_BROWSER) makers.push(() => agentBrowser(process.env.AGENT_BROWSER!));
const results = await Promise.all(makers.map(runTool));

const mark = { pass: "✅", error: "⚠️ error", silent: "❌ silent" } as const;
const lines = [`| Case | ${results.map((r) => r.name).join(" | ")} |`, `|---|${results.map(() => "---").join("|")}|`];
for (const c of cases) lines.push(`| ${c.title.replaceAll("<", "&lt;")} | ${results.map((r) => mark[r.out.get(c.id)!.v]).join(" | ")} |`);
const count = (r: (typeof results)[number], v: Verdict["v"]) => [...r.out.values()].filter((x) => x.v === v).length;
lines.push(`| **Passed** | ${results.map((r) => `**${count(r, "pass")}/${cases.length}**`).join(" | ")} |`);
lines.push(`| **Silent failures** | ${results.map((r) => `**${count(r, "silent")}**`).join(" | ")} |`);
console.log(lines.join("\n"));
for (const r of results) for (const [id, x] of r.out) if (x.v !== "pass") console.log(`${r.name} · ${id} · ${x.v} · ${x.note}`);
if (arg("out")) writeFileSync(arg("out")!, lines.join("\n") + "\n");
process.exit(0);
