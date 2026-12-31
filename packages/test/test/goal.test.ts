import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FileError, loadTests } from "../src/file.js";
import { answerIn, answers, keyOf, Printed, type GoalTest, type Trial } from "../src/goal.js";
import { chance, summary } from "../src/goal-report.js";
import { Secrets } from "../src/values.js";
import { computing } from "./computing.js";

const dir = mkdtempSync(join(tmpdir(), "uir-goals-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const load = (test: string, top = "", env = {}) => {
  const file = join(dir, `g${++n}.ui.yaml`);
  writeFileSync(file, `url: http://localhost:300\${env.UIR_LANE:-0}/\n${top}tests:\n  - name: a\n${test.replace(/^/gm, "    ")}\n`);
  return loadTests(file, env, new Secrets());
};
const problems = (test: string) => {
  try {
    load(test);
  } catch (e) {
    if (e instanceof FileError) return e.problems.map((p) => p.replace(/^.*\.ui\.yaml/, "")).join("\n");
    throw e;
  }
  return "none";
};

describe("a test with a goal", () => {
  it("has the words, the checks and the commands", () => {
    const [t] = load(`goal: Invite Grace\nexpect: row "Grace*"\ngone: dlg "Invite"\nverify: node check.mjs "\${HOME}"\nanswer: [done, 17]`, "reset: node reset.mjs\ntrials: 5\n");
    expect(t!.goal).toEqual({ text: "Invite Grace", answer: ["done", "17"], reset: "node reset.mjs", verify: 'node check.mjs "${HOME}"', trials: 5, agentMs: 600_000 });
    expect(t!.steps).toEqual([{ expect: ['row "Grace*"'], gone: ['dlg "Invite"'] }]);
    expect(t!.shown.steps).toHaveLength(1);
  });

  it("is refused when it checks nothing, and its settings are refused without a goal", () => {
    expect(problems("goal: Invite Grace")).toMatch(/checks nothing/);
    expect(problems("goal: Invite Grace\nanswer: '  '")).toMatch(/empty|answer/);
    expect(problems("steps: [{ expect: Hello }]\nverify: node check.mjs")).toMatch(/verify: is for a test with a goal/);
    expect(problems("steps: [{ expect: Hello }]\nexpect: Hello")).toMatch(/here it goes in a step/);
    expect(problems("goal: 'Close ticket #12'\nanswer: 12")).toBe("none");
    expect(problems("goal: Close ticket #12\nanswer: 12")).toMatch(/starts a comment/);
  });

  it("is another one when anything in it, or in a script it names, changes", () => {
    const of = (test: string, { top = "", env = {}, command = "node a.mjs" } = {}) => keyOf(load(test, top, env)[0] as GoalTest, { name: "a", command });
    const goal = "goal: Invite Grace\nexpect: ${env.WHO:-Grace}", script = join(dir, "check.mjs"), verify = `${goal}\nverify: node check.mjs`;
    expect(of(goal, { top: "trials: 3\n" })).toBe(of(goal));
    for (const other of [of("goal: Invite Ada\nexpect: Grace"), of(`${goal}\nverify: x`), of(`${goal}\nurl: /team`), of(`${goal}\nsize: '390'`), of(goal, { env: { WHO: "Ada" } }), of(goal, { top: "waitMs: 9\n" }), of(goal, { command: "node b.mjs" })]) expect(other).not.toBe(of(goal));
    writeFileSync(script, "1");
    const was = of(verify);
    expect(of(verify)).toBe(was);
    writeFileSync(script, "2");
    expect(of(verify)).not.toBe(was);
    // Scripts in any place, but not what the app or the agent writes: those trials could never go on.
    const by = (command: string) => (writeFileSync(script, "3"), writeFileSync(join(dir, "team.json"), "[]"), [of(`${goal}\nverify: ${command}`), (writeFileSync(script, "4"), writeFileSync(join(dir, "team.json"), "[1]"), of(`${goal}\nverify: ${command}`))]);
    for (const command of ["node check.mjs; true", "node --import=./check.mjs x", "(node 'check.mjs')"]) expect(new Set(by(command)).size, command).toBe(2);
    for (const command of ["grep -q grace team.json", "node x.mjs > check.mjs"]) expect(new Set(by(command)).size, command).toBe(1);
  });

  it("is in the README in a form that loads", () => {
    const text = /## Goals, for agents.*?```yaml\n(.*?)```/s.exec(readFileSync(new URL("../README.md", import.meta.url), "utf8"))![1]!;
    const file = join(dir, "readme.ui.yaml");
    writeFileSync(file, text);
    expect(loadTests(file, {}, new Secrets()).map((t) => t.goal!.trials)).toEqual([5, 5]);
  });
});

describe("what a program prints", () => {
  it("is cut without leaving a part of a secret, wherever the cut falls", () => {
    for (const secret of ["hunter2", "line-one\nline-two\nline-three", "ab ab ab", "päss wörd🔑x", "a.b*c(d)"]) {
      const secrets = new Secrets();
      secrets.add("secret.S", secret);
      const forms = [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1), secret.toUpperCase()];
      for (const form of forms) {
        // The cut goes through every place in it, and before and after it.
        for (let after = 0; after <= form.length + 20; after++) {
          const p = new Printed(secrets, 60);
          p.add(`${"#".repeat(200)}${form}${"=".repeat(Math.max(0, 60 - after))}`);
          expect(p.shown.replaceAll("${secret.S}", ""), `${form} ${after}`).toMatch(/^#*=*$/);
        }
        // In pieces of any size, one after the other without end.
        for (let size = 1; size < 90; size += 4) {
          const p = new Printed(secrets, 60), all = `${form}#`.repeat(40);
          for (let i = 0; i < all.length; i += size) p.add(all.slice(i, i + size));
          expect(p.shown.replaceAll("${secret.S}", ""), `${form} by ${size}`).toMatch(/^#*$/);
        }
      }
    }
  });

  it("keeps its end whole, and says a secret with colours in it by its name", () => {
    const secrets = new Secrets();
    secrets.add("secret.S", "hunter2");
    const p = new Printed(secrets, 100);
    for (let i = 0; i < 500; i++) p.add(`${i}\n`);
    expect(p.shown.endsWith(Array.from({ length: 20 }, (_, i) => `${480 + i}\n`).join(""))).toBe(true);
    expect(p.shown.length).toBeLessThanOrEqual(200);
    p.add("\x1b[1mhun\x1b[31mter\x1b[0m2\x1b[");
    p.add("0m!");
    expect(p.shown).toMatch(/499\n\$\{secret\.S\}!$/);
    const none = new Printed(new Secrets(), 10);
    none.add("x".repeat(100));
    expect(none.shown).toBe("x".repeat(10));
  });

  it("takes little time, however much it is", () => {
    const secrets = new Secrets();
    secrets.add("secret.S", "k".repeat(3000));
    secrets.add("secret.T", "line one\nline two");
    secrets.mask("line one line"); // building the search for a long key takes a while, but only once
    const p = new Printed(secrets), piece = "line one\n kkkk \x1b[1m".repeat(3000);
    expect(
      computing(() => {
        for (let i = 0; i < 80; i++) p.add(piece);
        expect(p.shown.length).toBeGreaterThan(900_000);
      }),
    ).toBeLessThan(5000);
  });
});

describe("an answer", () => {
  const said = (out: string, secrets?: Secrets) => answerIn(out, secrets)?.is;
  const known = (value: string) => {
    const secrets = new Secrets();
    secrets.add("secret.S", value);
    return secrets;
  };

  it("has the whole of a secret with several lines, and what comes after it", () => {
    const key = "line-one\nline-two\r\nline-three.", is = (out: string) => answerIn(out, known(key));
    expect(is(`I looked.\nANSWER: ${key} 17\nBye 18`)).toEqual({ is: `${key} 17`, shown: "${secret.S} 17" });
    expect(is(`ANSWER: 17 ${key}\nBye`)).toEqual({ is: `17 ${key}`, shown: "17 ${secret.S}" });
    expect(is(`ANSWER:\n\n\x1b[1m${key}\x1b[0m\n17`)).toEqual({ is: key, shown: "${secret.S}" });
    // It ends like a sentence, and a new one starts after it.
    expect(is(`I typed ${key} ANSWER: 17\n`)).toEqual({ is: "17", shown: "17" });
    expect(is(`ANSWER: 17\r\n${key}\r\n`)).toEqual({ is: "17", shown: "17" });
    expect(answerIn("ANSWER:**line-one\nline-two 17", known("**line-one\nline-two"))).toEqual({ is: "line-one\nline-two 17", shown: "${secret.S} 17" });
  });

  it("ends with its line when a secret of one line only looks as if it went on", () => {
    // What is shown may be hidden too much, but never half.
    expect(answerIn("ANSWER: 47\n11 people, 46 seats", known("4711"))).toEqual({ is: "47", shown: "${secret.S}" });
    expect(answerIn("ANSWER: 17 hunt\n  er2 and 46", known("hunter2"))).toEqual({ is: "17 hunt", shown: "17 ${secret.S}" });
    expect(answerIn("ANSWER: 46, with correct horse\nbattery sta… 5", known("correct horse battery staple"))).toEqual({ is: "46, with correct horse", shown: "46, with ${secret.S}…" });
    expect(answerIn("ANSWER:\nhunt\ner2", known("hunter2"))).toEqual({ is: "hunt", shown: "${secret.S}" });
    expect(answerIn("ANSWER:**hunter2 17", known("**hunter2"))).toEqual({ is: "hunter2 17", shown: "${secret.S} 17" });
  });

  it("is not looked for in a secret, but found whatever word is one", () => {
    const says = known("my. ANSWER: 46");
    expect([said("ANSWER: 17\nI typed my. ANSWER: 46", says), said("ANSWER: 17 my. ANSWER: 46", says)]).toEqual(["17", "17 my. ANSWER: 46"]);
    for (const word of ["answer", "we", "ANSWER:", "**", "**answer", "17"]) expect(said("I looked.\n**ANSWER:** 17", known(word)), word).toBe("17");
  });

  it("is what follows the last ANSWER:", () => {
    expect(said("ANSWER: 3\nNo, wait.\n**ANSWER:** 17 people\nin all")).toBe("17 people");
    expect(said("ANSWER: 28\n| 29 January | 6 |")).toBe("28");
    expect(said("ANSWER:\n\n29")).toBe("29");
    for (const is of ["Answer: 46", "- ANSWER: 46", "> **Answer**: 46", "Done. ANSWER: 46", "### ANSWER: 46", `${" ".repeat(40)}ANSWER: 46`, `${"─".repeat(60)} ANSWER: 46`, "\x1b[1mANSWER:\x1b[0m 46"]) expect(said(`I looked.\n${is}\nBye`), is).toBe("46");
    expect(said("ANSWER: 4\r\nBye\r\n")).toBe("4");
    expect(said("ANSWER: \x1b]8;;http://a/1\x1b\\46\x1b]8;;\x1b\\ \x1b(B\x1b[mseats")).toBe("46 seats");
    expect(said("\x1b]0;title\nANSWER: 46\nbye\x07")).toBe("46");
    for (const not of ["MYANSWER: 46", "ANSWERS: 46", "| x | ANSWER: 46 |"]) expect(said(not), not).toBeUndefined();
    expect(said("I will give the ANSWER: later")).toBeUndefined();
    expect(said("")).toBeUndefined();
    // In no time, whatever an agent prints.
    const all = () => {
      for (const long of ["\u2028", "\u2029 ", "\x1b]a;", "\x1b[1;", "\x1b", "answer:\n", "ANSWER*", ". ", ". _", "answer ", "> ", " ", "\n", "\r"]) said(long.repeat(300_000));
    };
    expect(computing(all)).toBeLessThan(2000);
  });

  it("has the wanted words whole", () => {
    for (const yes of ["17", "**17** people", "It is 17.", "17, over 8 visits"]) expect(answers(yes, "17"), yes).toBe(true);
    for (const no of ["117", "17.5", "1,17", "170", "2.17", "seventeen", ""]) expect(answers(no, "17"), no).toBe(false);
    expect(answers("Could  not: it is full", "could not")).toBe(true);
  });
});

describe("the comparison", () => {
  it("deals out the trials of each goal in every way", () => {
    const g = (a: number, b: number, ofA = 5, ofB = 5) => ({ a, ofA, b, ofB });
    expect(chance([])).toBe(1);
    expect(chance([g(5, 5), g(0, 0)])).toBe(1);
    // One goal is Fisher's exact test: 2 of the 252 ways to deal out 5 passes are this far apart.
    expect(chance([g(5, 0)])).toBeCloseTo(2 / 252);
    expect(chance([g(5, 0), g(5, 5)])).toBeCloseTo(2 / 252);
    expect(chance([g(5, 0), g(0, 5)])).toBeCloseTo(1);
    expect(chance([g(1, 0, 1, 1), g(1, 0, 1, 1)])).toBeCloseTo(1 / 2);
    // Against dealing them out at random.
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, goals = [g(5, 2), g(4, 3), g(3, 0, 5, 4)];
    const gap = goals.reduce((s, { a, b, ofA, ofB }) => s + a - ((a + b) * ofA) / (ofA + ofB), 0);
    let far = 0;
    for (let i = 0; i < 40_000; i++) {
      let d = 0;
      for (const { a, b, ofA, ofB } of goals) {
        let passes = a + b, left = ofA + ofB;
        for (let k = 0; k < ofA; k++, left--) if (rnd() < passes / left) passes--, d++;
        d -= ((a + b) * ofA) / (ofA + ofB);
      }
      if (Math.abs(d) >= Math.abs(gap) - 1e-9) far++;
    }
    expect(Math.abs(chance(goals) - far / 40_000)).toBeLessThan(0.01);
  });

  it("leaves out goals that not both have tried, and lists where page and verify differ", () => {
    const goals = ["a", "b"].map((name) => ({ name }) as GoalTest), agents = ["x", "y"].map((name) => ({ name, command: "" }));
    const t = (agent: string, test: string, passed: boolean, parts: Trial["parts"] = {}) => ({ agent, test, passed, parts, agentMs: 1000 }) as Trial;
    const s = summary([t("x", "a", true), t("y", "a", false, { page: { ok: true }, verify: { ok: false, why: "no" } }), t("x", "b", true)], agents, goals);
    expect(s.rows.map((r) => [r.passed, r.trials])).toEqual([[2, 2], [0, 1]]);
    expect(s.pairs).toEqual([{ a: "x", b: "y", goals: 1, differ: 1, chance: 1 }]);
    expect(s.split).toHaveLength(1);
  });
});
