import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchBrowser, removeFolder } from "../src/launch-browser.js";
import { ManagedBrowser } from "../src/managed-browser.js";
import { ReflectSession } from "../src/session.js";
import { startFixtureServer, type FixtureServer } from "./fixtures/interaction-server.js";
import { refFor } from "./live.js";

/** The server as a client runs it: a process of its own. Needs `pnpm build` first. */
const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const pages: Record<string, string> = { "/s": "<button>Go</button>" };
let site: FixtureServer;
beforeAll(async () => void (site = await startFixtureServer(pages)));
afterAll(() => site?.close());
const T = 40_000;

const temps: string[] = [];
afterAll(() => temps.forEach((t) => rmSync(t, { recursive: true, force: true })));

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function server(tmp = mkdtempSync(join(tmpdir(), "uir-life-"))) {
  const p: ChildProcessWithoutNullStreams = spawn(process.execPath, [CLI], { env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp } });
  let err = "";
  p.stderr.on("data", (d) => (err += d));
  p.stdin.on("error", () => {});
  const say = (m: object) => p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  say({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
  say({ method: "notifications/initialized" });
  while (!err.includes("browser started")) await sleep(20);
  temps.push(tmp);
  const profiles = () => readdirSync(tmp).filter((x) => x.startsWith("uir-profile-"));
  return {
    p,
    tmp,
    profiles,
    gone: new Promise<void>((r) => p.on("exit", () => r())),
    download: () => say({ id: 3, method: "tools/call", params: { name: "get_ui_snapshot", arguments: { url: `${site.origin}/file?fill=5000&ms=50000` } } }),
    busy: () => say({ id: 2, method: "tools/call", params: { name: "run_steps", arguments: { waitMs: 20_000, steps: [{ do: "open", text: `${site.origin}/s` }, { expect: ["never"] }] } } }),
  };
}

/** The browser processes of a server, found by its temp folder. */
const browser = (of: { tmp: string }) =>
  execFileSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1e8 }).split("\n").filter((l) => l.includes(of.tmp));

describe("shutdown", () => {
  it.each<[string, (p: ChildProcessWithoutNullStreams) => void]>([
    ["the client closes stdin", (p) => p.stdin.end()],
    ["SIGTERM", (p) => p.kill("SIGTERM")],
    ["the client stops reading", (p) => (p.stdout.destroy(), p.stdin.end())],
  ])("leaves no browser or profile behind when %s during a call", async (_, stop) => {
    const s = await server();
    s.busy();
    await sleep(500);
    stop(s.p);
    await s.gone;
    // A browser that came back would make a new profile within a moment.
    await sleep(1000);
    expect(s.profiles()).toEqual([]);
  }, T);

  it.skipIf(process.platform === "win32").each([false, true])("leaves no browser behind when the server is killed (during a call: %s)", async (busy) => {
    const s = await server();
    const other = await server();
    expect(browser(s)).not.toEqual([]);
    if (busy) {
      s.busy();
      await sleep(500);
    }
    s.p.kill("SIGKILL");
    await s.gone;
    await expect.poll(() => browser(s), { timeout: 5000 }).toEqual([]);
    // Only its own: a server that lives keeps its browser.
    expect(browser(other)).not.toEqual([]);
    other.p.stdin.end();
    await other.gone;
  }, T);

  // On Linux Chrome quits with its server in spite of a download. One that hangs is left behind on both.
  it.skipIf(process.platform === "win32").each(process.platform === "darwin" ? ["a download kept open", "hangs"] : ["hangs"])("stops at the next start the browser of a killed server that %s", async (why) => {
    const killed = await server();
    if (why === "hangs") process.kill(Number(browser(killed).find((l) => !l.includes("--type="))!.trim().split(" ")[0]), "SIGSTOP");
    else {
      killed.download();
      await sleep(2500);
    }
    const old = browser(killed).map((l) => l.trim().split(" ")[0]);
    killed.p.kill("SIGKILL");
    await killed.gone;
    await sleep(1000);
    expect(browser(killed)).not.toEqual([]);
    const next = await server(killed.tmp);
    await expect.poll(() => browser(next).filter((l) => old.includes(l.trim().split(" ")[0])), { timeout: 5000 }).toEqual([]);
    expect(browser(next)).not.toEqual([]);
    next.p.stdin.end();
    await next.gone;
  }, T);
});

