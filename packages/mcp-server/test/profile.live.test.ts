import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { launchBrowser } from "../src/launch-browser.js";
import { login } from "../src/login.js";
import { ManagedBrowser } from "../src/managed-browser.js";
import { expandHome, openProfile } from "../src/profile.js";
import { ReflectSession } from "../src/session.js";
import { startFixtureServer, type FixtureServer } from "./fixtures/interaction-server.js";

const T = 60_000;
const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
let site: FixtureServer;
beforeAll(async () => void (site = await startFixtureServer({ "/keep": `<script>document.cookie = "js=1"; document.cookie = "wide=1; domain=" + location.hostname</script>` })));
afterAll(() => site?.close());

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "uir-prof-test-"));
  dir = join(root, "p");
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const using = async <T>(profileDir: string | undefined, work: (s: ReflectSession, b: ManagedBrowser) => Promise<T>): Promise<T> => {
  const b = new ManagedBrowser(undefined, undefined, { profileDir, keepEveryMs: 300 });
  try {
    return await work(new ReflectSession(b), b);
  } finally {
    await b.stop();
  }
};
const see = (s: ReflectSession, path: string) => s.snapshot({ url: site.origin + path });
const SIGNED_IN = "Cookies: sess=ada theme=dark";

describe("saved logins", () => {
  it("are off unless asked for", async () => {
    await using(undefined, (s) => see(s, "/login"));
    await using(undefined, async (s) => expect((await see(s, "/me")).ir).toContain("Cookies: none"));
  }, T);

  it("survive a restart: cookies with and without an end date, and local storage", async () => {
    await using(dir, async (s) => {
      const first = await see(s, "/login");
      expect(first.ir).toContain(SIGNED_IN);
      expect(first.note).toBeUndefined();
    });
    // Twice, so that keeping what was kept works too.
    for (let i = 0; i < 2; i++) {
      await using(dir, async (s, b) => {
        const { ir } = await see(s, "/me");
        expect(ir).toContain(SIGNED_IN);
        expect(ir).toContain("Stored: ada");
        const { cookies } = await (await b.acquire()).browser.send<{ cookies: { name: string; httpOnly: boolean; sameSite?: string; domain: string }[] }>("Storage.getCookies");
        expect(cookies.find((c) => c.name === "sess")).toMatchObject({ httpOnly: true, sameSite: "Lax", domain: "localhost" });
      });
    }
    expect(existsSync(join(dir, "ui-reflect.lock"))).toBe(false);
    if (process.platform !== "win32") expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe("*\n");
  }, T);

  it("are not mixed up by a second server, which says that it is signed out", async () => {
    await using(dir, async (s) => {
      await see(s, "/login");
      await using(dir, async (s2) => {
        const other = await see(s2, "/me");
        expect(other.ir).toContain("Cookies: none");
        expect(other.note).toContain("signed out");
        // Said once, not with every answer.
        expect((await see(s2, "/me")).note).toBeUndefined();
      });
      expect((await see(s, "/me")).ir).toContain(SIGNED_IN);
    });
    await using(dir, async (s) => expect((await see(s, "/me")).ir).toContain(SIGNED_IN));
  }, T);

  it.skipIf(process.platform === "win32")("are taken over from a server that was killed", async () => {
    const p = spawn(process.execPath, [CLI], { env: { ...process.env, UIR_PROFILE_DIR: dir } });
    let err = "";
    let out = "";
    p.stderr.on("data", (d) => (err += d));
    p.stdout.on("data", (d) => (out += d));
    const say = (m: object) => p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
    say({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
    say({ method: "notifications/initialized" });
    say({ id: 2, method: "tools/call", params: { name: "get_ui_snapshot", arguments: { url: `${site.origin}/login` } } });
    await expect.poll(() => out, { timeout: 20_000 }).toContain("sess=ada");
    expect(err).not.toContain("signed out");
    p.kill("SIGKILL");
    await new Promise((r) => p.once("exit", r));
    await using(dir, async (s) => {
      const r = await see(s, "/me");
      expect(r.note).toBeUndefined();
      expect(r.ir).toContain(SIGNED_IN);
    });
  }, T);

  it("come back when the browser dies and is started again", async () => {
    await using(dir, async (s, b) => {
      await see(s, "/login");
      await sleep(1000);
      // Not by us, so there is no chance to save anything at the end.
      process.kill(b.pid!, "SIGTERM");
      await sleep(1000);
      const r = await see(s, "/me");
      expect(r.note).toContain("logins should still be there");
      expect(r.ir).toContain(SIGNED_IN);
    });
  }, T);

  it("are kept when the browser is closed first, a moment after signing in", async () => {
    const b = new ManagedBrowser(undefined, undefined, { profileDir: dir, keepEveryMs: 60_000 });
    await see(new ReflectSession(b), "/login");
    await sleep(500);
    process.kill(b.pid!, "SIGTERM");
    await b.stop();
    await using(dir, async (s) => expect((await see(s, "/me")).ir).toContain(SIGNED_IN));
  }, T);

  it("end 30 days after the profile was last used, and are private", async () => {
    const file = join(dir, "ui-reflect-session.json");
    await using(dir, (s) => see(s, "/login"));
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    const saved = JSON.parse(readFileSync(file, "utf8"));
    const from = (days: number) => writeFileSync(file, JSON.stringify({ ...saved, savedAt: Date.now() - days * 86_400_000 }));
    from(29);
    await using(dir, async (s) => expect((await see(s, "/me")).ir).toContain(SIGNED_IN));
    expect(Date.now() - JSON.parse(readFileSync(file, "utf8")).savedAt).toBeLessThan(60_000);
    from(31);
    await using(dir, async (s) => expect((await see(s, "/me")).ir).toContain("Cookies: theme=dark"));
    writeFileSync(file, "{ broken");
    await using(dir, async (s) => expect((await see(s, "/me")).ir).toContain("Cookies: theme=dark"));
  }, T);

  it.skipIf(process.platform === "win32")("are not wiped by a server that is killed while it starts", async () => {
    await using(dir, (s) => see(s, "/login"));
    for (const ms of [150, 250, 300, 350, 400, 500]) {
      const p = spawn(process.execPath, [CLI], { env: { ...process.env, UIR_PROFILE_DIR: dir } });
      const gone = new Promise((r) => p.once("exit", r));
      await sleep(ms);
      p.kill("SIGKILL");
      await gone;
      await using(dir, async (s) => expect((await see(s, "/me")).ir, `killed after ${ms} ms`).toContain(SIGNED_IN));
    }
  }, T);

  it.skipIf(process.platform === "win32")("are not opened while a browser that has no lock yet is starting on them", async () => {
    // Stands in for Chrome in its first moment: started with the folder, nothing written to it.
    const start = async (...args: string[]) => {
      const p = spawn(process.execPath, ["-e", "console.log('up'); setInterval(() => {}, 1000)", "--", ...args]);
      await new Promise((r) => p.stdout.once("data", r));
      return { up: () => p.exitCode === null && p.signalCode === null, end: () => p.kill("SIGKILL") };
    };
    const [old, other, name] = [await start("--headless", `--user-data-dir=${dir}`), await start("--headless", `--user-data-dir=${dir}-other`), await start(`--about=--user-data-dir=${dir}`)];
    try {
      const profile = await openProfile(dir);
      expect([old.up(), other.up(), name.up()]).toEqual([false, true, true]);
      profile.release();
    } finally {
      for (const p of [old, other, name]) p.end();
    }
  }, T);

  it("come from our file, not from what Chrome brings back after a crash", async () => {
    const cookie = (name: string, value: string, more = {}) => ({ name, value, domain: "a.test", path: "/", secure: false, httpOnly: true, session: true, ...more });
    const chrome = [cookie("replaced", "old"), cookie("signedout", "old"), cookie("dated", "2", { session: false }), cookie("both", "old", { session: false })];
    const set: { name: string; value: string; expires?: number }[] = [];
    const fake = {
      on: () => () => {},
      send: async (m: string, p?: unknown) => (m === "Storage.getCookies" ? { cookies: chrome } : void set.push(...(p as { cookies: typeof set }).cookies)),
    } as never;
    const p = await openProfile(dir);
    const file = join(dir, "ui-reflect-session.json");
    writeFileSync(file, JSON.stringify({ savedAt: Date.now(), cookies: [cookie("replaced", "new"), cookie("both", "new"), null, {}] }));
    await p.restore(fake, "ws://x");
    const did = () => Object.fromEntries(set.splice(0).map((c) => [c.name, c.expires === 1 ? "removed" : c.value]));
    expect(did()).toEqual({ replaced: "new", both: "new", signedout: "removed" });
    // Damaged, or from a clock that was far off: nobody is signed in, and it is not left lying about.
    for (const text of ["{", "null", '{"cookies":[]}', JSON.stringify({ savedAt: Date.now() + 9e9, cookies: [cookie("replaced", "new")] })]) {
      writeFileSync(file, text);
      await p.restore(fake, "ws://x");
      expect(did()).toEqual({ replaced: "removed", signedout: "removed" });
      expect(existsSync(file)).toBe(false);
    }
    p.release();
  });

  it("never undo what the site does to a cookie", async () => {
    let n = 0;
    let old = 0;
    const app = createServer((req, res) => {
      const now = /s=(\d+)/.exec(req.headers.cookie ?? "")?.[1];
      if (req.url === "/next" && Number(now ?? 0) !== n) old++;
      if (req.url === "/next") return void res.writeHead(200, { "set-cookie": `s=${++n}` }).end();
      if (req.url === "/out") return void res.writeHead(200, { "set-cookie": "s=; Max-Age=0" }).end();
      res.writeHead(200, { "content-type": "text/html" }).end(`<p>Session ${now ?? "none"}</p><script>window.go = async () => { const end = Date.now() + 4000; while (Date.now() < end) await fetch("/next") }; go()</script>`);
    });
    await new Promise<void>((r) => app.listen(0, r));
    const url = `http://localhost:${(app.address() as { port: number }).port}/`;
    try {
      const b = new ManagedBrowser(undefined, undefined, { profileDir: dir, keepEveryMs: 5 });
      const s = new ReflectSession(b);
      await s.snapshot({ url });
      await sleep(4500);
      expect(n).toBeGreaterThan(500);
      expect(old).toBe(0);
      await s.snapshot({ url: `${url}out` });
      await b.stop();
      await using(dir, async (s2) => expect((await s2.snapshot({ url: `${url}see` })).ir).toContain("Session none"));
    } finally {
      app.closeAllConnections();
      app.close();
    }
  }, T);

  it.skipIf(process.platform === "win32")("are taken over from a killed server even while its browser downloads", async () => {
    const other = spawn(process.execPath, ["--input-type=module", "-e", `
      const { ManagedBrowser, ReflectSession } = await import(${JSON.stringify(new URL("../dist/index.js", import.meta.url).href)});
      const s = new ReflectSession(new ManagedBrowser(undefined, undefined, { profileDir: ${JSON.stringify(dir)}, keepEveryMs: 300 }));
      await s.snapshot({ url: "${site.origin}/login" });
      setTimeout(() => console.log("busy"), 2000);
      await s.snapshot({ url: "${site.origin}/file?fill=5000&ms=50000" });`]);
    let out = "";
    other.stdout.on("data", (d) => (out += d));
    await expect.poll(() => out, { timeout: 20_000 }).toContain("busy");
    other.kill("SIGKILL");
    await new Promise((r) => other.once("exit", r));
    const start = Date.now();
    await using(dir, async (s) => {
      const r = await see(s, "/me");
      expect(r.note).toBeUndefined();
      expect(r.ir).toContain(SIGNED_IN);
    });
    expect(Date.now() - start).toBeLessThan(15_000);
  }, T);

  it("keep a host-only cookie to its host", async () => {
    await using(dir, (s) => see(s, "/keep"));
    await using(dir, async (_s, b) => {
      const { cookies } = await (await b.acquire()).browser.send<{ cookies: { name: string; domain: string }[] }>("Storage.getCookies");
      expect(cookies.find((c) => c.name === "js")?.domain).toBe("localhost");
    });
  }, T);
});

describe("the profile folder", () => {
  it("is refused when it holds something else", async () => {
    writeFileSync(join(root, "thesis.docx"), "");
    await using(root, async (s) => await expect(see(s, "/me")).rejects.toThrow("other files in it"));
    expect(readdirSync(root)).toEqual(["thesis.docx"]);
  }, T);
  it("is taken from a dead server and from a pid that now belongs to something else", async () => {
    const p = await openProfile(dir);
    await expect(openProfile(dir)).rejects.toThrow("in use");
    p.release();
    writeFileSync(join(dir, "ui-reflect.lock"), "999999999 x");
    (await openProfile(dir)).release();
    // A container that restarted has the same pids again.
    writeFileSync(join(dir, "ui-reflect.lock"), `${process.pid} x`);
    (await openProfile(dir)).release();
    writeFileSync(join(dir, "ui-reflect.lock"), `${process.ppid} x`);
    await expect(openProfile(dir)).rejects.toThrow("in use");
    const old = new Date(Date.now() - 120_000);
    utimesSync(join(dir, "ui-reflect.lock"), old, old);
    (await openProfile(dir)).release();
  });
  it("goes to only one of several that start together", async () => {
    (await openProfile(dir)).release();
    writeFileSync(join(dir, "ui-reflect.lock"), "999999999 x");
    const all = await Promise.allSettled(Array.from({ length: 6 }, () => openProfile(dir)));
    const got = all.filter((r) => r.status === "fulfilled");
    expect(got).toHaveLength(1);
    got.forEach((r) => (r as PromiseFulfilledResult<{ release(): void }>).value.release());
  });
  it("may start with ~", () => {
    expect(expandHome("~/x")).toBe(join(homedir(), "x"));
    expect(expandHome("~")).toBe(homedir());
    expect(expandHome(join(root, "~x"))).toBe(join(root, "~x"));
  });
});

describe("login", () => {
  it("keeps the login when the person says they are done", async () => {
    await login(`${site.origin}/login`, { profileDir: dir, headless: true, done: sleep(2500) });
    await using(dir, async (s) => expect((await see(s, "/me")).ir).toContain(SIGNED_IN));
  }, T);
  it("keeps it when they close the browser instead", async () => {
    const going = login(`${site.origin}/login`, { profileDir: dir, headless: true, done: new Promise(() => {}) });
    await sleep(3000);
    // As the last window closing does on Windows and Linux.
    const [port, path] = readFileSync(join(dir, "DevToolsActivePort"), "utf8").split("\n");
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise((r) => (ws.onopen = r));
    ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
    await going;
    await using(dir, async (s) => expect((await see(s, "/me")).ir).toContain(SIGNED_IN));
  }, T);
  it("says so when the profile is in use, and refuses anything but a web page", async () => {
    await using(dir, async (s) => {
      await s.snapshot();
      await expect(login(`${site.origin}/login`, { profileDir: dir, headless: true, done: sleep(0) })).rejects.toThrow("in use");
    });
    await expect(login("--disable-web-security", { profileDir: dir, headless: true, done: sleep(0) })).rejects.toThrow("http or https");
    await expect(login("file:///etc/passwd", { profileDir: dir, headless: true, done: sleep(0) })).rejects.toThrow("http or https");
  }, T);
});

it("a normal browser still has a throwaway profile", async () => {
  const b = await launchBrowser();
  await b.close();
  expect(b.target).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\//);
}, T);
