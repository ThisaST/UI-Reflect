/**
 * Goals: an agent of any kind gets the words, and what it leaves behind is then
 * checked without a model, in a browser of our own. The agent is a command, so it
 * may use any model and any browser tool.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { ActionError } from "@ui-reflect/mcp-server";
import type { Goal, Test } from "./file.js";
import { slug } from "./report.js";
import { copyLogins, NO_ANSWER, runTest } from "./run.js";
import { Secrets } from "./values.js";

export type GoalTest = Test & { goal: Goal };
export interface Agent {
  name: string;
  command: string;
}

export interface Part {
  ok: boolean;
  why?: string;
}

export interface Trial {
  format: 1;
  /** Changes with the test and with the agent's command: other results do not belong with these. */
  key: string;
  agent: string;
  test: string;
  n: number;
  passed: boolean;
  /** The page, the `verify` command and the answer, each looked at whatever the others say. */
  parts: { page?: Part; verify?: Part; answer?: Part; time?: Part };
  /** Parts that were already so before the agent began, and so say nothing about it. */
  before: string[];
  /** The page fails just as it did before the agent began: nothing was done, or the check cannot be met. */
  asBefore?: true;
  answer?: string;
  agentMs: number;
  /** What the agent says about itself in result.json: usd, turns and so on. */
  said?: Record<string, unknown>;
}

/** The run cannot go on, which says nothing about any agent. */
export class HarnessError extends Error {}

const running = new Set<ChildProcess>();
let stopping = false;

function kill(p: ChildProcess, signal: NodeJS.Signals): void {
  try {
    // An agent has a browser and servers of its own under it.
    if (process.platform === "win32") p.kill(signal);
    else process.kill(-p.pid!, signal);
  } catch {
    // all gone
  }
}
/** Is anything left of it, or of what it started? */
function alive(p: ChildProcess): boolean {
  try {
    return process.platform !== "win32" && process.kill(-p.pid!, 0);
  } catch {
    return false;
  }
}
/** By a signal. A shell that waited for the command says so with 128 and the number of the signal. */
const killed = (code: number | null) => code === null || (code > 128 && code <= 192);
process.on("exit", () => running.forEach((p) => kill(p, "SIGKILL")));

/** End every agent, with a moment to close its browser. */
export async function stopGoals(): Promise<void> {
  stopping = true;
  for (const p of running) kill(p, "SIGTERM");
  for (let i = 0; i < 50 && running.size; i++) await sleep(100);
}

/** The end of what a program prints: at least its last million characters, if there are as many. */
export class Printed {
  /** As it is, so only to look something up in. */
  text = "";
  constructor(
    private readonly secrets: Secrets,
    private readonly most = 1_000_000,
  ) {}

  add(more: string): void {
    this.text += more;
    if (this.text.length <= 2 * this.most) return;
    this.text = this.text.replace(STYLES, "");
    if (this.text.length > this.most) this.text = this.text.slice(this.secrets.around(this.text, this.text.length - this.most)[1]);
  }

  /** To be written or shown. Masked as a whole, and without colours, which may stand within a secret. */
  get shown(): string {
    return this.secrets.mask(this.text.replace(STYLES, ""));
  }
}

