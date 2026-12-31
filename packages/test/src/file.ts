/**
 * Test files: what may be in one, and turning it into tests that are ready to
 * run. Everything that can be known to be wrong without a browser is found here,
 * so that no test runs when one of them could not have worked.
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ActionError, checkStep, parsePattern, STEP_ACTIONS, type CheckArgs, type Step } from "@ui-reflect/mcp-server";
import { isAlias, isCollection, isScalar, LineCounter, parseDocument, visit, type Document } from "yaml";
import { z } from "zod";
import { fill, ValueError, type Secrets, type Sources } from "./values.js";

export interface Test {
  /** As it was given, for messages. */
  file: string;
  line: number;
  name: string;
  /** Opened first, in a new browser. */
  url: string;
  setup: Step[];
  /** Opened after setup, when the test has a page of its own. */
  then?: string;
  steps: Step[];
  /** Each step as the file has it, with no secret filled in. */
  shown: { setup: string[]; steps: string[] };
  check?: { args: CheckArgs; ignore: string[] };
  size?: { width: number; height?: number };
  /** Folder with saved logins. */
  login?: string;
  /** Files to upload have to be in here. */
  dir: string;
  waitMs: number;
  timeoutMs: number;
  /** For an agent to reach. The steps then only look at what it left behind. */
  goal?: Goal;
}

export interface Goal {
  text: string;
  /** Words that have to be in what the agent answers. */
  answer: string[];
  /** Commands, for the shell, run in the folder of the test file. */
  reset?: string;
  verify?: string;
  trials: number;
  /** The longest an agent may take. */
  agentMs: number;
}

/** Every value is read as text, so that a postcode 01234 or a "no" stays what was written. */
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const int = (min: number, max: number) =>
  z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, `should be a whole number from ${min} to ${max}`).transform(Number);
const list = <T extends z.ZodTypeAny>(item: T) => z.preprocess((v) => (typeof v === "string" ? [v] : v), z.array(item).min(1));
const text = z.string().min(1, "is empty");

const STEP = z
  .object({
    do: z.enum(STEP_ACTIONS).optional(),
    on: text.optional(),
    text: z.string().optional(),
    to: text.optional(),
    files: list(text).optional(),
    dialog: z.string().optional(),
    expect: list(text).optional(),
    gone: list(text).optional(),
    url: text.optional(),
  })
  .strict();

const CHECK = z
  .object({
    mobile: bool.optional(),
    widths: list(int(200, 4000)).refine((w) => w.length <= 6, "at most 6 widths").optional(),
    touchTarget: int(24, 100).optional(),
    ignore: list(text).optional(),
  })
  .strict();

const SHARED = {
  url: text.optional(),
  login: text.optional(),
  size: z.string().regex(/^\d{3,4}(x\d{3,4})?$/, "should be a width, or width and height such as 390x844").optional(),
  check: z.preprocess((v) => (v === "true" ? {} : v), z.union([z.literal("false"), CHECK])).optional(),
};

/** What only a test with a goal may have. */
const GOAL = {
  answer: list(text.refine((v) => v.trim(), "is empty, so any answer would do")).optional(),
  reset: text.optional(),
  verify: text.optional(),
  expect: list(text).optional(),
  gone: list(text).optional(),
};

const FILE = z
  .object({
    ...SHARED,
    vars: z.record(z.string().regex(/^[A-Za-z_]\w*$/, "a name has only letters, digits and _"), z.string()).optional(),
    waitMs: int(0, 30_000).optional(),
    timeoutMs: int(1000, 3_600_000).optional(),
    setup: z.array(STEP).optional(),
    reset: text.optional(),
    trials: int(1, 100).optional(),
    agentMs: int(1000, 3_600_000).optional(),
    tests: z.array(z.object({ name: text, ...SHARED, steps: z.array(STEP).optional(), goal: text.optional(), ...GOAL }).strict()).min(1, "has no tests"),
  })
  .strict();

type RawStep = z.infer<typeof STEP>;
type Path = (string | number)[];

/** What is wrong with a test file, one line each: `file:line: where: what`. */
export class FileError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join("\n"));
  }
}

const place = (path: Path) => path.reduce<string>((a, p) => (typeof p === "number" ? `${a}[${p + 1}]` : a ? `${a}.${p}` : p), "");

