import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDownloadDir, safeName, size } from "../src/downloads.js";
import { launchBrowser } from "../src/launch-browser.js";
import { ManagedBrowser } from "../src/managed-browser.js";
import { ReflectSession } from "../src/session.js";
import { live, refFor, type Live } from "./live.js";

const T = 40_000;
let l: Live;
beforeAll(async () => void (l = await live()), T);
afterAll(() => l?.stop());

const pathIn = (events: string[] | undefined) => /^downloaded .+? to (.+)$/.exec(events?.find((e) => e.startsWith("downloaded ")) ?? "")?.[1] ?? "";
const click = async (html: string, name = "Export") => {
  const ir = await l.open(html);
  return l.session.perform({ id: refFor(ir, name), action: "click" });
};

describe("a download", () => {
  it.each([
    ["a link", `<a href="/file">Export</a>`],
    ["a link that opens a tab", `<a href="/file" target=_blank>Export</a>`],
    ["a script that opens a tab", `<button onclick="window.open('/file')">Export</button>`],
    ["data made on the page", `<button onclick="const a = document.createElement('a'); a.href = window.URL.createObjectURL(new Blob(['a,b\\n1,2\\n'])); a.download = 'report.csv'; a.click()">Export</button>`],
    ["a request that takes a while first", `<button onclick="fetch('/slow?ms=700').then(() => location.href = '/file')">Export</button>`],
    ["a slow file", `<a href="/file?ms=2500">Export</a>`],
    ["a frame", `<iframe srcdoc="<a href='{{other}}/file'>Export</a>"></iframe>`],
  ])("by %s is there when act returns", async (_, html) => {
    const r = await click(html);
    const path = pathIn(r.events);
    expect(readFileSync(path, "utf8")).toBe("a,b\n1,2\n");
    expect(basename(path)).toMatch(/^report( \(\d+\))?\.csv$/);
    if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
    // The agent is still where it was.
    expect((await l.session.snapshot()).ir).toContain("Export");
  }, T);

  it("does not replace an earlier one, and all are listed under problems", async () => {
    const a = pathIn((await click(`<a href="/file?name=same.txt">Export</a>`)).events);
    const b = pathIn((await click(`<a href="/file?name=same.txt">Export</a>`)).events);
    expect(basename(b)).toBe("same (1).txt");
    expect(existsSync(a)).toBe(true);
    const { events } = await l.session.problems();
    expect(events.length).toBeGreaterThan(1);
  }, T);

  it("cannot choose where it goes", async () => {
    const path = pathIn((await click(`<a href="/file?name=${encodeURIComponent("../../.ssh/authorized_keys")}">Export</a>`)).events);
    const home = dirname(pathIn((await click(`<a href="/file">Export</a>`)).events));
    expect(dirname(path)).toBe(home);
    expect(basename(path)).not.toMatch(/^\./);
  }, T);

  it("that breaks off is not called saved", async () => {
    const r = await click(`<a href="/file?break&fill=5000&length=9000">Export</a>`);
    expect(r.events?.join()).toContain("download of report.csv failed");
    expect(pathIn(r.events)).toBe("");
  }, T);

  it("that is too large is stopped", async () => {
    const start = Date.now();
    const r = await click(`<a href="/file?fill=5000&length=900000000&ms=8000">Export</a>`);
    expect(r.events?.join()).toContain("stopped");
    expect(Date.now() - start).toBeLessThan(6000);
  }, T);

  it("that starts after act has returned is in the next result", async () => {
    const r = await click(`<button onclick="setTimeout(() => location.href = '/file?name=late.txt', 1500)">Export</button>`);
    expect(r.events).toBeUndefined();
    await new Promise((r) => setTimeout(r, 2000));
    expect(pathIn((await l.session.snapshot()).events)).toContain("late");
  }, T);

  it("that takes long is reported as running, then as done", async () => {
    const r = await click(`<a href="/file?name=big.bin&fill=5000&ms=11500">Export</a>`);
    expect(r.events?.join()).toContain("still downloading big.bin");
    await new Promise((r) => setTimeout(r, 3000));
    // The next result tells, once, and problems has it for good.
    expect((await l.session.snapshot()).events?.join()).toMatch(/downloaded 5\.0 kB to .*big\.bin/);
    expect((await l.session.snapshot()).events).toBeUndefined();
    expect((await l.session.problems()).events.join()).toMatch(/big\.bin/);
  }, T);

  it("does not hold up the answer when the page keeps starting more", async () => {
    const start = Date.now();
    await click(`<button onclick="const go = () => { const a = document.createElement('a'); a.href = '/file?fill=5000&ms=4000&n=' + Math.random(); a.download = 'x'; a.click() }; go(); window.t = setInterval(go, 1500)">Export</button>`);
    expect(Date.now() - start).toBeLessThan(16_000);
    await l.open(`<h1>Away</h1>`);
  }, T);

  it.each([
    ["too large", "/file?fill=5000&length=900000000&ms=3000", "larger than"],
    ["broken off", "/file?break&fill=5000&length=9000", "broke off"],
  ])("by address is an error when it is %s, in a step too", async (_, path, why) => {
    await l.open(`<h1>Before</h1>`);
    await expect(l.session.snapshot({ url: l.site.origin + path })).rejects.toThrow(why);
    const r = await l.session.steps([{ do: "open", text: l.site.origin + path }]);
    expect(r.ok).toBe(false);
    expect(r.failed?.why).toContain(why);
  }, T);

  it("that the page starts by itself is not taken for an address that has none", async () => {
    await l.open(`<h1>Before</h1><script>setInterval(() => { const a = document.createElement('a'); a.href = '/file?own'; a.click() }, 300)</script>`);
    await expect(l.session.snapshot({ url: `${l.site.origin}/rec` })).rejects.toThrow("aborted");
    await l.open(`<h1>Away</h1>`);
  }, T);

  it("ends with the browser it ran in", async () => {
    const m = await live();
    try {
      const ir = await m.open(`<a href="/file?fill=5000&ms=9000">Export</a>`);
      setTimeout(() => process.kill(m.browser.pid!, "SIGKILL"), 1500);
      const start = Date.now();
      await m.session.perform({ id: refFor(ir, "Export"), action: "click" }).catch(() => {});
      expect(Date.now() - start).toBeLessThan(8000);
      expect((await m.session.problems()).events.join()).toContain("the browser closed");
    } finally {
      await m.stop();
    }
  }, T);

  it("works by address, in a snapshot and in a step", async () => {
    await l.open(`<h1>Before</h1>`);
    const s = await l.session.snapshot({ url: `${l.site.origin}/file` });
    expect(s.ir).toContain("Before");
    expect(s.note).toContain("is a file");
    expect(readFileSync(pathIn(s.events), "utf8")).toContain("a,b");
    const r = await l.session.steps([{ do: "open", text: `${l.site.origin}/file`, expect: ["Before"] }]);
    expect(r.ok).toBe(true);
    expect(pathIn(r.events)).not.toBe("");
  }, T);

  it("is not claimed for an address that answers with nothing", async () => {
    await l.open(`<h1>Before</h1>`);
    await expect(l.session.snapshot({ url: `${l.site.origin}/rec` })).rejects.toThrow("aborted");
  }, T);
});

