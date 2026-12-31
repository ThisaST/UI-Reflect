import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSite } from "./site.js";

/** The command as people run it. Needs `pnpm build` first. */
const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const T = 90_000;
let site: Awaited<ReturnType<typeof startSite>>;
const root = mkdtempSync(join(tmpdir(), "uir-eval-"));
beforeAll(async () => void (site = await startSite()));
afterAll(async () => {
  await site?.close();
  rmSync(root, { recursive: true, force: true });
});

/** "The app" is a file for each lane. An agent reaches the goal by writing 17 into it. */
const SCRIPTS: Record<string, string> = {
  "reset.mjs": `import { writeFileSync } from "node:fs"; writeFileSync("app-" + process.env.UIR_LANE, "0");`,
  "verify.mjs": `import { readFileSync } from "node:fs"; const v = readFileSync("app-" + process.env.UIR_LANE, "utf8"); if (v !== "17") { console.log("it is " + v); process.exit(1); }`,
  "killed.mjs": `import { existsSync, writeFileSync } from "node:fs"; if (existsSync("once")) process.kill(process.pid, "SIGKILL"); writeFileSync("once", ""); console.log("no"); process.exit(1);`,
  "wait.mjs": `import { existsSync, writeFileSync } from "node:fs"; if (existsSync("once")) await new Promise((r) => setTimeout(r, 20000)); writeFileSync("once", ""); console.log("no"); process.exit(1);`,
  // What went wrong comes first, and then a long account of where, as in some versions of Node.
  "crash.mjs": `console.error("Error: no database" + "\\n    at step (somewhere.js:1:1)".repeat(40)); process.exit(1);`,
  "reads.mjs": `import { existsSync } from "node:fs"; if (!existsSync("record")) throw new Error("no record"); if (process.env.UIR_ANSWER !== "17") { console.log("not yet"); process.exit(1); }`,
  "floods.mjs": `const s = process.env.PASS_1; console.log((s + "\\n-").repeat(3e6 / s.length)); process.exitCode = 1;`,
  "echoes.mjs": `console.log("it said " + process.env.UIR_ANSWER); process.exit(1);`,
  "colours.mjs": `console.log("\\x1b[0m"); console.error("Error: no database"); process.exit(1);`,
  "agent.mjs": `import { appendFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
const how = process.argv[2], set = (v) => writeFileSync("app-" + process.env.UIR_LANE, v);
appendFileSync("log", how + " " + process.env.UIR_LANE + "\\n");
if (how === "good") { set("17"); writeFileSync(process.env.UIR_RUN_DIR + "/result.json", '{"usd":0.5}'); console.log(process.env.UIR_PROMPT.includes(process.env.UIR_GOAL) && process.env.UIR_PROMPT.includes(process.env.UIR_URL) ? "ANSWER: 17" : "ANSWER: no prompt"); }
if (how === "liar") console.log("ANSWER: 17");
if (how === "mute") { set("17"); console.log("17"); }
if (how === "deletes") { set("17"); rmSync("record"); console.log("ANSWER: 17"); }
if (how === "edits") { set("17"); appendFileSync("verify.mjs", "// new"); console.log("ANSWER: 17"); }
if (how === "cut") { const s = process.env.PASS_1; console.error("y".repeat(392) + s + "z".repeat(1000) + s + "x".repeat(391)); process.exit(3); }
if (how === "floods" || how === "drowns") {
  const s = process.env.PASS_1, much = (s + "\\n-").repeat(3e6 / s.length);
  if (how === "drowns") { console.error(much); process.exitCode = 3; }
  else { set("17"); console.log(much + "\\n" + s.replace("two", "\\x1b[1mtwo\\x1b[0m") + "\\nANSWER: 17 " + s); }
}
if (how === "signs") { set("17"); console.log("ANSWER: " + process.env.PASS_1 + " 17"); }
if (how === "killed") process.kill(process.pid, "SIGKILL");
if (how === "loud") { console.error(process.env.UIR_PROMPT); process.exit(3); }
if (how === "slow") { set("17"); console.log("ANSWER: 17"); setInterval(() => {}, 1000); }
if (how === "limit") { if (!existsSync("paid")) { console.error("limit reached"); process.exit(3); } set("17"); console.log("ANSWER: 17"); }`,
};

