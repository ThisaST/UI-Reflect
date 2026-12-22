import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, existsSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sweepStaleProfiles } from "../src/launch-browser.js";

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

function age(dir: string, ms: number): void {
  const t = new Date(Date.now() - ms);
  utimesSync(dir, t, t);
}

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("sweepStaleProfiles", () => {
  it("removes an aged uir-profile- dir but spares a fresh one", () => {
    const stale = profileDir();
    writeFileSync(join(stale, "marker"), "x");
    age(stale, 60 * 60 * 1000);
    const fresh = profileDir();

    sweepStaleProfiles(MAX_AGE);

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it("does NOT remove a profile dir younger than the max age", () => {
    const recent = profileDir();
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