/** Zod's words, where they would puzzle someone who wrote YAML. */
function explain(issue: z.ZodIssue): string {
  if (issue.code === "unrecognized_keys") {
    const known = issue.keys.some((k) => k in FILE.shape);
    return `unknown setting ${issue.keys.join(", ")}${known && issue.path.length ? " here; it goes at the top of the file, for all its tests" : ""}`;
  }
  if (issue.code === "invalid_union") {
    const inner = issue.unionErrors.flatMap((e) => e.issues).find((i) => i.code !== "invalid_literal");
    if (inner) return `${inner.path.length > issue.path.length ? `${place(inner.path.slice(issue.path.length))}: ` : ""}${explain(inner)}`;
  }
  if (issue.code === "invalid_type") {
    if (issue.received === "undefined") return "is missing";
    if (issue.expected === "string") return `should be a text. If it has ": " in it, or starts with * or [, put the whole of it in single quotes: 'inp "Email": ada@example.com'`;
    return `should be ${issue.expected === "array" ? "a list" : `an ${issue.expected}`.replace("an object", "settings, each on a line of its own")}`;
  }
  if (issue.code === "invalid_enum_value") return `should be one of ${issue.options.join(", ")}`;
  return issue.message;
}

const PATTERNS = ["on", "to", "expect", "gone"] as const;

