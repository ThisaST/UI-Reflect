/** Running tests: a new browser for each, so that none can lean on what another left behind. */

import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { ActionError, copyProfile, ManagedBrowser, parsePattern, ReflectSession, removeFoldersNow, type Step } from "@ui-reflect/mcp-server";
import type { Test } from "./file.js";
import type { Secrets } from "./values.js";

export interface Failure {
  /** `step 2 of 5`, `setup step 1 of 2`, `start page`, `the test's own page`, `check` or `test`. */
  at: string;
  /** The step as the file has it. */
  step?: string;
  why: string;
  /** Page data from here on. */
  closest?: string[];
  fit?: string[];
  issues?: string[];
  url?: string;
  events?: string[];
  page?: string;
  screenshot?: Buffer;
  /** What this report lacks, and why. */
  missing?: string[];
}

export interface Result {
  test: Test;
  /** `error`: it could not be run to an end, which says nothing about the page. */
  status: "passed" | "failed" | "error";
  ms: number;
  failure?: Failure;
  /** The page hung or the browser closed. That may be the page's doing, or ours. */
  lost?: true;
  warnings: string[];
}

/** A test that hangs in spite of its deadline is given this much longer. */
const GRACE_MS = 30_000;
const EVIDENCE_MS = 20_000;

/** Temporary folders with logins in them; must not outlive us. */
const temps = new Set<string>();
const open = new Set<ManagedBrowser>();
let stopping = false;
process.on("exit", () => removeFoldersNow(temps));

function tempProfile(): string {
  // The name lets a later run find and remove it, should this one be killed.
  const dir = mkdtempSync(join(tmpdir(), `uir-profile-${process.pid}-`));
  temps.add(dir);
  return dir;
}

function dropTemp(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    temps.delete(dir);
  } catch {
    // Chrome's helpers may still write to it; tried again at the end.
  }
}

/** Start nothing more and close every browser, for an early end. */
export async function stopAll(): Promise<void> {
  stopping = true;
  await Promise.all([...open].map((b) => b.stop().catch(() => {})));
}

/**
 * One copy of each saved login, taken before the first test. Tests get copies of
 * that, so none can sign the others out, and the saved one stays as it is.
 */
export async function copyLogins(tests: Test[]): Promise<Map<string, string>> {
  const copies = new Map<string, string>();
  for (const { login, file } of tests) {
    if (login === undefined || copies.has(login)) continue;
    const dir = tempProfile();
    try {
      await copyProfile(login, dir);
    } catch (e) {
      if (e instanceof ActionError) throw new ActionError(`${file}: login: ${e.message}`);
      throw e;
    }
    copies.set(login, dir);
  }
  return copies;
}

/** What a page fails with when there is no server, which no page can be blamed for. */
export const NO_ANSWER = "nothing answered at its address";

/** Fails the test. Anything else that is thrown means it could not be run. */
class Failed extends Error {
  constructor(readonly failure: Failure) {
    super(failure.why);
  }
}

export async function runTest(test: Test, secrets: Secrets, logins: ReadonlyMap<string, string>): Promise<Result> {
  const started = Date.now();
  const warnings: string[] = [];
  const done = (status: Result["status"], failure?: Failure): Result => ({ test, status, ms: Date.now() - started, ...(failure ? { failure } : {}), warnings: [...new Set(warnings)] });
  let profileDir: string | undefined;
  let browser: ManagedBrowser | undefined;
  try {
    if (test.login !== undefined) cpSync(logins.get(test.login)!, (profileDir = tempProfile()), { recursive: true });
    browser = new ManagedBrowser(undefined, undefined, { profileDir });
    open.add(browser);
    await browser.acquire();
    // It would run signed out, and might even pass.
    if (profileDir && browser.note) throw new ActionError(browser.note);
    const session = new ReflectSession(browser, { uploadDir: test.dir });
    const work = follow(test, session, warnings).then(
      () => undefined,
      async (e: unknown) => {
        // What the engine itself complains about here, such as a page that hangs, is the page's doing.
        const failure = e instanceof Failed ? e.failure : e instanceof ActionError ? { at: "test", why: e.message } : undefined;
        if (!failure) throw e;
        return { ...failure, ...(await evidence(session, secrets)) };
      },
    );
    work.catch(() => {}); // it may still fail after we stopped waiting for it
    const late = new AbortController();
    const hung = sleep(test.timeoutMs + GRACE_MS + EVIDENCE_MS, "hung" as const, { signal: late.signal }).catch(() => "hung" as const);
    const end = await Promise.race([work, hung]);
    late.abort();
    if (end === "hung") return { ...done("failed", { at: "test", why: `did not come to an end within ${test.timeoutMs / 1000} s, and the browser no longer answered` }), lost: true };
    return end ? { ...done("failed", end), ...(session.lost ? { lost: true as const } : {}) } : done("passed");
  } catch (e) {
    return done("error", { at: "test", why: e instanceof Error ? e.message : String(e) });
  } finally {
    if (browser) {
      await browser.stop().catch(() => {});
      open.delete(browser);
    }
    if (profileDir) dropTemp(profileDir);
  }
}

