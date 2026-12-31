#!/usr/bin/env node
/**
 * `ui-reflect test`: run test files in a real browser, without a model.
 * `ui-reflect eval`: let agents go for the goals in test files, and check what they did.
 *
 * Ends with 0 when every test passed, 1 when one failed, and 2 when tests could
 * not be run: a mistake in a file, nothing to run, no browser.
 */

import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ActionError, sweepStaleProfiles } from "@ui-reflect/mcp-server";
import { FileError, loadTests, type Test } from "./file.js";
import { HarnessError, prepareOut, runGoals, stopGoals, type Agent, type GoalTest } from "./goal.js";
import { writeEval } from "./goal-report.js";
import { line, prepareReport, slug, told, writeReport } from "./report.js";
import { runAll, stopAll } from "./run.js";
import { Secrets } from "./values.js";

const HELP = `Usage: ui-reflect test [files or folders]

Runs every *.ui.yaml, *.ui.yml and *.ui.json in the folders given, or in this one.

  --only <text>     only tests with this in their name
  --workers <n>     how many run at the same time, each in its own browser (default 1)
  --report <dir>    where the report goes (default ui-reflect-report)
  --junit <file>    a second copy of the JUnit file, where your CI looks for it
  --headed          show the browser
  --list            say which tests there are, and run none

Ends with 0 when all passed, 1 when one failed, 2 when tests could not be run.

Usage: ui-reflect eval [files or folders] --agent <name>=<command> --out <dir>

Gives every test with a goal to every agent, and checks what it left behind.

  --agent <n>=<c>   a name and the command that runs the agent; may be given more than once
  --out <dir>       where results go; the same command goes on where it stopped
  --trials <n>      how often each agent tries each goal (default: what the file says, or 1)
  --lanes <n>       how many at the same time; each has its number in UIR_LANE (default 1)
  --only <text>     only goals with this in their name; may be given more than once

Ends with 0 when all trials ran, whatever came of them, and 2 when they could not be run.`;

/** The command cannot be carried out as it was given. */
class UsageError extends Error {}

const TEST_FILE = /\.ui\.(ya?ml|json)$/;

function find(path: string): string[] {
  let info;
  try {
    info = statSync(path);
  } catch {
    throw new UsageError(`${path}: no such file or folder`);
  }
  if (!info.isDirectory()) return [path];
  const inside = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .flatMap((f) => (f.isDirectory() ? (/^(\.|node_modules$|dist$)/.test(f.name) ? [] : inside(join(dir, f.name))) : TEST_FILE.test(f.name) ? [join(dir, f.name)] : []));
  const found = inside(path);
  if (!found.length) throw new UsageError(`${path}: no *.ui.yaml, *.ui.yml or *.ui.json in it`);
  return found;
}

function load(paths: string[], secrets: Secrets, env: NodeJS.ProcessEnv = process.env): Test[] {
  const files = new Set(paths.flatMap(find).map((f) => relative(process.cwd(), resolve(f))));
  const problems: string[] = [];
  const tests = [...files].flatMap((f) => {
    try {
      return loadTests(f, env, secrets);
    } catch (e) {
      if (!(e instanceof FileError)) throw e;
      problems.push(...e.problems);
      return [];
    }
  });
  if (problems.length) throw new FileError(problems);
  return tests;
}

/** Close everything before leaving on a signal. */
function onSignal(stop: () => Promise<void>, says: string): () => boolean {
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"] as const) {
    process.on(signal, () => {
      if (stopping) process.exit(130);
      stopping = true;
      console.error(says);
      setTimeout(() => process.exit(130), 6000).unref();
      void stop().finally(() => process.exit(130));
    });
  }
  return () => stopping;
}