export function loadTests(file: string, env: Sources["env"], secrets: Secrets): Test[] {
  const problems: string[] = [];
  const lines = new LineCounter();
  let doc: Document.Parsed;
  let source: string;
  try {
    source = readFileSync(file, "utf8");
    doc = parseDocument(source, { schema: "failsafe", lineCounter: lines, prettyErrors: false });
  } catch (e) {
    throw new FileError([`${file}: cannot be read (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})`]);
  }
  /** The line of the innermost thing on this path that is there. */
  const lineOf = (path: Path): number => {
    for (let n = path.length; n > 0; n--) {
      const node = doc.getIn(path.slice(0, n), true) as { range?: [number, number, number] } | undefined;
      if (node?.range) return lines.linePos(node.range[0]).line;
    }
    return 1;
  };
  const wrong = (path: Path, what: string) => void problems.push(`${file}:${lineOf(path)}: ${path.length ? `${place(path)}: ` : ""}${what}`);

  // One slip makes YAML misread all that follows, so only the first says anything.
  const [slip] = doc.errors;
  if (slip) {
    const hint = /alias/i.test(slip.message)
      ? "; a text that starts with * has to be in single quotes"
      : /nested mapping/i.test(slip.message)
        ? `; a text with ": " in it has to be in single quotes: 'inp "Email": ada@example.com'`
        : /flow|double-quoted/i.test(slip.message)
          ? "; between [ ] or { }, a text with any of , [ ] { } in it, as in ${NAME}, has to be in single quotes"
          : "";
    problems.push(`${file}:${lines.linePos(slip.pos[0]).line}: ${slip.message}${hint}`);
  }
  // A tag is dropped with no more than a warning: "!Error" would check for nothing.
  for (const w of slip ? [] : doc.warnings) problems.push(`${file}:${lines.linePos(w.pos[0]).line}: ${w.message}; a text that starts with ! has to be in single quotes`);
  const aliases = new Set<string>();
  visit(doc, { Alias: (_, node) => void aliases.add(node.source) });
  // "Order #12" without quotes is "Order" and a comment. A check must not get weaker unseen.
  visit(doc, (_, node, path) => {
    if ((isScalar(node) || isCollection(node)) && node.anchor && !aliases.has(node.anchor)) {
      problems.push(`${file}:${lines.linePos(node.range?.[0] ?? 0).line}: &${node.anchor} is an anchor that nothing uses, so it is not part of the text; a text that starts with & has to be in single quotes`);
    }
    if (!(isAlias(node) || (isScalar(node) && node.type === "PLAIN")) || !node.range) return;
    const nothing = isScalar(node) && !node.source;
    if (!(nothing ? /^[ \t]*#/ : /^[ \t]+#/).test(source.slice(node.range[1]))) return;
    const within = path.map((p) => (typeof p === "object" && p && "key" in p && isScalar(p.key) ? String(p.key.value) : ""));
    if (within.some((k) => ["setup", "steps", "vars", "ignore", "goal", ...Object.keys(GOAL)].includes(k))) {
      problems.push(`${file}:${lines.linePos(node.range[0]).line}: # starts a comment here, so what follows is not part of the text; put the text in single quotes, or the comment on a line of its own`);
    }
  });
  if (problems.length) throw new FileError(problems);
  let raw: unknown;
  try {
    raw = doc.toJS();
  } catch (e) {
    // An alias to nothing is only noticed here.
    throw new FileError([`${file}: ${(e as Error).message}; a text that starts with * has to be in single quotes`]);
  }
  const read = FILE.safeParse(raw);
  if (!read.success) {
    for (const i of read.error.issues) wrong(i.path, explain(i));
    throw new FileError(problems);
  }
  const f = read.data;

  const from: Sources = { vars: {}, env, secrets };
  const filled = (path: Path, value: string, as?: Parameters<typeof fill>[2]): string => {
    try {
      return fill(value, from, as);
    } catch (e) {
      if (!(e instanceof ValueError)) throw e;
      wrong(path, e.message);
      return "";
    }
  };
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(f.vars ?? {})) vars[k] = filled(["vars", k], v);
  from.vars = vars;

  const address = (path: Path, value: string, base?: string): string => {
    const had = problems.length;
    const url = filled(path, value);
    if (problems.length > had) return "";
    try {
      const u = new URL(url, base || undefined);
      if (["http:", "https:", "data:"].includes(u.protocol)) return u.href;
      wrong(path, "only http and https addresses can be opened");
    } catch {
      wrong(path, base ? "is not an address" : "is not a full address, such as http://localhost:3000/team");
    }
    return "";
  };
  const step = (path: Path, s: RawStep, base: string | undefined): Step => {
    const had = problems.length;
    const each = (key: "on" | "to" | "text" | "dialog" | "url", as?: "check" | "pattern") => (s[key] === undefined ? {} : { [key]: filled([...path, key], s[key], as) });
    const all = (key: "expect" | "gone" | "files", as?: "pattern") => (s[key] === undefined ? {} : { [key]: s[key].map((v, i) => filled([...path, key, i], v, as)) });
    const out: Step = { ...(s.do ? { do: s.do } : {}), ...each("on", "pattern"), ...each("to", "pattern"), ...each("text"), ...each("dialog"), ...each("url", "check"), ...all("expect", "pattern"), ...all("gone", "pattern"), ...all("files") };
    if (problems.length > had) return out;
    if (out.url !== undefined && ["http://", "https://"].some((any) => any.includes(out.url!.trim()))) wrong([...path, "url"], "is part of every address, so it checks nothing");
    try {
      checkStep(out, "this step");
      for (const key of PATTERNS) {
        for (const p of [out[key] ?? []].flat()) {
          if (parsePattern(p).parts.some((x) => x.id !== undefined)) wrong([...path, key], "a #id is only good for one reading of the page; describe the element, such as btn \"Save\"");
        }
      }
    } catch (e) {
      if (!(e instanceof ActionError)) throw e;
      wrong(path, e.message);
    }
    for (const what of misfits(s)) wrong(path, what);
    if (out.do === "open") out.text = s.text === undefined ? "" : address([...path, "text"], s.text, base);
    return out;
  };

  const base = f.url === undefined ? undefined : address(["url"], f.url);
  const setup = (f.setup ?? []).map((s, i) => step(["setup", i], s, base));
  const names = new Set<string>();
  const tests = f.tests.map((t, n): Test => {
    const path: Path = ["tests", n];
    if (names.has(t.name)) wrong([...path, "name"], "another test in this file has the same name");
    names.add(t.name);
    const own = t.url === undefined ? undefined : address([...path, "url"], t.url, base);
    if (own === undefined && base === undefined) wrong(path, "has no url, and neither has the file");
    const steps = (t.steps ?? []).map((s, i) => step([...path, "steps", i], s, own || base));
    const shown = (t.steps ?? []).map(show);
    if (t.goal === undefined) {
      for (const k of Object.keys(GOAL) as (keyof typeof GOAL)[]) if (t[k] !== undefined) wrong([...path, k], `is for a test with a goal${k === "expect" || k === "gone" ? "; here it goes in a step" : ""}`);
    } else if (t.expect || t.gone) {
      const last = { ...(t.expect ? { expect: t.expect } : {}), ...(t.gone ? { gone: t.gone } : {}) };
      steps.push(step(path, last, own || base));
      shown.push(show(last));
    }
    const check = t.check ?? f.check;
    const checks = check !== undefined && check !== "false" ? check : undefined;
    if (!checks && !t.verify && !t.answer && !t.expect && !t.gone && !(t.steps ?? []).some((s) => s.expect || s.gone || s.url !== undefined || (s.on !== undefined && (!s.do || s.do === "check")))) {
      wrong(path, `checks nothing, so it could only pass; give a step expect, gone or url, or add check: true${t.goal === undefined ? "" : ", verify or answer"}`);
    }
    // The file's page is where setup happens; a test's own page comes after it.
    const between = setup.length > 0 && base !== undefined && own !== undefined;
    const size = (t.size ?? f.size)?.split("x").map(Number);
    if (size && (size[0]! < 200 || size[0]! > 4000 || (size[1] ?? 200) < 200 || (size[1] ?? 200) > 4000)) wrong([...(t.size ? path : []), "size"], "should be from 200 to 4000 wide and high");
    const login = t.login ?? f.login;
    const { ignore = [], ...args } = checks ?? {};
    if (args.touchTarget !== undefined && !args.mobile && !args.widths?.some((w) => w < 768) && !(size && !args.widths && size[0]! < 768)) wrong([...(t.check ? path : []), "check"], "touchTarget is for touch screens: add mobile: true, or a width under 768");
    return {
      file,
      line: lineOf(path),
      name: t.name,
      url: (between ? base : (own ?? base)) ?? "",
      setup,
      ...(between ? { then: own } : {}),
      steps,
      shown: { setup: (f.setup ?? []).map(show), steps: shown },
      ...(checks ? { check: { args, ignore: ignore.map((x, i) => filled([...(t.check ? path : []), "check", "ignore", i], x, "check")) } } : {}),
      ...(size ? { size: { width: size[0]!, height: size[1] } } : {}),
      ...(login !== undefined && login !== "none" ? { login: folder(dirname(resolve(file)), filled([...(t.login ? path : []), "login"], login)) } : {}),
      dir: dirname(resolve(file)),
      waitMs: f.waitMs ?? 5000,
      timeoutMs: f.timeoutMs ?? 120_000,
      ...(t.goal === undefined
        ? {}
        : {
            goal: {
              text: filled([...path, "goal"], t.goal),
              answer: (t.answer ?? []).map((a, i) => filled([...path, "answer", i], a, "check")),
              ...((t.reset ?? f.reset) ? { reset: t.reset ?? f.reset } : {}),
              ...(t.verify ? { verify: t.verify } : {}),
              trials: f.trials ?? 1,
              agentMs: f.agentMs ?? 600_000,
            },
          }),
    };
  });
  if (problems.length) throw new FileError([...new Set(problems)]);
  return tests;
}

/** What is missing from a step, or would be left unused without a word. */
function misfits(s: RawStep): string[] {
  const does = s.do;
  if (!does || does === "check") return [];
  const out: string[] = [];
  const page = ["open", "back", "forward", "reload"].includes(does);
  if (s.on === undefined && !page && does !== "key" && does !== "scroll") out.push(`${does} needs the element, in on`);
  if (s.on !== undefined && page) out.push(`${does} takes no on; to check for something, use expect`);
  if (s.text === undefined && ["open", "type", "key"].includes(does)) out.push(does === "open" ? "open needs the address in text" : `${does} needs text`);
  if (s.text !== undefined && !["open", "type", "key", "scroll"].includes(does)) out.push(`${does} does nothing with text; to check for a text, use expect`);
  if ((s.to === undefined) === (does === "drag")) out.push(does === "drag" ? "drag needs the element to drop on, in to" : `${does} does nothing with to`);
  if ((s.files === undefined) === (does === "upload")) out.push(does === "upload" ? "upload needs files" : `${does} does nothing with files`);
  return out;
}

const folder = (dir: string, path: string) => (/^~(?=$|[/\\])/.test(path) ? join(homedir(), path.slice(1)) : resolve(dir, path));

/** A step on one line, as its author wrote it. */
export function show(s: RawStep): string {
  const does = [s.do === "check" ? undefined : s.do, s.on, s.to && `to ${s.to}`, s.text !== undefined && JSON.stringify(s.text), s.files?.join(", ")].filter(Boolean).join(" ");
  const checks = [...(s.expect ?? []).map((e) => `expect ${e}`), ...(s.gone ?? []).map((g) => `gone ${g}`), ...(s.url !== undefined ? [`url ${s.url}`] : [])];
  return [does, ...checks].filter(Boolean).join("; ");
}
