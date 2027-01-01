import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, existsSync, readdirSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeFoldersNow, sweepStaleProfiles } from "../src/launch-browser.js";

/**
 * The managed-browser profile leak was the QA blocker: dirs accumulating in tmp
 * across restarts. The startup sweep is the guarantee that bounds it regardless
 * of how the previous process died.
 *
 * Age is set explicitly (an hour ago) rather than relying on a 0 ms max age: a
 * fresh dir's mtime has sub-millisecond precision and can read as slightly AFTER
 * Date.now(), so "older than 0 ms" was flaky. A 0 ms sweep could also delete the
 * live profile of a browser another test file has open.
 */
const MAX_AGE = 10 * 60 * 1000;
const created: string[] = [];

function profileDir(prefix = "uir-profile-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** The pid of a process that has just ended. */
const deadPid = () => spawnSync(process.execPath, ["-e", ""]).pid;

function age(dir: string, ms: number): void {
  const t = new Date(Date.now() - ms);
  utimesSync(dir, t, t);
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("sweepStaleProfiles", () => {
  it("removes the aged profile of a dead server but spares a fresh one", () => {
    const stale = profileDir(`uir-profile-${deadPid()}-`);
    writeFileSync(join(stale, "marker"), "x");
    age(stale, 60 * 60 * 1000);
    const fresh = profileDir();

    sweepStaleProfiles(MAX_AGE);

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it("never removes the profile of a server that still runs, however old", () => {
    const live = profileDir(`uir-profile-${process.pid}-`);
    age(live, 30 * 24 * 60 * 60 * 1000);
    sweepStaleProfiles(MAX_AGE);
    expect(existsSync(live)).toBe(true);
  });

  it("gives a profile without a pid a day, since its server may still run", () => {
    const young = profileDir();
    age(young, 60 * 60 * 1000);
    const old = profileDir();
    age(old, 2 * 24 * 60 * 60 * 1000);
    sweepStaleProfiles(MAX_AGE);
    expect(existsSync(young)).toBe(true);
    expect(existsSync(old)).toBe(false);
  });

  it("does NOT remove a profile dir younger than the max age", () => {
    const recent = profileDir(`uir-profile-${deadPid()}-`);
    age(recent, MAX_AGE / 2);
    sweepStaleProfiles(MAX_AGE);
    expect(existsSync(recent)).toBe(true);
  });

  it("ignores unrelated tmp dirs and never throws", () => {
    const other = profileDir("not-ours-");
    age(other, 60 * 60 * 1000);
    expect(() => sweepStaleProfiles(MAX_AGE)).not.toThrow();
    expect(existsSync(other)).toBe(true); // untouched
  });
});

it("removes a folder for good when Chrome's helpers make it again", async () => {
  // They outlive the browser for a moment, and create the folders of what they still write.
  const dirs = [profileDir(), profileDir()];
  const helper = `const fs = require("node:fs"); const dirs = process.argv.slice(1); let gone = 0;
    process.stdout.write("up");
    const t = setInterval(() => { if (!gone && !dirs.some((d) => fs.existsSync(d))) gone = Date.now();
      if (gone && Date.now() - gone >= 60) { for (const d of dirs) fs.mkdirSync(d + "/Default", { recursive: true }); clearInterval(t); } }, 2)`;
  const p = spawn(process.execPath, ["-e", helper, ...dirs], { stdio: ["ignore", "pipe", "inherit"] });
  const ended = new Promise((r) => p.once("exit", r));
  await new Promise((r) => p.stdout.once("data", r));
  removeFoldersNow(dirs);
  await ended;
  expect(dirs.filter((d) => existsSync(d))).toEqual([]);
});

it("removes a profile that comes back after the browser was closed in good order", () => {
  const tmp = profileDir("uir-late-");
  const lib = new URL("../dist/launch-browser.js", import.meta.url).href;
  const run = `import { mkdirSync, readdirSync } from "node:fs";
    const b = await (await import(${JSON.stringify(lib)})).launchBrowser();
    const dir = process.argv[1] + "/" + readdirSync(process.argv[1]).find((d) => d.startsWith("uir-profile-"));
    await b.close();
    mkdirSync(dir + "/Default", { recursive: true }); // as a helper of Chrome does on Linux
    console.log("made");
    process.exit(0);`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", run, tmp], { encoding: "utf8", env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp } });
  expect(r.stderr + r.stdout).toBe("made\n");
  expect(readdirSync(tmp).filter((d) => d.startsWith("uir-profile-"))).toEqual([]);
}, 40_000);

it("takes no time when there is nothing to remove", () => {
  const start = Date.now();
  removeFoldersNow([]);
  expect(Date.now() - start).toBeLessThan(50);
});