let n = 0;
function folder(goal = "", top = "") {
  const dir = join(root, String(++n));
  mkdirSync(dir);
  for (const [f, text] of Object.entries(SCRIPTS)) writeFileSync(join(dir, f), text);
  writeFileSync(join(dir, "a.ui.yaml"), `url: ${site.origin}/team\nreset: node reset.mjs\nwaitMs: 500\n${top}tests:\n  - name: seventeen\n    goal: Make it 17\n${goal || "    verify: node verify.mjs\n    expect: ada@example.com\n    answer: 17\n"}`);
  return dir;
}
async function evaluate(dir: string, agents: string[], args: string[] = [], env = {}, during?: (p: ChildProcess) => unknown) {
  const p = spawn(process.execPath, [CLI, "eval", ...agents.flatMap((a) => ["--agent", `${a}=node agent.mjs ${a}`]), "--out", "out", ...args], { cwd: dir, env: { ...process.env, ...env } });
  let out = "";
  void during?.(p);
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (out += d));
  const code = await new Promise<number | null>((r) => p.on("close", r));
  const read = (f: string) => readFileSync(join(dir, f), "utf8");
  return { code, out, read, log: () => read("log").trim().split("\n"), json: () => JSON.parse(read("out/eval.json")), trial: (a: string, i = 1) => JSON.parse(read(`out/trials/${a}/seventeen-${i}/trial.json`)) };
}