async function shell(command: string, cwd: string, env: Record<string, string>, timeoutMs: number, secrets: Secrets) {
  const started = Date.now();
  const p = spawn(command, { shell: true, cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
  running.add(p);
  const out = new Printed(secrets), err = new Printed(secrets);
  let timedOut = false;
  p.stdout.setEncoding("utf8").on("data", (d: string) => out.add(d));
  p.stderr.setEncoding("utf8").on("data", (d: string) => err.add(d));
  const closed = new Promise<void>((r) => p.once("close", () => r()));
  const ended = new Promise<number | null>((r) => {
    p.once("exit", (code) => r(code));
    p.once("error", () => r(127));
  });
  const timer = setTimeout(() => {
    timedOut = true;
    kill(p, "SIGTERM");
    setTimeout(() => kill(p, "SIGKILL"), 5000).unref();
  }, timeoutMs);
  const code = await ended;
  const ms = Date.now() - started; // what comes now is our time, not the agent's
  clearTimeout(timer);
  // Something it left running may hold on to its output.
  await Promise.race([closed, sleep(2000)]);
  // Such as the server of a browser tool, which then closes its browser and takes its folders away.
  kill(p, "SIGTERM");
  for (let i = 0; i < 20 && alive(p); i++) await sleep(100);
  kill(p, "SIGKILL");
  running.delete(p);
  return { code, out, err, timedOut, ms };
}

/**
 * How what was printed begins and ends: some languages say first what went wrong and then
 * where, others the other way round.
 */
const brief = (p: Printed) => p.shown.trim().replace(/^([^]{400})[^]+([^]{400})$/, "$1 … $2");

/** What every agent is told, so that none is told more than another. */
export const promptFor = (test: GoalTest) => `Use the browser to do a task in the web app at ${test.then ?? test.url}

Task: ${test.goal.text}

Do only what the task says. If it cannot be done as it is described, change nothing and say so. When you are finished and have seen that it worked, end with one line that starts with "ANSWER:" and gives the answer to the question, or "ANSWER: done", or "ANSWER: could not" and the reason.`;

/** Colours, links and character sets of a terminal. What is never closed is left as it is. */
const STYLES = /\x1b(?:\[[\d;:?]*[@-~]|\][^\x07\x1b\r\n]*(?:\x07|\x1b\\)|[()]\w)/g;

/**
 * The text as its lines are read for the answer: a secret with several lines is on one, or its
 * first would be the answer, and an ANSWER: within a secret is none. A secret of one line may
 * only look as if it went on in the next, such as a short number. As long as it was, so that
 * places in it stay the same.
 */
const toRead = (text: string, secrets: Secrets) =>
  secrets.replace(text, (found, _, value) => {
    const s = /[\r\n]/.test(value.trim()) ? found.replace(/[\r\n]/g, " ") : found;
    return /ANSWER[*_`]*:[^]*[\p{L}\p{N}]/iu.test(s) ? s.replace(/[^\s.!?]/g, "x") : s;
  });

/**
 * What the last ANSWER: says that starts a line or a sentence, up to the end of its
 * line: after it may come a table with any number in it. If it says nothing there, the
 * next line that does. Line by line, as an agent may print anything, and a lot of it.
 * `shown` is for people, with secrets masked.
 */
export function answerIn(out: string, secrets = new Secrets()): { is: string; shown: string } | undefined {
  const text = out.replace(STYLES, "");
  const cut = (from: number, to: number) => text.slice(from, to).trim();
  let after: readonly [number, number] = [0, 0], end = text.length;
  for (const line of toRead(text, secrets).split(/[\r\n]/).reverse()) {
    const m = /(?:^[^\p{L}\p{N}]*|[.!?][*_`]{0,3} {1,3}[^\p{L}\p{N}]{0,20})ANSWER[*_`]*:[*_`]*([^]*)$/iu.exec(line);
    const here = [end - (m ? m[1]! : line).length, end] as const, says = cut(...here) !== "";
    if (m) {
      const [from, to] = says ? here : after;
      // A secret may go on in the next line, or begin with a * that is taken for one of "**ANSWER:**".
      // One that was cut short is only known by its "…".
      const end = secrets.around(text, to)[1];
      return { is: cut(from, to), shown: secrets.mask(cut(secrets.around(text, from)[0], text[end] === "…" ? end + 1 : end)) };
    }
    if (says) after = here;
    end -= line.length + 1;
  }
  return undefined;
}

/** Is this in the answer as whole words or numbers? "17" is not in "117" or "17.5". */
export function answers(answer: string, want: string): boolean {
  const plain = (s: string) => s.normalize("NFKC").replace(/[*_`]/g, "").replace(/\s+/g, " ").toLowerCase();
  const esc = plain(want).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}]|\\p{N}[.,])${esc}(?![\\p{L}\\p{N}]|[.,]\\p{N})`, "u").test(plain(answer));
}

const VERIFY_MS = 60_000;

/** Is there a server at all? An error page or a certificate of its own making comes from one too. */
const serves = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "manual" }).then(
    (r) => (void r.body?.cancel(), true),
    (e: { cause?: { code?: string } }) => /CERT|SIGN|TLS|SSL/.test(e.cause?.code ?? ""),
  );