/** Do what the test says. Returns when all of it was so. */
async function follow(test: Test, session: ReflectSession, warnings: string[]): Promise<void> {
  const deadline = Date.now() + test.timeoutMs;
  const whole = () => {
    // Even if the rest went well: it went well on another page than the one that was built up.
    if (session.lost) throw new Failed({ at: "test", why: "the page stopped answering or the browser closed during the test" });
  };
  /** Where we are, on a page that is still the one it was. */
  const where = async () => {
    // This is also what finds out that a page hangs.
    const at = await session.where();
    whole();
    return at;
  };
  if (test.size) await session.resize(test.size.width, test.size.height, undefined);

  /** Dialogs no step has an answer for and errors the page did not catch: no check looks for them. */
  const tell = (events: string[] = []) => {
    for (const e of events) {
      const m = /^(?:uncaught |alert \(closed\)|(confirm|prompt) \(dismissed; [^)]*\)(.*))/s.exec(e);
      if (m) warnings.push(`page: ${m[1] ? `${m[1]} (dismissed; no \`dialog\` in its step)${m[2]}` : e}`);
    }
  };
  /** Open a page that has to be there: nothing that is missing from an error page is a finding. */
  const enter = async (url: string, at: string) => {
    const before = await where();
    const r = await session.steps([{ do: "open", text: url }], test.waitMs, deadline);
    if (r.failed) throw new Failed({ at, why: r.failed.why });
    tell(r.events);
    const now = await where();
    if (now.url.startsWith("chrome-error:")) throw new Failed({ at, why: NO_ANSWER });
    // With only another #part it may be the same document, but then its address changes,
    // if perhaps to where the page's own script went on from there.
    if (now.document === before.document && now.url === before.url && now.url !== url) throw new Failed({ at, why: "its address opened no page: it may be a download, or the page sent us back to where we were" });
    if (now.status && now.status >= 400) throw new Failed({ at, why: `the server answered ${now.status}` });
  };
  /** Take steps, all of which have to work out. `own` are those of the test, not of its setup. */
  const take = async (steps: Step[], shown: string[], label: (i: number) => string, own: boolean) => {
    if (!steps.length) return;
    const partial = session.partialReads;
    const r = await session.steps(steps, test.waitMs, deadline);
    if (r.note) warnings.push(r.note);
    const useless: { step: number; what: string }[] = [];
    for (const a of r.already ?? []) {
      const [, i, what] = /^step (\d+): (.*)$/s.exec(a)!;
      // After a goal the steps only look: what the agent did is there before them.
      if (test.goal) continue;
      // Setup may well find things as it wants them. In a test, a check that could
      // not fail is a bug that is not seen.
      if (own && !r.failed) useless.push({ step: Number(i), what: what! });
      else warnings.push(`${label(Number(i))}: already true before the step, so it proves nothing: ${what}`);
    }
    if (r.failed) {
      const { step, why, closest, fit } = r.failed;
      // An id is good for one reading, so it is no advice for a test file.
      throw new Failed({ at: label(step), step: shown[step - 1], why: fit ? why.replace("Use one id, or narrow it", "Narrow it") : why, ...(closest ? { closest } : {}), ...(fit ? { fit } : {}) });
    }
    tell(r.events);
    const last = { at: label(steps.length), step: shown.at(-1) };
    if ((await where()).url.startsWith("chrome-error:")) throw new Failed({ ...last, why: "it ended on a page that could not be loaded" });
    for (const u of r.unasked ?? []) {
      const [, i, what] = /^step (\d+): (.*)$/s.exec(u)!;
      if (own) throw new Failed({ at: label(Number(i)), step: shown[Number(i) - 1], why: `${what}: the step has a \`dialog\`, so the page should ask` });
      warnings.push(`${label(Number(i))}: ${what}`);
    }
    const [first] = useless;
    if (first) {
      throw new Failed({
        at: label(first.step),
        step: shown[first.step - 1],
        why: `this was already true before the step, so it proves nothing: ${first.what}. Check something that the step changes; what should merely still be there goes in a step of its own after it`,
      });
    }
    const counts = (s: Step) => s.gone || s.expect?.some((e) => parsePattern(e).count !== undefined);
    if (session.partialReads !== partial && steps.some(counts)) {
      throw new Failed({ ...last, why: "a frame of the page was not read, because it did not answer or the page has too many, so what should be gone or was counted may still be in it" });
    }
  };

  await enter(test.url, "start page");
  await take(test.setup, test.shown.setup, (i) => `setup step ${i} of ${test.setup.length}`, false);
  if (test.then !== undefined) await enter(test.then, "the test's own page");
  await take(test.steps, test.shown.steps, (i) => `step ${i} of ${test.steps.length}`, true);

  if (test.check) {
    if (Date.now() > deadline) throw new Failed({ at: "check", why: "time ran out before the visual check" });
    const r = await session.check(test.check.args);
    whole();
    if (r.note) warnings.push(`check: ${r.note}`);
    const issues = r.issues === "none found" ? [] : r.issues.split("\n").filter((line) => !test.check!.ignore.some((p) => ignores(p, line)));
    if (issues.length) throw new Failed({ at: "check", why: `${issues.length} visual ${issues.length === 1 ? "problem" : "problems"}`, issues });
  }
  await where(); // it may have hung since
}