describe("ui-reflect eval", () => {
  it("tells who reached the goal from who says so, and why not", async () => {
    const r = await evaluate(folder("", "agentMs: 4000\n"), ["good", "liar", "mute", "slow"]);
    expect(r.code, r.out).toBe(0);
    expect(r.json().rows.map((x: { agent: string; passed: number }) => [x.agent, x.passed])).toEqual([["good", 1], ["liar", 0], ["mute", 0], ["slow", 0]]);
    expect(r.trial("good")).toMatchObject({ passed: true, answer: "17", said: { usd: 0.5 }, before: ["page"], parts: { page: { ok: true }, verify: { ok: true }, answer: { ok: true } } });
    expect(r.trial("liar").parts).toEqual({ page: { ok: true }, verify: { ok: false, why: "it is 0" }, answer: { ok: true } });
    expect(r.trial("mute").parts.answer.why).toMatch(/no ANSWER line/);
    expect(r.trial("slow").parts.time.why).toMatch(/not finished after 4 s/);
    expect(r.read("out/eval.md")).toMatch(/liar, seventeen, trial 1: the page says yes, verify says no/);
  }, T);

  it("runs trials on lanes, each with an app of its own", async () => {
    const r = await evaluate(folder(), ["good", "liar"], ["--trials", "3", "--lanes", "2"]);
    expect(r.code, r.out).toBe(0);
    expect(r.json().perTest[0].results).toEqual([{ agent: "good", passed: 3, trials: 3 }, { agent: "liar", passed: 0, trials: 3 }]);
    expect(new Set(r.log().map((l) => l.split(" ")[1]))).toEqual(new Set(["1", "2"]));
  }, T);

  it("stops when an agent cannot run, counts nothing against it, and goes on from there", async () => {
    const dir = folder();
    const r = await evaluate(dir, ["good", "limit"], ["--trials", "2"]);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/limit ended with 3 at "seventeen": limit reached/);
    expect(existsSync(join(dir, "out/trials/limit/seventeen-1/trial.json"))).toBe(false);
    const good = r.log().filter((l) => l.startsWith("good")).length;
    writeFileSync(join(dir, "paid"), "");
    const again = await evaluate(dir, ["good", "limit"], ["--trials", "2"]);
    expect(again.code, again.out).toBe(0);
    expect(again.json().rows.map((x: { passed: number }) => x.passed)).toEqual([2, 2]);
    // What was done is not done again.
    expect(again.log().filter((l) => l.startsWith("good"))).toHaveLength(2);
    expect(good).toBeLessThanOrEqual(2);
  }, T);

  it("does not mix results of two versions of a goal", async () => {
    const dir = folder();
    expect((await evaluate(dir, ["good"])).code).toBe(0);
    writeFileSync(join(dir, "a.ui.yaml"), readFileSync(join(dir, "a.ui.yaml"), "utf8").replace("Make it 17", "Make it seventeen"));
    const r = await evaluate(dir, ["good"]);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/another version of this test/);
  }, T);

  it("refuses a goal that is reached already, a verify that crashes and a reset that fails", async () => {
    const reached = await evaluate(folder("    expect: ada@example.com\n"), ["good"]);
    expect(reached.out).toMatch(/reached before the agent began/);
    const crash = await evaluate(folder("    verify: node crash.mjs\n    answer: 17\n"), ["good"]);
    expect(crash.out).toMatch(/seems to have crashed.*no database/s);
    // To put the colours of a terminal back is not to give a reason.
    const colours = await evaluate(folder("    verify: node colours.mjs\n    answer: 17\n"), ["good"]);
    expect(colours.out).toMatch(/seems to have crashed.*no database/s);
    const reset = await evaluate(folder("    verify: node verify.mjs\n    reset: node crash.mjs\n"), ["good"]);
    expect(reset.out).toMatch(/reset \(node crash\.mjs\) ended with 1/);
    expect([reached.code, crash.code, colours.code, reset.code]).toEqual([2, 2, 2, 2]);
  }, T);

  it("never takes a script or an agent that was killed for an answer", async () => {
    const verify = await evaluate(folder("    verify: node killed.mjs\n"), ["liar"]);
    expect(verify.out).toMatch(/verify \(node killed\.mjs\) was killed/);
    // Some shells wait for the command, and then end with 137 themselves.
    const waited = await evaluate(folder("    verify: node killed.mjs; exit $?\n"), ["liar"]);
    expect(waited.out).toMatch(/was killed/);
    const agent = await evaluate(folder(), ["killed"]);
    expect(agent.out).toMatch(/the agent killed was killed/);
    expect([verify.code, waited.code, agent.code]).toEqual([2, 2, 2]);
  }, T);

  it("counts it against the agent when verify no longer works after it", async () => {
    const dir = folder("    verify: node reads.mjs\n");
    writeFileSync(join(dir, "record"), "");
    const r = await evaluate(dir, ["deletes"]);
    expect(r.code, r.out).toBe(0);
    expect(r.trial("deletes").parts.verify.why).toMatch(/worked before the agent began.*no record/s);
  }, T);

  it("does not mix trials from before and after a script was edited", async () => {
    const dir = folder("    verify: node verify.mjs\n");
    const r = await evaluate(dir, ["edits"]);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/was changed during the run/);
    expect(existsSync(join(dir, "out/trials/edits/seventeen-1/trial.json"))).toBe(false);
  }, T);

  /** An app of which each test says what it answers. */
  async function serve(answer: (url: string) => string | undefined) {
    const app = createServer((q, s) => {
      const text = answer(q.url!);
      if (text === undefined) s.socket!.destroy();
      else s.writeHead(200, { "content-type": "text/html" }).end(`<p>${text}</p>`);
    });
    await new Promise<void>((f) => app.listen(0, "127.0.0.1", f));
    return { url: `http://127.0.0.1:${(app.address() as AddressInfo).port}/`, close: () => (app.closeAllConnections(), app.close()) };
  }
  const agentIs = (dir: string, js: string) => writeFileSync(join(dir, "agent.mjs"), `${js}; console.log("ANSWER: done");`);

  it("does not take what looking does for the agent's work", async () => {
    // Whoever opens the page has read the message. The page shows it only from then on.
    let read = false;
    const app = await serve((u) => {
      if (u === "/reset") read = false;
      const was = read;
      if (u === "/") read = true;
      return was ? "All read" : "One new message";
    });
    try {
      const dir = folder(`    url: ${app.url}\n    expect: All read\n    reset: node back.mjs\n`);
      writeFileSync(join(dir, "back.mjs"), `await fetch("${app.url}reset");`);
      agentIs(dir, "");
      const idle = await evaluate(dir, ["idle"]);
      expect(idle.code, idle.out).toBe(0);
      expect(idle.trial("idle").passed).toBe(false);
      agentIs(dir, `await fetch("${app.url}")`);
      expect((await evaluate(dir, ["reader"])).trial("reader").passed).toBe(true);
    } finally {
      app.close();
    }
  }, T);

  it("looks again when its own browser was closed", async () => {
    let cli: ChildProcess | undefined, after = false, killed = 0;
    const app = await serve((u) => {
      if (u === "/did") after = true;
      // Our Chrome is the only child of the command once the agent has ended.
      else if (u === "/" && after && !killed++) spawnSync("pkill", ["-9", "-P", String(cli!.pid)]);
      return after ? "Bye" : "Hello";
    });
    try {
      const dir = folder(`    url: ${app.url}\n    expect: Bye\n`);
      agentIs(dir, `await fetch("${app.url}did")`);
      const r = await evaluate(dir, ["honest"], [], {}, (p) => (cli = p));
      expect(r.code, r.out).toBe(0);
      expect(killed).toBeGreaterThan(1);
      expect(r.trial("honest").passed, r.out).toBe(true);
    } finally {
      app.close();
    }
  }, T);

  it("stops when the app is gone, whether the page or verify finds out", async () => {
    let gone = false;
    const app = await serve((u) => (gone ? undefined : ((gone = u === "/did"), "Hello")));
    try {
      for (const check of ["expect: Bye", "verify: node asks.mjs"]) {
        gone = false;
        const dir = folder(`    url: ${app.url}\n    ${check}\n`);
        writeFileSync(join(dir, "asks.mjs"), `await fetch("${app.url}"); console.log("not yet"); process.exit(1);`);
        agentIs(dir, `await fetch("${app.url}did").catch(() => {})`);
        const r = await evaluate(dir, ["honest"]);
        expect(r.code, r.out).toBe(2);
        expect(r.out).toMatch(/nothing answer(ed|s) at/);
        expect(existsSync(join(dir, "out/trials/honest/seventeen-1/trial.json"))).toBe(false);
      }
    } finally {
      app.close();
    }
  }, T);

  it("does not pass when a dialog its steps answer never opens", async () => {
    const dir = folder(`    url: ${site.origin}/asks\n    verify: node verify.mjs\n    steps: [{ do: click, on: btn "Quiet", dialog: accept, expect: done }]\n`);
    const r = await evaluate(dir, ["good"]);
    expect(r.code, r.out).toBe(0);
    expect(r.trial("good")).toMatchObject({ passed: false, parts: { verify: { ok: true }, page: { ok: false } } });
    expect(r.trial("good").parts.page.why).toMatch(/no dialog opened to answer/);
  }, T);

  it("gives what an agent left running a moment to clean up", async () => {
    const dir = folder("    verify: node verify.mjs\n");
    writeFileSync(join(dir, "server.mjs"), `import { writeFileSync } from "node:fs"; process.on("SIGTERM", () => setTimeout(() => (writeFileSync("cleaned", ""), process.exit()), 1800)); writeFileSync("up", ""); setInterval(() => {}, 1000);`);
    agentIs(dir, `const { spawn } = await import("node:child_process"), { existsSync } = await import("node:fs"); spawn("node", ["server.mjs"], { stdio: "ignore" }).unref(); while (!existsSync("up")) await new Promise((r) => setTimeout(r, 20)); (await import("node:fs")).writeFileSync("ms", String(performance.now()))`);
    const r = await evaluate(dir, ["leaves"]);
    expect(r.code, r.out).toBe(0);
    expect(existsSync(join(dir, "cleaned"))).toBe(true);
    // That moment is not the agent's time.
    expect(r.trial("leaves").agentMs - Number(r.read("ms"))).toBeLessThan(1500);
  }, T);

  it("saves nothing of a trial that is broken off while it is checked", async () => {
    const dir = folder("    verify: node wait.mjs\n");
    const r = await evaluate(dir, ["liar"], [], {}, async (p) => {
      while (!existsSync(join(dir, "log"))) await new Promise((f) => setTimeout(f, 50));
      await new Promise((f) => setTimeout(f, 800));
      p.kill("SIGINT");
    });
    expect(r.code).toBe(130);
    expect(existsSync(join(dir, "out/trials/liar/seventeen-1/trial.json"))).toBe(false);
  }, T);

  it("counts it against the agent when the page is broken after it, but not before", async () => {
    // Without a member the page is an error.
    let status = 200;
    const app = createServer((q, s) => {
      if (q.url === "/break") status = 500;
      s.writeHead(q.url === "/" ? status : 204, { "content-type": "text/html" }).end(q.url === "/" ? "<p>Hello</p>" : undefined);
    });
    await new Promise<void>((f) => app.listen(0, "127.0.0.1", f));
    const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}/`;
    try {
      const dir = folder(`    url: ${url}\n    expect: Bye\n`);
      writeFileSync(join(dir, "agent.mjs"), `await fetch("${url}break"); console.log("ANSWER: done");`);
      const r = await evaluate(dir, ["vandal"]);
      expect(r.code, r.out).toBe(0);
      expect(r.trial("vandal").parts.page.why).toMatch(/answered 500/);
      const again = await evaluate(dir, ["vandal"], ["--trials", "2"]);
      expect(again.code).toBe(2);
    } finally {
      app.closeAllConnections();
      app.close();
    }
  }, T);

  it("hides secrets in what it says when it stops", async () => {
    const dir = folder("    verify: node verify.mjs\n");
    writeFileSync(join(dir, "a.ui.yaml"), readFileSync(join(dir, "a.ui.yaml"), "utf8").replace("Make it 17", "Sign in with ${secret.PASS_1}"));
    const r = await evaluate(dir, ["loud"], [], { PASS_1: "hunter2-hunter2" });
    expect(r.out).toMatch(/Sign in with \$\{secret\.PASS_1\}/);
    expect(r.out).not.toContain("hunter2");
    // Only the first and last 400 characters are shown, and both cuts go through the secret.
    const cut = await evaluate(dir, ["cut"], [], { PASS_1: "hunter2-hunter2" });
    expect(cut.out).toMatch(/y{300}.*x{300}/);
    expect(cut.out).not.toContain("hunter2");
  }, T);

  it("warns on one line, without secrets, when a goal has no reset", async () => {
    const dir = folder("    verify: node verify.mjs\n"), file = join(dir, "a.ui.yaml");
    const text = readFileSync(file, "utf8").replace("- name: seventeen", '- name: "pay ${secret.PASS_1}\\e[31m\\n##[error] now"');
    writeFileSync(join(dir, "app-1"), "0");
    const warned = async (yaml: string, args: string[] = []) => (writeFileSync(file, yaml), rmSync(join(dir, "out"), { recursive: true, force: true }), await evaluate(dir, ["good"], args, { PASS_1: "hunter2-hunter2" }));
    expect((await warned(text)).out).not.toMatch(/no reset/);
    const two = text.replace("reset: node reset.mjs\n", "") + "  - name: second\n    goal: Make it 17\n    answer: 17\n    verify: node verify.mjs\n";
    // All lanes have one address here, so there are two warnings.
    const r = await warned(two, ["--lanes", "2", "--only", "pay", "--only", "second"]);
    expect(r.out).toMatch(/^no reset for "pay \$\{secret\.PASS_1\} \[31m # # \[error\] now" and 1 more: each trial/m);
    expect(r.out).toMatch(/^"pay \$\{secret\.PASS_1\} \[31m # # \[error\] now" has the same address/m);
    expect(r.out).not.toMatch(/hunter2|\x1b|##\[/);
  }, T);

  it("shows no part of a secret of several lines, however much is printed", async () => {
    const lines = ["line-one-hunter", "line-two-hunter", "line-three-hunter"], env = { PASS_1: lines.join("\n") };
    const dir = folder("    verify: node floods.mjs\n    answer: 17\n"), file = join(dir, "a.ui.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace("Make it 17", '"Sign in with ${secret.PASS_1}"'));
    const saved = await evaluate(dir, ["floods"], [], env), stopped = await evaluate(dir, ["drowns"], [], env);
    expect([saved.code, stopped.code], saved.out.slice(0, 2000)).toEqual([0, 2]);
    expect(saved.trial("floods")).toMatchObject({ answer: "17 ${secret.PASS_1}", parts: { answer: { ok: true }, verify: { ok: false } } });
    const files = ["out/eval.json", "out/eval.md", "out/trials/floods/seventeen-1/trial.json", "out/trials/floods/seventeen-1/output.txt", "out/trials/drowns/seventeen-1/output.txt"];
    const all: [string, string][] = [["saved", saved.out], ["stopped", stopped.out], ...files.map((f): [string, string] => [f, saved.read(f)])];
    // Any piece of it, as small as it may be told from other words.
    expect(all.filter(([, x]) => /hunter|line-|-one|-two|-thr/.test(x)).map(([f]) => f)).toEqual([]);
  }, T);

  it("gives verify an answer with a secret of several lines whole, so that it stays hidden", async () => {
    const env = { PASS_1: "line-one-hunter\nline-two-hunter\nline-three-hunter" };
    const dir = folder("    verify: node echoes.mjs\n    answer: 17\n"), file = join(dir, "a.ui.yaml");
    writeFileSync(file, readFileSync(file, "utf8").replace("Make it 17", '"Sign in with ${secret.PASS_1}"'));
    const r = await evaluate(dir, ["signs"], [], env);
    expect(r.code, r.out).toBe(0);
    expect(r.trial("signs")).toMatchObject({ answer: "${secret.PASS_1} 17", parts: { answer: { ok: true }, verify: { ok: false, why: "it said ${secret.PASS_1} 17" } } });
    const all: [string, string][] = [["console", r.out], ...["out/eval.json", "out/eval.md", "out/trials/signs/seventeen-1/trial.json", "out/trials/signs/seventeen-1/output.txt"].map((f): [string, string] => [f, r.read(f)])];
    expect(all.filter(([, x]) => /hunter|line-|-one|-two|-thr/.test(x)).map(([f]) => f)).toEqual([]);
  }, T);

  it("keeps a secret in a goal's name out of the results, and still goes on with them", async () => {
    const dir = folder(), file = join(dir, "a.ui.yaml"), env = { PASS_1: "hunter2secret" };
    writeFileSync(file, readFileSync(file, "utf8").replace("- name: seventeen", '- name: "signs in as ${secret.PASS_1}"'));
    const first = await evaluate(dir, ["good"], [], env), more = await evaluate(dir, ["good"], ["--trials", "2"], env);
    expect([first.code, more.code], first.out + more.out).toEqual([0, 0]);
    expect(more.log()).toHaveLength(2);
    expect(more.json().perTest[0].results).toEqual([{ agent: "good", passed: 2, trials: 2 }]);
    writeFileSync(file, readFileSync(file, "utf8").replace("Make it 17", "Make it seventeen"));
    const other = await evaluate(dir, ["good"], [], env);
    expect(other.code).toBe(2);
    expect(other.out).toMatch(/is of another version/);
    const inside = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => [f.name, ...(f.isDirectory() ? inside(join(d, f.name)) : [readFileSync(join(d, f.name), "utf8")])]);
    const all = inside(join(dir, "out"));
    expect(all.some((x) => x.includes("trial.json"))).toBe(true);
    expect([first.out, more.out, other.out, ...all].filter((x) => x.includes("hunter2"))).toEqual([]);
  }, T);

  it("leaves goals out of ui-reflect test", async () => {
    const dir = folder();
    const p = spawn(process.execPath, [CLI, "test"], { cwd: dir });
    let out = "";
    p.stderr.on("data", (d) => (out += d));
    expect(await new Promise((r) => p.on("close", r))).toBe(2);
    expect(out).toMatch(/run them with ui-reflect eval/);
  }, T);
});