describe("where downloads are kept", () => {
  it("is a temporary folder that goes away with the server", async () => {
    const m = await live();
    const ir = await m.open(`<a href="/file">Export</a>`);
    const path = pathIn((await m.session.perform({ id: refFor(ir, "Export"), action: "click" })).events);
    expect(existsSync(path)).toBe(true);
    await m.stop();
    expect(existsSync(dirname(path))).toBe(false);
  }, T);

  it("is the folder that was asked for, where files stay and are not replaced", async () => {
    const dir = mkdtempSync(join(tmpdir(), "uir-dl-test-"));
    writeFileSync(join(dir, "report.csv"), "mine");
    const browser = new ManagedBrowser(undefined, undefined, { downloadDir: dir });
    try {
      const session = new ReflectSession(browser);
      const { events } = await session.snapshot({ url: `${l.site.origin}/file` });
      expect(pathIn(events)).toBe(join(dir, "report (1).csv"));
      await browser.stop();
      expect(readdirSync(dir).sort()).toEqual(["report (1).csv", "report.csv"]);
      expect(readFileSync(join(dir, "report.csv"), "utf8")).toBe("mine");
    } finally {
      await browser.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, T);

  it("is left without delay while one still runs", async () => {
    const m = await live();
    const s = m.session.snapshot({ url: `${m.site.origin}/file?fill=5000&ms=30000` }).catch(() => {});
    await new Promise((r) => setTimeout(r, 2000));
    const start = Date.now();
    await m.browser.stop();
    expect(Date.now() - start).toBeLessThan(1500);
    await s;
    await m.stop();
  }, T);

  it("must be a folder that can be written to, outside the profile", () => {
    const dir = mkdtempSync(join(tmpdir(), "uir-dl-test-"));
    try {
      expect(() => checkDownloadDir(join(dir, "new", "er"))).not.toThrow();
      expect(() => checkDownloadDir(join(dir, "p", "d"), join(dir, "p"))).toThrow("inside UIR_PROFILE_DIR");
      expect(() => checkDownloadDir(join(dir, "p-other"), join(dir, "p"))).not.toThrow();
      if (process.platform === "win32" || process.getuid?.() === 0) return;
      mkdirSync(join(dir, "ro"));
      chmodSync(join(dir, "ro"), 0o500);
      expect(() => checkDownloadDir(join(dir, "ro"))).toThrow("written to");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is left to a person's own browser when attached to it", async () => {
    const theirs = await launchBrowser();
    const browser = new ManagedBrowser({ host: "127.0.0.1", port: theirs.port });
    try {
      const session = new ReflectSession(browser);
      const { ir } = await session.snapshot({ url: `data:text/html,<a href="${l.site.origin}/file">Export</a>` });
      const r = await session.perform({ id: refFor(ir, "Export"), action: "click" });
      expect(r.events?.join()).toContain("it goes where that browser keeps its downloads");
      expect(pathIn(r.events)).toBe("");
    } finally {
      await browser.stop();
      await theirs.close();
    }
  }, T);
});

describe("safeName", () => {
  it.each([
    ["report.csv", "report.csv"],
    ["../../etc/passwd", "passwd"],
    ["..\\..\\boot.ini", "boot.ini"],
    [".bashrc", "bashrc"],
    ["-rf", "rf"],
    ["a\nb\u202efdp.exe", "abfdp.exe"],
    ["CON.txt", "_CON.txt"],
    ["x'; $(id) `id`.csv", "x__ _(id) _id_.csv"],
    ["Résumé 2026 – 日本.pdf", "Résumé 2026 – 日本.pdf"],
    ["...", "download"],
    ["", "download"],
  ])("%j becomes %j", (a, b) => expect(safeName(a)).toBe(b));
  it("keeps the ending of a very long name", () => {
    const n = safeName(`${"日".repeat(300)}.csv`);
    expect(Buffer.byteLength(n)).toBeLessThan(200);
    expect(n.endsWith(".csv")).toBe(true);
  });
  it("writes sizes for people", () => expect([size(8), size(1234), size(999_999), size(5e9)]).toEqual(["8 bytes", "1.2 kB", "1.0 MB", "5.0 GB"]));
});