/** Does an `ignore` entry mean this problem? Ids differ from run to run and take no part. */
export function ignores(pattern: string, line: string): boolean {
  const plain = line.replace(/^at [^:]*px: /, "").replace(/ (?:in )?#[a-z]+\d+/g, "");
  const esc = pattern.trim().split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
  return [plain, line].some((l) => new RegExp(`^${esc.join(".*")}$`, "s").test(l));
}

/** What there is to see when a test has failed. Never a reason for it to fail differently. */
async function evidence(session: ReflectSession, secrets: Secrets): Promise<Partial<Failure>> {
  const out: Partial<Failure> = {};
  const missing: string[] = [];
  if (session.lost) return { missing: ["the page itself: it was lost, and what is open now is not what the test saw"] };
  const get = async (what: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (e) {
      missing.push(`${what}: ${e instanceof ActionError ? e.message : "the browser could not give it"}`);
    }
  };
  const all = async () => {
    await get("console and network", async () => void (out.events = (await session.problems()).events));
    await get("address", async () => void (out.url = (await session.where()).url));
    await get("page", async () => {
      const page = (await session.snapshot()).ir;
      if (secrets.scattered(page)) return void missing.push("page: a secret is spread over its fields");
      out.page = page;
    });
    await get("screenshot", async () => {
      // A picture cannot be masked.
      if (await session.shows(secrets.values)) return void missing.push("screenshot: a secret was typed on the page or can be read there");
      out.screenshot = Buffer.from(await session.screenshot(), "base64");
    });
  };
  const late = new AbortController();
  await Promise.race([all(), sleep(EVIDENCE_MS, undefined, { signal: late.signal }).then(() => void missing.push("the rest: the page took too long"), () => {})]);
  late.abort();
  if (session.lost) return { missing: ["the page itself: it was lost after the failure"] };
  return { ...out, ...(missing.length ? { missing } : {}) };
}

/** Run them all, `workers` at a time. Tells of each as it ends; answers in the order given. */
export async function runAll(tests: Test[], secrets: Secrets, workers: number, tell: (r: Result) => void): Promise<Result[]> {
  const logins = await copyLogins(tests);
  const results: Result[] = [];
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < tests.length && !stopping; i = next++) {
      results[i] = await runTest(tests[i]!, secrets, logins);
      tell(results[i]!);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(workers, tests.length) }, worker));
  } finally {
    for (const dir of logins.values()) dropTemp(dir);
  }
  return results;
}
