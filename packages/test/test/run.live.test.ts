import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { ManagedBrowser, ReflectSession } from "@ui-reflect/mcp-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUGS, startSite } from "./site.js";

/** The command as people run it. Needs `pnpm build` first. */
const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const T = 90_000;
let site: Awaited<ReturnType<typeof startSite>>;
const root = mkdtempSync(join(tmpdir(), "uir-run-"));
beforeAll(async () => void (site = await startSite()));
afterAll(async () => {
  await site?.close();
  rmSync(root, { recursive: true, force: true });
});

interface How {
  env?: Record<string, string>;
  args?: string[];
  during?: (p: ChildProcess, tmp: string) => unknown;
}

let n = 0;
/** Run one file, in a folder and a temp folder of its own. */
async function run(yaml: string, { env = {}, args = [], during }: How = {}) {
  const dir = join(root, String(++n));
  const tmp = join(dir, "tmp");
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(dir, "a.ui.yaml"), yaml);
  const p = spawn(process.execPath, [CLI, "test", ...args], { cwd: dir, env: { ...process.env, BASE: site.origin, TMPDIR: tmp, TEMP: tmp, TMP: tmp, ...env } });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (out += d));
  const ended = new Promise<number | null>((r) => p.on("close", (c) => r(c)));
  await during?.(p, tmp);
  const code = await ended;
  const report = join(dir, "ui-reflect-report");
  const read = (f: string) => readFileSync(join(report, f), "utf8");
  return {
    code,
    out,
    dir,
    report,
    read,
    left: readdirSync(tmp).filter((f) => f.startsWith("uir-")),
    json: () => JSON.parse(read("report.json")),
    all: () => (readdirSync(report, { recursive: true }) as string[]).filter((f) => /\.(md|txt|json|xml)$/.test(f)).map(read).join("\n"),
  };
}

const INVITE = `
url: \${env.BASE}/team\${env.QUERY:-}
waitMs: 1500
tests:
  - name: invites someone
    steps:
      - expect: 1 member
      - do: type
        on: inp "Email"
        text: grace@example.com
      - do: click
        on: btn "Send invite"
        expect: [Invite sent, itm "grace@example.com", 2 members]
    check: { mobile: true }
`;