async function evaluate(args: string[]): Promise<number> {
  const { values: o, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { agent: { type: "string", multiple: true }, out: { type: "string" }, trials: { type: "string" }, lanes: { type: "string", default: "1" }, only: { type: "string", multiple: true }, help: { type: "boolean", short: "h" } },
  });
  if (o.help) return console.log(HELP), 0;
  const agents = (o.agent ?? []).map((a): Agent => {
    const m = /^([\w.-]+)=(.+)$/s.exec(a);
    if (!m) throw new UsageError(`--agent takes a name and a command, such as --agent mine="node agent.mjs", not ${a}`);
    return { name: m[1]!, command: m[2]! };
  });
  if (!agents.length) throw new UsageError("--agent is missing: the command that runs the agent");
  if (new Set(agents.map((a) => slug(a.name))).size < agents.length) throw new UsageError("two agents have the same name");
  if (!o.out) throw new UsageError("--out is missing: the folder for the results");
  if (o.trials !== undefined && !/^[1-9]\d?$/.test(o.trials)) throw new UsageError("--trials takes a number from 1 to 99");
  if (!/^[1-9]\d?$/.test(o.lanes)) throw new UsageError("--lanes takes a number from 1 to 99");
  const secrets = new Secrets();
  // Names and what agents print may hold a secret, or something that a terminal or a CI obeys. Again
  // after the line breaks are gone, as a secret may have had one in it.
  const plain = (s: string) => secrets.mask(line(secrets.mask(s)));
  const want = (o.only ?? [""]).map((x) => x.toLowerCase());
  // Each lane reads the files with its own number, so that addresses can differ.
  const lanes = Array.from({ length: Number(o.lanes) }, (_, i) =>
    load(positionals.length ? positionals : ["."], secrets, { ...process.env, UIR_LANE: String(i + 1) }).filter((t): t is GoalTest => !!t.goal && want.some((w) => t.name.toLowerCase().includes(w))),
  );
  const tests = lanes[0]!;
  if (!tests.length) throw new UsageError(o.only ? `no goal has "${o.only.join('" or "')}" in its name` : "none of these tests has a goal");
  // Results are kept in a folder named after each.
  if (new Set(tests.map((t) => slug(secrets.mask(t.name)))).size < tests.length) throw new UsageError("two goals have the same name, or names that start with the same 50 letters");
  const shared = lanes[1] && tests.find((t, i) => t.url === lanes[1]![i]!.url && t.then === lanes[1]![i]!.then);
  const note = shared && `"${shared.name}" has the same address on every lane, so agents may change the app under each other: put \${env.UIR_LANE} in the url`;
  if (note) console.error(plain(note));
  const kept = tests.filter((t) => !t.goal.reset);
  if (kept.length) console.error(plain(`no reset for "${kept[0]!.name}"${kept.length > 1 ? ` and ${kept.length - 1} more` : ""}: each trial starts with what the one before left, and with what our own look at the page changed`));
  prepareOut(o.out);
  sweepStaleProfiles();
  const stopping = onSignal(async () => void (await Promise.all([stopGoals(), stopAll()])), "stopping; finished trials are kept");
  try {
    const trials = await runGoals(lanes, agents, o.trials === undefined ? undefined : Number(o.trials), o.out, secrets, (t, left) => {
      // Masked before it is cut: half a secret is not known for one.
      const why = secrets.mask(Object.entries(t.parts).flatMap(([k, p]) => (p.ok ? [] : [`${k}: ${p.why}`])).join("; ")).slice(0, 300);
      console.log(plain(`${t.passed ? "✓" : "✗"} ${t.agent} › ${t.test} ${t.n} (${(t.agentMs / 1000).toFixed(0)} s, ${left} waiting)${why ? ` ${why}` : ""}`));
    });
    console.log(`\n${writeEval(o.out, trials, agents, tests, secrets, note)}\n  ${join(o.out, "eval.md")}`);
    return 0;
  } catch (e) {
    if (stopping()) return new Promise<number>(() => {});
    // It quotes what agents and scripts print.
    if (e instanceof HarnessError || e instanceof ActionError) throw new HarnessError(plain(e.message));
    throw e;
  }
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h" || command === "help") return console.log(HELP), 0;
  if (command === "eval") return evaluate(args);
  if (command !== "test") throw new UsageError(command === undefined ? HELP : `unknown command ${command}\n\n${HELP}`);
  const { values: o, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      only: { type: "string" },
      workers: { type: "string", default: "1" },
      report: { type: "string", default: "ui-reflect-report" },
      junit: { type: "string" },
      headed: { type: "boolean" },
      list: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (o.help) return console.log(HELP), 0;
  if (!/^[1-9]\d?$/.test(o.workers)) throw new UsageError("--workers takes a number from 1 to 99");
  const secrets = new Secrets();
  const all = load(positionals.length ? positionals : ["."], secrets);
  let tests = all.filter((t) => !t.goal);
  if (!tests.length) throw new UsageError("all of these tests have a goal, which takes an agent: run them with ui-reflect eval");
  if (tests.length < all.length) console.error(`${all.length - tests.length} left out: a goal takes an agent, so run them with ui-reflect eval`);
  if (o.only !== undefined) {
    const want = o.only.toLowerCase();
    tests = tests.filter((t) => t.name.toLowerCase().includes(want));
    if (!tests.length) throw new UsageError(`no test has "${o.only}" in its name`);
  }
  if (o.list) {
    for (const t of tests) console.log(secrets.mask(`${t.file}:${t.line} › ${t.name}`));
    return 0;
  }
  if (o.headed) process.env.UIR_HEADLESS = "0";
  prepareReport(o.report, o.junit);
  sweepStaleProfiles();

  const stopping = onSignal(stopAll, "stopping; there will be no report");
  const startedAt = new Date();
  const started = Date.now();
  const results = await runAll(tests, secrets, Number(o.workers), (r) => {
    if (!stopping()) console.log(told(r, secrets));
  });
  // The signal decides how this ends, not the tests it broke off.
  if (stopping()) return new Promise<number>(() => {});
  const ms = Date.now() - started;
  const { folders } = writeReport(o.report, results, secrets, startedAt, ms, o.junit);
  const count = (s: string) => results.filter((r) => r.status === s).length;
  const sum = [[count("passed"), "passed"], [count("failed"), "failed"], [count("error"), "could not be run"]] as const;
  console.log(`\n${sum.filter(([n], i) => n || !i).map(([n, what]) => `${n} ${what}`).join(", ")} in ${(ms / 1000).toFixed(1)} s`);
  for (const folder of folders.values()) console.log(`  ${join(o.report, folder, "failure.md")}`);
  return count("error") ? 2 : count("failed") ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    const plain = e instanceof UsageError || e instanceof FileError || e instanceof ActionError || e instanceof HarnessError || (e as { code?: string })?.code?.startsWith("ERR_PARSE_ARGS");
    console.error(plain ? (e as Error).message : e);
    process.exit(2);
  },
);
