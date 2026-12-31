#!/usr/bin/env node
/**
 * `ui-reflect test`: run test files in a real browser, without a model.
 *
 * Ends with 0 when every test passed, 1 when one failed, and 2 when tests could
 * not be run: a mistake in a file, nothing to run, no browser.
 */

import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ActionError, sweepStaleProfiles } from "@ui-reflect/mcp-server";
import { FileError, loadTests, type Test } from "./file.js";
import { prepareReport, told, writeReport } from "./report.js";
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

Ends with 0 when all passed, 1 when one failed, 2 when tests could not be run.`;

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

function load(paths: string[], secrets: Secrets): Test[] {
  const files = new Set(paths.flatMap(find).map((f) => relative(process.cwd(), resolve(f))));
  const problems: string[] = [];
  const tests = [...files].flatMap((f) => {
    try {
      return loadTests(f, process.env, secrets);
    } catch (e) {
      if (!(e instanceof FileError)) throw e;
      problems.push(...e.problems);
      return [];
    }
  });
  if (problems.length) throw new FileError(problems);
  return tests;
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h" || command === "help") return console.log(HELP), 0;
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
  let tests = load(positionals.length ? positionals : ["."], secrets);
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

  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      if (stopping) process.exit(130);
      stopping = true;
      console.error("stopping; there will be no report");
      setTimeout(() => process.exit(130), 6000).unref();
      void stopAll().finally(() => process.exit(130));
    });
  }

  const startedAt = new Date();
  const started = Date.now();
  const results = await runAll(tests, secrets, Number(o.workers), (r) => {
    if (!stopping) console.log(told(r, secrets));
  });
  // The signal decides how this ends, not the tests it broke off.
  if (stopping) return new Promise<number>(() => {});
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
    const plain = e instanceof UsageError || e instanceof FileError || e instanceof ActionError || (e as { code?: string })?.code?.startsWith("ERR_PARSE_ARGS");
    console.error(plain ? (e as Error).message : e);
    process.exit(2);
  },
);