describe.concurrent("a run", () => {
  it("passes on a page that works, and leaves nothing behind", async () => {
    const r = await run(INVITE);
    expect(r.out).toContain("1 passed");
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ passed: 1, failed: 0, errors: 0 });
    expect(r.read("junit.xml")).toMatch(/<testsuites [^>]*tests="1" failures="0" errors="0"/);
    expect(r.left).toEqual([]);
  }, T);

  it.each(BUGS)("fails on the bug: %s", async (bug) => {
    const r = await run(INVITE, { env: { QUERY: `?bug=${bug}` } });
    expect(r.code, r.out).toBe(1);
    const { failure } = r.json().tests[0];
    expect(failure.at).toBe(bug === "wide" ? "check" : "step 3 of 3");
    if (bug === "wide") expect(failure.issues.join()).toContain("page scrolls sideways");
    if (bug === "covered") expect(failure.why).toMatch(/cover|in the way/);
    if (bug === "refused") expect(failure.events.join()).toMatch(/invite.* → 500/);
    if (bug === "silent") expect(r.read(failure.page)).toContain("1 member");
    expect(readFileSync(join(r.report, failure.screenshot)).subarray(1, 4).toString()).toBe("PNG");
    expect(r.read(failure.report)).toContain(failure.why);
    expect(r.read("junit.xml")).toMatch(/<failure message="(step 3 of 3|check): /);
  }, T);

  it("fails when a dialog it has an answer for never opens, and tells of what no check looks for", async () => {
    const r = await run(`url: "\${env.BASE}/asks"\ntests:\n  - { name: silent, steps: [{ do: click, on: btn "Quiet", dialog: accept, expect: done }] }\n  - { name: loud, steps: [{ do: click, on: btn "Loud", expect: done }] }
  - { name: answered, steps: [{ do: click, on: btn "Asks", dialog: accept, expect: yes }, { do: click, on: btn "Asks", dialog: dismiss, expect: no }] }
  - { name: ignored, steps: [{ do: click, on: btn "Asks", expect: no }] }\n`);
    expect(r.code).toBe(1);
    expect(r.json()).toMatchObject({ passed: 3, failed: 1 });
    expect(r.out.match(/warning: page: confirm .*/g)).toEqual(["warning: page: confirm (dismissed; no `dialog` in its step): Sure?"]);
    expect(r.out).toContain("no dialog opened to answer");
    expect(r.out).toMatch(/warning: page: alert \(closed\): Server exploded/);
    expect(r.out).toMatch(/warning: page: uncaught Error: broken/);
    expect(r.out).toMatch(/warning: page: uncaught Error: at the start/);
  }, T);

  it("says how to tell like elements apart, but not by an id", async () => {
    const r = await run(`url: "\${env.BASE}/team"\ntests:\n  - { name: a, steps: [{ do: click, on: '* "*"', expect: x }] }\n`);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/elements fit: .*\. Narrow it with a container/);
    expect(r.out).not.toContain("Use one id");
  }, T);

  it("does not take an error page or no page for one without errors", async () => {
    const r = await run(`tests:
  - { name: status, url: "\${env.BASE}/broken", steps: [{ gone: Error }] }
  - { name: nobody, url: "http://127.0.0.1:1/", steps: [{ gone: Error }] }
  - { name: later, url: "\${env.BASE}/rude", steps: [{ do: click, on: lnk "Away", gone: red }] }
  - { name: fine, url: "\${env.BASE}/me", steps: [{ expect: Please sign in, gone: Hello }] }
`, { args: ["--workers", "4"] });
    expect(r.json().tests.map((t: { name: string; failure?: { at: string; why: string } }) => [t.name, t.failure?.at, t.failure?.why])).toEqual([
      ["status", "start page", "the server answered 500"],
      ["nobody", "start page", "nothing answered at its address"],
      ["later", "step 1 of 1", "it ended on a page that could not be loaded"],
      ["fine", undefined, undefined],
    ]);
    expect(r.code).toBe(1);
  }, T);

  it("fails a check that was true before its step, unless the page was opened anew", async () => {
    // The address is still in the field, so finding it says nothing about the list.
    const weak = await run(INVITE.replace('itm "grace', "grace").replace('.com", 2', ".com, 2"), { env: { QUERY: "?bug=wrong" } });
    expect(weak.code, weak.out).toBe(1);
    expect(weak.json().tests[0].failure).toMatchObject({ at: "step 3 of 3", why: expect.stringMatching(/already true.*: grace@example.com/) });
    const again = await run(`tests:\n  - { name: a, url: "\${env.BASE}/login", steps: [{ expect: Hello ada }, { do: reload, expect: Hello ada }] }\n`);
    expect(again.code, again.out).toBe(0);
    expect(again.json().tests[0].warnings).toBeUndefined();
  }, T);

  it("holds a test's own page to the same as the first one, and counts only the test's steps", async () => {
    const r = await run(`url: \${env.BASE}/login
setup: [{ expect: Hello ada }]
tests:
  - { name: missing, url: /nothere, steps: [{ gone: Error }] }
  - { name: broken, url: /broken, check: true }
  - { name: file, url: /file, steps: [{ gone: Error }] }
  - { name: here, url: /team, steps: [{ expect: 2 members }] }
waitMs: 500
`, { args: ["--workers", "4"] });
    const own = "the test's own page";
    expect(r.json().tests.map((t: { failure?: { at: string; why: string } }) => [t.failure?.at, t.failure?.why])).toEqual([
      [own, "the server answered 404"],
      [own, "the server answered 500"],
      [own, expect.stringContaining("may be a download")],
      ["step 1 of 1", "not true after 0.5 s: 2 members"],
    ]);
    const first = await run(`tests:\n  - { name: file, url: "\${env.BASE}/file", steps: [{ gone: Error }] }\n`);
    expect(first.code, first.out).toBe(1);
  }, T);

  it("lets the page's own script go on from an address", async () => {
    const r = await run(`url: \${env.BASE}/hash#/login\nsetup: [{ expect: 'At #/login' }]\ntests: [{ name: a, url: '#/team', steps: [{ expect: 'At #/team/list' }] }]\n`);
    expect(r.code, r.out).toBe(0);
  }, T);

  it("does not take a page that stayed for one that was opened", async () => {
    const r = await run(`url: \${env.BASE}/app
tests:
  - { name: back that does nothing, steps: [{ do: click, on: btn "Go", expect: hdg "Detail" }, { do: back, expect: hdg "Detail" }] }
  - { name: a part of the page, steps: [{ do: open, text: "/app#x", expect: Shop }] }
  - { name: a file, steps: [{ do: open, text: /file, expect: Shop }] }
  - { name: really opened, steps: [{ do: open, text: /app/other, expect: Shop }] }
`, { args: ["--workers", "4"] });
    expect(r.json().tests.map((t: { status: string }) => t.status), r.out).toEqual(["failed", "failed", "failed", "passed"]);
  }, T);

  it("fails when the page hangs after the last step, whenever that is", async () => {
    const runs = await Promise.all([0, 150, 205, 210, 215, 220].map((ms) => run(`tests:\n  - { name: h, url: "\${env.BASE}/hangs-later?${ms}", steps: [{ do: click, on: btn "Save", expect: Saved }] }\n`)));
    for (const r of runs) {
      // It may have been over before the page hung, but then in no time.
      if (r.code === 0) expect(r.json().tests[0].ms).toBeLessThan(10_000);
      else expect(r.code, r.out).toBe(1);
    }
  }, T);

  it("does not say that something is gone when a frame could not be read", async () => {
    const r = await run(`tests:\n  - { name: pay, url: "\${env.BASE}/pay", steps: [{ expect: Error in payment }, { do: hover, on: Pay }, { do: key, text: Tab }, { gone: Error in payment }] }\nwaitMs: 25000\n`);
    expect(r.json().tests[0].failure?.why, r.out).toMatch(/a frame of the page was not read/);
    expect(r.code, r.out).toBe(1);
    const counted = await run(`tests:\n  - { name: pay, url: "\${env.BASE}/pay", steps: [{ expect: Error in payment }, { do: hover, on: Pay }, { do: key, text: Tab }, { expect: '"Error in payment" x0' }] }\nwaitMs: 25000\n`);
    expect(counted.json().tests[0].failure?.why, counted.out).toMatch(/a frame of the page was not read/);
  }, T);

  it("runs setup before each test", async () => {
    const r = await run(`url: \${env.BASE}/login
setup: [{ do: hover, on: lnk "Sign out", expect: Hello ada }]
tests:
  - { name: in, steps: [{ expect: Hello ada }] }
  - { name: other page, url: /team, steps: [{ expect: 1 member }] }
`);
    expect(r.code, r.out).toBe(0);
    expect(r.json().tests[0].warnings.join()).toMatch(/^setup step 1 of 1: already true/);
  }, T);

  it("gives each test a new browser", async () => {
    const r = await run(`tests:\n  - { name: in, url: "\${env.BASE}/login", steps: [{ expect: Hello ada }] }\n  - { name: out, url: "\${env.BASE}/me", steps: [{ expect: Please sign in }] }\n`);
    expect(r.code, r.out).toBe(0);
  }, T);

  it("uses a saved login without changing it", async () => {
    const login = join(root, "login");
    const browser = new ManagedBrowser(undefined, undefined, { profileDir: login });
    await new ReflectSession(browser).snapshot({ url: `${site.origin}/login` });
    await browser.stop();
    const file = `url: \${env.BASE}/me
login: ../login
tests:
  - { name: signs out, steps: [{ do: click, on: lnk "Sign out", expect: Please sign in }] }
  - { name: is still in, steps: [{ expect: Hello ada }] }
  - { name: without it, login: none, steps: [{ expect: Please sign in }] }
`;
    for (const args of [[], ["--workers", "3"]]) {
      const r = await run(file, { args });
      expect(r.code, r.out).toBe(0);
      expect(r.left).toEqual([]);
    }
    const none = await run(file.replace("../login", "../nothing"));
    expect(none.code).toBe(2);
    expect(none.out).toContain("no saved logins");
    expect(existsSync(join(root, "nothing"))).toBe(false);
  }, T);

  it("keeps a secret out of everything it writes", async () => {
    const r = await run(`waitMs: 1500
tests:
  - name: hidden
    url: \${env.BASE}/secret
    steps:
      - { do: type, on: inp "Password", text: "\${secret.PW}" }
      - { expect: Nope }
  - name: shown by the page
    url: \${env.BASE}/secret
    steps:
      - { do: type, on: inp "Password", text: "\${secret.PW}" }
      - { do: click, on: btn "Show", expect: 'txt "\${secret.PW}"' }
`, { env: { PW: 'hunter2 "x"&y' } });
    expect(r.code, r.out).toBe(1);
    expect(r.out + r.all()).not.toContain("hunter2");
    const [hidden, shown] = r.json().tests;
    expect(hidden.failure.screenshot).toBeUndefined();
    expect(shown.failure.screenshot).toBeUndefined();
    expect(shown.failure.missing.join()).toContain("a secret was typed on the page");
    expect(r.read(shown.failure.page)).toContain("You typed ${secret.PW}");
    expect(shown.failure.events.join()).toContain("leak ${secret.PW}");
  }, T);

  it("keeps a secret out of addresses, cut texts and pictures", async () => {
    const pw = "Hunter2-pass!word";
    const hows = ["upper", "hidden", "split", "params", "cut", "zero", "cells", "code", "json"];
    const r = await run(`waitMs: 500\ntests:\n${hows.map((h) => `  - name: ${h}
    url: \${env.BASE}/show?${h}
    steps: [{ do: type, on: inp "Password", text: "\${secret.PW}" }, { do: click, on: btn "Show" }, { expect: Nope }]\n`).join("")}`, { env: { PW: pw }, args: ["--workers", "3"] });
    expect(r.code, r.out).toBe(1);
    expect(r.out + r.all()).not.toMatch(/hunter|pass(!|%21)word|d 0": h/i);
    // It was typed there, so the page may show it in any way.
    for (const t of r.json().tests) expect(t.failure.screenshot, t.name).toBeUndefined();
    const next = ["frame", "attr", "zero", "fields", "nothing"];
    const s = await run(`waitMs: 500\ntests:\n${next.map((h) => `  - name: ${h}
    url: \${env.BASE}/next?${h}
    steps: [{ do: type, on: inp "Password", text: "\${secret.PW}" }, { do: click, on: btn "Go", expect: Welcome }, { expect: Nope }]\n`).join("")}`, { env: { PW: "Hunter2word" }, args: ["--workers", "3"] });
    expect(s.json().tests.map((t: { name: string; failure: { screenshot?: string } }) => [t.name, !!t.failure.screenshot]), s.out).toEqual(next.map((h) => [h, h === "nothing"]));
    expect(s.out + s.all()).not.toMatch(/hunter|2word/i);
  }, T);

  it("keeps its own words when a secret is one of them", async () => {
    const r = await run(`waitMs: 300\ntests:\n  - { name: a, url: "\${env.BASE}/secret", steps: [{ do: type, on: inp "Password", text: "\${secret.PW}" }, { expect: Nope }] }\n`, { env: { PW: "fail" } });
    expect(r.json().tests[0].status).toBe("failed");
    expect(r.read("junit.xml")).toContain('failures="1"');
    expect(r.out).toMatch(/^✗ /);
  }, T);

  it("writes page text as data", async () => {
    const r = await run(`waitMs: 1000\ntests:\n  - { name: '<rude> & "co"', url: "\${env.BASE}/rude", steps: [{ expect: red nose }] }\n`);
    expect(r.code, r.out).toBe(1);
    expect(r.out + r.all()).not.toContain("\u001b");
    expect(r.out).not.toMatch(/^\s*::/m);
    expect(r.read("junit.xml")).toContain('name="&lt;rude&gt; &amp; &quot;co&quot;"');
    expect(r.read("junit.xml").match(/<\/failure>/g)).toHaveLength(1);
    const ci = await run(`waitMs: 300\ntests:\n  - { name: a, url: "\${env.BASE}/ci", steps: [{ expect: Hello you }] }\n`);
    expect(ci.out).toContain("Hello");
    expect(ci.out).not.toMatch(/##(vso)?\[/);
  }, T);

  it("puts the JUnit file where it is asked to, and replaces nothing else", async () => {
    const r = await run(INVITE, { args: ["--junit", "out/deep/j.xml"] });
    expect(r.code, r.out).toBe(0);
    expect(readFileSync(join(r.dir, "out/deep/j.xml"), "utf8")).toBe(r.read("junit.xml"));
    const other = await run(INVITE, { args: ["--junit", "a.ui.yaml"] });
    expect(other.code).toBe(2);
    expect(readFileSync(join(other.dir, "a.ui.yaml"), "utf8")).toBe(INVITE);
    writeFileSync(join(other.dir, "pom.xml"), '<?xml version="1.0"?>\n<project/>');
    const pom = spawnSync(process.execPath, [CLI, "test", "--junit", "pom.xml"], { cwd: other.dir, env: { ...process.env, BASE: site.origin }, encoding: "utf8" });
    expect([pom.status, readFileSync(join(other.dir, "pom.xml"), "utf8")]).toEqual([2, '<?xml version="1.0"?>\n<project/>']);
    const mixed = "<!-- a --><project><!-- b --><testsuite/></project>";
    writeFileSync(join(other.dir, "mixed.xml"), mixed);
    const kept = spawnSync(process.execPath, [CLI, "test", "--junit", "mixed.xml"], { cwd: other.dir, env: { ...process.env, BASE: site.origin }, encoding: "utf8" });
    expect([kept.status, readFileSync(join(other.dir, "mixed.xml"), "utf8")]).toEqual([2, mixed]);
    const again = spawnSync(process.execPath, [CLI, "test", "--junit", "ui-reflect-report/junit.xml", "--list"], { cwd: r.dir, env: { ...process.env, BASE: site.origin }, encoding: "utf8" });
    expect(again.status, again.stderr).toBe(0);
  }, T);

  it("ends a test that takes too long, or hangs its page", async () => {
    const [slow, stuck] = await Promise.all([
      run(`timeoutMs: 3000\nwaitMs: 30000\ntests:\n  - { name: slow, url: "\${env.BASE}/hang", steps: [{ expect: Never }, { expect: Ready }] }\n`),
      run(`tests:\n  - { name: stuck, url: "\${env.BASE}/hang", steps: [{ do: click, on: btn "Hang", gone: Nothing }] }\n`),
    ]);
    expect(slow.code, slow.out).toBe(1);
    expect(slow.json().tests[0].failure.at).toBe("step 1 of 2");
    expect(slow.json().tests[0].ms).toBeLessThan(20_000);
    expect(stuck.code, stuck.out).toBe(1);
    expect(stuck.json().tests[0].failure).toMatchObject({ at: "step 1 of 1", why: expect.stringContaining("not answered") });
  }, T);

  it("does not run at all when a file is wrong, there is nothing to run, or the report would replace something", async () => {
    const [bad, none, taken, chrome] = await Promise.all([
      run(INVITE.replace("do: click", "do: clik")),
      run(INVITE, { args: ["--only", "nothing like it"] }),
      run(INVITE, { args: ["--report", "."] }),
      run(INVITE, { env: { UIR_CHROME_BINARY: process.execPath } }),
    ]);
    expect([bad.code, none.code, taken.code, chrome.code]).toEqual([2, 2, 2, 2]);
    expect(bad.out).toMatch(/^a\.ui\.yaml:\d+: tests\[1\]\.steps\[3\]\.do: should be one of/);
    expect(taken.out).toContain("other files in it");
    expect(existsSync(join(taken.dir, "a.ui.yaml"))).toBe(true);
    expect(chrome.json()).toMatchObject({ errors: 1, failed: 0 });
  }, T);

  it("closes its browsers when it is interrupted", async () => {
    // More tests than workers: none of those waiting may start.
    const r = await run(`waitMs: 30000\nurl: \${env.BASE}/hang\ntests:\n${[1, 2, 3, 4, 5, 6].map((i) => `  - { name: slow ${i}, steps: [{ expect: Never }] }\n`).join("")}`, {
      args: ["--workers", "3"],
      during: async (p, tmp) => {
        while (!readdirSync(tmp).some((f) => f.startsWith("uir-profile"))) await sleep(50);
        await sleep(2500);
        p.kill("SIGINT");
      },
    });
    expect(r.code).toBe(130);
    expect(r.left).toEqual([]);
  }, T);

  it.skipIf(process.platform === "win32").each([0, 30, 100])("leaves nothing behind, a download included, when it is interrupted twice, %i ms apart", async (gap) => {
    const r = await run(`waitMs: 30000\nurl: \${env.BASE}/hang\ntests:\n  - { name: slow, steps: [{ do: open, text: "\${env.BASE}/file" }, { expect: Never }] }\n`, {
      during: async (p, tmp) => {
        const saved = () => readdirSync(tmp).some((f) => f.startsWith("uir-downloads-") && existsSync(join(tmp, f, "a.bin")));
        while (p.exitCode === null && !saved()) await sleep(50);
        expect(saved()).toBe(true);
        p.kill("SIGINT");
        await sleep(gap);
        p.kill("SIGINT");
      },
    });
    expect(r.code).toBe(130);
    expect(r.left).toEqual([]);
  }, T);

  it.skipIf(process.platform === "win32")("leaves nothing behind when it is interrupted while a browser is still starting", async () => {
    // Takes longer to start than an interrupted run waits.
    const chrome = join(root, "slow-chrome.sh");
    writeFileSync(chrome, "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
    const r = await run(`url: \${env.BASE}/hang\ntests:\n  - { name: slow, steps: [{ expect: Never }] }\n`, {
      env: { UIR_CHROME_BINARY: chrome },
      during: async (p, tmp) => {
        while (!readdirSync(tmp).some((f) => f.startsWith("uir-profile"))) await sleep(50);
        p.kill("SIGINT");
      },
    });
    expect(r.code).toBe(130);
    expect(r.left).toEqual([]);
  }, T);
});