describe("removing a profile", () => {
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), "uir-life-"));
    temps.push(dir);
    mkdirSync(join(dir, "Default"));
    return dir;
  };
  /** Writes into the folder for `ms`, as Chrome's helpers do after Chrome has gone. */
  const writer = async (dir: string, ms: number) => {
    const code = `const fs = require("fs"), end = Date.now() + ${ms}; let n = 0; console.log("up");
      while (Date.now() < end) for (const d of ["/", "/Default/"]) try { fs.writeFileSync(process.argv[1] + d + n++, "x"); } catch {}`;
    const p = spawn(process.execPath, ["-e", code, dir]);
    const ended = new Promise<void>((r) => p.once("exit", () => r()));
    await new Promise<void>((r) => p.stdout.once("data", () => r()));
    return ended;
  };

  it("succeeds while a helper process is still writing to it", async () => {
    const dir = folder();
    const ended = writer(dir, 400);
    await removeFolder(dir, 5000);
    await ended;
    expect(existsSync(dir)).toBe(false);
  }, T);

  it("gives up in time when the writing does not stop", async () => {
    const dir = folder();
    const ended = writer(dir, 2500);
    const start = Date.now();
    await removeFolder(dir, 300);
    expect(Date.now() - start).toBeLessThan(2000);
    await ended;
  }, T);
});

describe("a browser that does not answer", () => {
  it("is given up on, not waited for", async () => {
    const mute = createServer(() => {});
    await new Promise<void>((r) => mute.listen(0, r));
    const { port } = mute.address() as { port: number };
    const session = new ReflectSession(new ManagedBrowser({ host: "127.0.0.1", port }, 1000), { timeoutMs: 1000 });
    const start = Date.now();
    await expect(session.snapshot()).rejects.toThrow();
    expect(Date.now() - start).toBeLessThan(10_000);
    mute.close();
  }, T);

  it.skipIf(process.platform === "win32")("is replaced when it freezes", async () => {
    const browser = new ManagedBrowser(undefined, 1500);
    const session = new ReflectSession(browser, { timeoutMs: 1500 });
    await session.snapshot({ url: `${site.origin}/s` });
    const pid = browser.pid!;
    process.kill(pid, "SIGSTOP");
    try {
      await session.snapshot().catch(() => {});
      await session.snapshot().catch(() => {});
      expect((await session.snapshot({ url: `${site.origin}/s` })).ir).toContain("Go");
      expect(browser.pid).not.toBe(pid);
    } finally {
      await browser.stop();
      if (alive(pid)) process.kill(pid, "SIGKILL");
    }
  }, T);
});

describe("a browser that dies during run_steps", () => {
  it("does not make a check for `gone` true with its empty page", async () => {
    const browser = new ManagedBrowser();
    const session = new ReflectSession(browser);
    try {
      pages["/err"] = "<p>Error</p>";
      await session.snapshot({ url: `${site.origin}/err` });
      const run = session.steps([{ gone: ["Error"] }], 20_000);
      setTimeout(() => process.kill(browser.pid!, "SIGKILL"), 1000);
      expect(await run).toMatchObject({ ok: false, ran: 0, failed: { why: expect.stringContaining("browser had closed") } });
      expect(session.lost).toBe(1);
      // Opening a page anew needs nothing of the old one.
      process.kill(browser.pid!, "SIGKILL");
      await sleep(500);
      expect(await session.steps([{ do: "open", text: `${site.origin}/s`, expect: ['btn "Go"'] }])).toMatchObject({ ok: true });
    } finally {
      await browser.stop();
    }
  }, T);
});

describe("in a person's own browser", () => {
  it("leaves the tabs they had alone, and the browser running", async () => {
    pages["/mine"] = `<h1>Unsaved draft</h1>`;
    pages["/busy"] = `<button onclick="const e = Date.now() + 4000; while (Date.now() < e);">Busy</button>`;
    const theirs = await launchBrowser();
    const list = async () =>
      ((await (await fetch(`http://127.0.0.1:${theirs.port}/json/list`)).json()) as { type: string; url: string }[]).filter((t) => t.type === "page").map((t) => new URL(t.url).pathname);
    try {
      await fetch(`http://127.0.0.1:${theirs.port}/json/new?${site.origin}/mine`, { method: "PUT" });
      const blank = ((await (await fetch(`http://127.0.0.1:${theirs.port}/json/list`)).json()) as { id: string; url: string }[]).find((t) => t.url === "about:blank")!;
      await fetch(`http://127.0.0.1:${theirs.port}/json/close/${blank.id}`);
      await sleep(500);
      const browser = new ManagedBrowser({ host: "127.0.0.1", port: theirs.port });
      const session = new ReflectSession(browser, { timeoutMs: 1500 });
      expect((await session.snapshot()).ir).toContain("Unsaved draft");
      await expect(session.closeTab()).rejects.toThrow("not closed");
      const { ir } = await session.snapshot({ url: `${site.origin}/busy` });
      expect((await list()).sort()).toEqual(["/busy", "/mine"]);
      await session.perform({ id: refFor(ir, "Busy"), action: "click" }).catch(() => {});
      await session.snapshot();
      await browser.stop();
      expect(await list()).toContain("/mine");
    } finally {
      await theirs.close();
    }
  }, T);
});