async function command(what: "reset" | "verify", when: "before" | "after", test: GoalTest, env: Record<string, string>, secrets: Secrets): Promise<Part> {
  const line = test.goal[what]!;
  const once = () => shell(line, test.dir, env, VERIFY_MS, secrets);
  // A script that crashes also ends with 1, but says nothing on its standard output.
  const crashed = ({ code, out, timedOut }: Awaited<ReturnType<typeof once>>) => !timedOut && !!code && !killed(code) && (code !== 1 || !out.shown.trim());
  let r = await once();
  if (when === "after" && crashed(r) && !stopping) r = await once();
  const says = r.err.text.trim() ? `: ${brief(r.err)}` : "";
  const broken = (why: string) => new HarnessError(`${test.name}: ${what} (${line}) ${why}${says}`);
  if (r.timedOut) throw broken(`did not end within ${VERIFY_MS / 1000} s`);
  if (killed(r.code)) throw broken("was killed");
  if (what === "reset" && r.code) throw broken(`ended with ${r.code}`);
  if (what === "verify" && crashed(r)) {
    const why = `ended with ${r.code} and gave no reason on its standard output, so it seems to have crashed`;
    // It worked before the agent began: what it reads is gone or broken since then.
    if (when === "after" && !(await serves(env.UIR_URL!))) throw broken(`${why}, and nothing answers at ${env.UIR_URL}`);
    if (when === "after") return { ok: false, why: `it worked before the agent began, but now it ${why}${says}` };
    throw broken(why);
  }
  return { ok: !r.code, ...(r.code ? { why: brief(r.out) } : {}) };
}

type Look = { page?: Part; verify?: Part; seen?: string };

/** The state of the app, looked at from outside. */
async function look(when: "before" | "after", test: GoalTest, env: Record<string, string>, secrets: Secrets, logins: ReadonlyMap<string, string>): Promise<Look> {
  const out: Look = {};
  if (test.steps.length || test.check) {
    let r = await runTest(test, secrets, logins);
    // A browser of ours that did not start or was closed must not count against the agent. No other
    // failure gets a second look, since the first one may have changed what is there to see.
    if (!stopping && (r.status === "error" || r.lost)) r = await runTest(test, secrets, logins);
    const f = r.failure;
    if (r.status === "error") throw new HarnessError(`${test.name}: the page could not be looked at: ${f?.why}`);
    // It was fine before the agent began, so after it this is what the agent has done to it. But not
    // when there is no server: that may have ended by itself, and no other trial could go on.
    if (f && (when === "before" || f.why === NO_ANSWER) && /^(setup|start page|the test's own page)/.test(f.at)) throw new HarnessError(`${test.name}: ${f.at}: ${f.why}`);
    out.page = { ok: r.status === "passed", ...(f ? { why: `${f.at}${f.step ? ` (${f.step})` : ""}: ${f.why}${f.closest?.length ? `; closest: ${f.closest.slice(0, 3).join(" | ")}` : ""}` } : {}) };
    out.seen = f?.page;
  }
  if (test.goal.verify) out.verify = await command("verify", when, test, env, secrets);
  return out;
}

const SCRIPT = /^\.([cm]?[jt]sx?|py|rb|pl|php|sh|bash|zsh|fish|ps1|bat|cmd)$/i;

/**
 * The scripts a command names, with what is in them. Not what those import, and no
 * other files: they may be the app's data or a log, which change with every trial.
 */
const scripts = (line: string, dir: string) =>
  line.replace(/>+\s*\S+/g, " ").split(/[\s"'`;|&()<>=]+/).flatMap((word) => {
    const file = resolve(dir, word);
    const is = word ? statSync(file, { throwIfNoEntry: false }) : undefined;
    if (!is?.isFile() || !(SCRIPT.test(extname(file)) || (!extname(file) && is.mode & 0o111))) return [];
    return [[word, createHash("sha256").update(readFileSync(file)).digest("hex")]];
  });

/** `test` as the first lane has it, so that the lanes agree. */
export const keyOf = (test: GoalTest, agent: Agent) => {
  const { file: _, line: _l, dir, goal, ...rest } = test;
  const { trials: _t, ...asked } = goal;
  const parts = [rest, asked, promptFor(test), agent.command, scripts(agent.command, process.cwd()), scripts(goal.verify ?? "", dir), scripts(goal.reset ?? "", dir)];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
};

/** Names are part of a path, which is printed and is seen by others. */
const folderOf = (out: string, agent: Agent, test: Test, n: number, secrets: Secrets) => join(out, "trials", slug(secrets.mask(agent.name)), `${slug(secrets.mask(test.name))}-${n}`);

export function readTrial(out: string, agent: Agent, test: GoalTest, n: number, secrets: Secrets): Trial | undefined {
  const file = join(folderOf(out, agent, test, n, secrets), "trial.json");
  if (!existsSync(file)) return undefined;
  const t = JSON.parse(readFileSync(file, "utf8")) as Trial;
  if (t.key !== keyOf(test, agent)) throw new ActionError(`${file} is of another version of this test, its scripts or the agent; give --out a new folder`);
  // They are masked in the file.
  return { ...t, agent: agent.name, test: test.name };
}

async function trial(test: GoalTest, key: string, keyNow: () => string, agent: Agent, n: number, lane: number, out: string, secrets: Secrets, logins: ReadonlyMap<string, string>): Promise<Trial> {
  const dir = resolve(folderOf(out, agent, test, n, secrets));
  rmSync(dir, { recursive: true, force: true }); // of a trial that was broken off
  mkdirSync(dir, { recursive: true });
  const env = { UIR_LANE: String(lane), UIR_TEST: test.name, UIR_URL: test.then ?? test.url };
  if (test.goal.reset) await command("reset", "before", test, env, secrets);
  const was = await look("before", test, { ...env, UIR_ANSWER: "" }, secrets, logins);
  const before = (["page", "verify"] as const).filter((p) => was[p]?.ok);
  if (!test.goal.answer.length && !(was.page && !was.page.ok) && !(was.verify && !was.verify.ok)) {
    throw new HarnessError(`${test.name}: the goal was reached before the agent began, so it would prove nothing. Check something that the agent has to change, or see whether reset works`);
  }
  // Looking may do something as well: open a message, say, and it is read.
  if (test.goal.reset) await command("reset", "before", test, env, secrets);
  if (stopping) throw new HarnessError("stopped");

  const run = await shell(agent.command, process.cwd(), { ...env, UIR_GOAL: test.goal.text, UIR_PROMPT: promptFor(test), UIR_RUN_DIR: dir }, test.goal.agentMs, secrets);
  writeFileSync(join(dir, "output.txt"), run.out.shown);
  if (stopping) throw new HarnessError("stopped");
  // No login, no network, a limit reached: nothing the agent did in the app.
  if (run.code !== 0 && !run.timedOut) throw new HarnessError(`the agent ${agent.name} ${killed(run.code) ? "was killed" : `ended with ${run.code}`} at "${test.name}": ${brief(run.err) || brief(run.out)}`);

  const answer = answerIn(run.out.text, secrets);
  const { seen, ...is } = await look("after", test, { ...env, UIR_ANSWER: answer?.is ?? "" }, secrets, logins);
  // The look may have been cut short, and what it says is then worth nothing.
  if (stopping) throw new HarnessError("stopped");
  if (seen) writeFileSync(join(dir, "page.txt"), secrets.mask(seen));
  const parts: Trial["parts"] = { ...is };
  if (run.timedOut) parts.time = { ok: false, why: `it was not finished after ${test.goal.agentMs / 1000} s` };
  if (test.goal.answer.length) {
    const lacks = test.goal.answer.filter((a) => !answers(answer?.is ?? "", a));
    parts.answer = lacks.length ? { ok: false, why: answer === undefined ? "it gave no ANSWER line" : `not in the answer: ${lacks.join(", ")}` } : { ok: true };
  }
  let said: Trial["said"];
  try {
    said = JSON.parse(readFileSync(join(dir, "result.json"), "utf8")) as Record<string, unknown>;
  } catch {
    // It need not say anything.
  }
  if (keyNow() !== key) throw new HarnessError(`${test.name}: a script that this test or the agent ${agent.name} uses was changed during the run, so its trials would not be alike; give --out a new folder`);
  const result: Trial = {
    format: 1,
    key,
    agent: agent.name,
    test: test.name,
    n,
    passed: Object.values(parts).every((p) => p.ok),
    parts,
    before,
    ...(was.page?.why !== undefined && was.page.why === is.page?.why ? { asBefore: true as const } : {}),
    ...(answer === undefined ? {} : { answer: answer.shown }),
    agentMs: run.ms,
    ...(said ? { said } : {}),
  };
  writeFileSync(join(dir, "trial.json"), `${JSON.stringify(secrets.maskAll(result), null, 2)}\n`);
  return result;
}

const MARKER = "ui-reflect-eval.txt";

/** A new folder, or one of a run that this one goes on with. */
export function prepareOut(dir: string): void {
  const inside = existsSync(dir) ? readdirSync(dir).filter((f) => f !== ".DS_Store") : [];
  if (inside.length && !inside.includes(MARKER)) throw new ActionError(`${dir} has other files in it; give --out a new or empty folder`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, MARKER), "Results of ui-reflect eval. The same command goes on where it stopped.\n");
}

/**
 * Every test with every agent, `trials` times. `lanes` holds the same tests once
 * for each copy of the app, since agents change what is in it. Trials that are
 * done already are kept. The first thing that goes wrong with the run itself ends it.
 */
export async function runGoals(lanes: GoalTest[][], agents: Agent[], trials: number | undefined, out: string, secrets: Secrets, tell: (t: Trial, left: number) => void): Promise<Trial[]> {
  const all: { i: number; agent: Agent; n: number }[] = [];
  const most = Math.max(...lanes[0]!.map((t) => trials ?? t.goal.trials));
  for (let n = 1; n <= most; n++) {
    lanes[0]!.forEach((t, i) => {
      if (n > (trials ?? t.goal.trials)) return;
      // Each agent goes first as often as the others.
      for (let a = 0; a < agents.length; a++) all.push({ i, agent: agents[(a + i + n) % agents.length]!, n });
    });
  }
  const done: Trial[] = [];
  const queue = all.filter(({ i, agent, n }) => {
    const t = readTrial(out, agent, lanes[0]![i]!, n, secrets);
    if (t) done.push(t);
    return !t;
  });
  // As they are now. A script may be edited while this runs.
  const keys = new Map(queue.map((q) => [q, keyOf(lanes[0]![q.i]!, q.agent)]));
  const logins = await copyLogins(lanes.flat());
  let broken: unknown;
  await Promise.all(
    lanes.map(async (tests, lane) => {
      while (!broken && !stopping && queue.length) {
        const q = queue.shift()!;
        try {
          const t = await trial(tests[q.i]!, keys.get(q)!, () => keyOf(lanes[0]![q.i]!, q.agent), q.agent, q.n, lane + 1, out, secrets, logins);
          done.push(t);
          tell(t, queue.length);
        } catch (e) {
          broken ??= e;
        }
      }
    }),
  );
  if (broken) throw broken;
  return done;
}
