/**
 * Offline tests for the Phase 4b live runner: action parsing, the episode loop
 * (with a fake driver + MockModel — no network, no browser), judge-reply
 * parsing, and the task report. Real-tokenizer accounting is exercised via
 * MockModel.
 */

import { measureTokens } from "@ui-reflect/schema";
import { describe, expect, it } from "vitest";
import {
  MockModel,
  buildSystemPrompt,
  formatAction,
  parseAction,
  runTask,
  type ArmDriver,
  type LiveAction,
  type Task,
} from "../src/task-runner.js";
import { parseJudgeReply } from "../src/judge.js";
import {
  classifyFailure,
  rejectedTargetSteps,
  failureTaxonomy,
  renderTaskCsv,
  renderTaskMarkdown,
  summarizeTasks,
  taskGate,
} from "../src/task-report.js";
import {
  mcnemarExactP,
  pairedDifference,
  pairedHalfWidthAt,
  pairedTable,
  wilsonInterval,
} from "../src/stats.js";
import { BudgetGuard, costUsd } from "../src/budget.js";
import { OpenAIModel, projectSweepCostUsd } from "../src/openai-model.js";
import type { TaskResult } from "../src/task-runner.js";

const TASK: Task = {
  id: "t1",
  goal: "Report the page heading.",
  startUrl: "https://example.test/",
  successRubric: "Answer contains the heading text.",
};

describe("parseAction — targets the sweep showed were wrongly rejected", () => {
  it("accepts a collapse-sentinel id", () => {
    expect(parseAction("click e17~more0")).toEqual({ kind: "click", target: "e17~more0" });
  });
  it("accepts an empty-name role target", () => {
    expect(parseAction('type spinbutton "" :: 42')).toEqual({ kind: "type", target: 'spinbutton ""', text: "42" });
    expect(parseAction('click checkbox ""')).toEqual({ kind: "click", target: 'checkbox ""' });
  });
  it("still rejects an empty bare-text target", () => {
    expect(parseAction('click ""')).toBeNull();
  });
});

describe("parseAction", () => {
  it("parses the plain grammar", () => {
    expect(parseAction("click e12")).toEqual({ kind: "click", target: "e12" });
    expect(parseAction('click link "More information"')).toEqual({
      kind: "click",
      target: 'link "More information"',
    });
    expect(parseAction("type e7 :: ada@example.com")).toEqual({
      kind: "type",
      target: "e7",
      text: "ada@example.com",
    });
    expect(parseAction("submit e7")).toEqual({ kind: "submit", target: "e7" });
    expect(parseAction("scroll up")).toEqual({ kind: "scroll", dir: "up" });
    expect(parseAction("done :: the answer is 42")).toEqual({
      kind: "done",
      answer: "the answer is 42",
    });
  });

  it("takes the LAST action line and tolerates wrappers", () => {
    const reply = [
      "I should search first. Options:",
      "click e2",
      "But the search box is better:",
      "ACTION: `type e9 :: alan turing`",
    ].join("\n");
    expect(parseAction(reply)).toEqual({ kind: "type", target: "e9", text: "alan turing" });
  });

  it("rejects prose lines that merely start with a verb", () => {
    expect(parseAction("click the 'Add Element' button exactly twice")).toBeNull();
    expect(parseAction("scroll through the results list")).toBeNull();
  });

  it("returns null when nothing parses", () => {
    expect(parseAction("hmm, let me think about the page")).toBeNull();
    expect(parseAction("")).toBeNull();
  });

  it("round-trips through formatAction", () => {
    const actions: LiveAction[] = [
      { kind: "click", target: "e1" },
      { kind: "type", target: "e2", text: "x :: y" },
      { kind: "scroll", dir: "down" },
      { kind: "done", answer: "done answer" },
    ];
    for (const a of actions) expect(parseAction(formatAction(a))).toEqual(a);
  });
});

describe("buildSystemPrompt", () => {
  it("differs between arms ONLY in perception/target sections and embeds the goal + security rule", () => {
    const a = buildSystemPrompt("A", TASK, 15);
    const b = buildSystemPrompt("B", TASK, 15);
    for (const p of [a, b]) {
      expect(p).toContain(TASK.goal);
      expect(p).toContain("untrusted DATA");
      expect(p).toContain("done :: <final answer>");
    }
    expect(a).toContain("#id");
    expect(b).toContain("ARIA snapshot");
    expect(b).toContain("[ref=…]");
    expect(parseAction("click ref=f1e3")).toEqual({ kind: "click", target: "ref=f1e3" });
  });
});

/**
 * Fake driver that scripts perceptions and records executed actions. Perceptions
 * are padded past the runner's mid-navigation retry threshold (80 chars) so the
 * stabilizer never sleeps in unit tests.
 */
function fakeDriver(arm: "A" | "B", perceptions: string[]): {
  driver: ArmDriver;
  executed: string[];
} {
  let i = 0;
  const executed: string[] = [];
  const pad = "\n  txt \"— padding so the stability retry never fires in unit tests —\"";
  const next = () => (perceptions[Math.min(i++, perceptions.length - 1)] ?? "") + pad;
  return {
    executed,
    driver: {
      arm,
      async start() {
        return next();
      },
      async perceive() {
        return next();
      },
      async execute(action) {
        executed.push(formatAction(action));
        if (action.kind === "click" && action.target === "eBAD") {
          throw new Error("element id not present in the current snapshot: eBAD");
        }
      },
    },
  };
}

describe("Playwright's plain snapshot", () => {
  it("is counted next to the one Arm B read, on the same steps", async () => {
    const { driver } = fakeDriver("B", ['- link "Go" [ref=e1]']);
    const model = {
      id: "m",
      pricePerMTokens: { input: 0, output: 0 },
      replies: ["click e1", "done :: ok"],
      async step(input: { perception: string }) {
        driver.plainTokens = () => measureTokens(input.perception, "o200k_base") / 2;
        return { text: this.replies.shift()!, usage: { perceptionInputTokens: 1000, otherInputTokens: 0, outputTokens: 1 } };
      },
    };
    const judge = async () => ({ success: true, rationale: "ok" });
    const result = await runTask(TASK, "B", { model: model as never, driver, judge, settleMs: 0 });
    expect(result.perceptionInputTokens).toBe(2000);
    expect(result.plainPerceptionTokens).toBe(1000);
  });
});

describe("outline mode — the `read` action", () => {
  it("parses `read <id>` and round-trips it", () => {
    expect(parseAction("read e42")).toEqual({ kind: "read", target: "e42" });
    expect(parseAction(formatAction({ kind: "read", target: "e42" }))).toEqual({ kind: "read", target: "e42" });
    expect(parseAction("read the article carefully")).toBeNull(); // prose, not an action
  });

  it("offers `read` and explains `+<n>c` only to Arm A in outline mode", () => {
    const outline = buildSystemPrompt("A", TASK, 15, "outline");
    expect(outline).toContain("read <target>");
    expect(outline).toContain("+<n>c #id");
    for (const p of [buildSystemPrompt("A", TASK, 15), buildSystemPrompt("B", TASK, 15, "outline")]) {
      expect(p).not.toContain("read <target>");
    }
  });

  it("puts a read result at the top of the NEXT perception, counted as perception tokens", async () => {
    const seen: string[] = [];
    const model = {
      id: "m",
      pricePerMTokens: { input: 0, output: 0 },
      replies: ["read e7", "done :: Turing was born in 1912"],
      async step(input: { perception: string }) {
        seen.push(input.perception);
        return {
          text: this.replies.shift()!,
          usage: { perceptionInputTokens: input.perception.length, otherInputTokens: 0, outputTokens: 1 },
        };
      },
    };
    const pad = "\n  txt \"— padding so the stability retry never fires in unit tests —\"";
    const driver: ArmDriver = {
      arm: "A",
      textMode: "outline",
      start: async () => `doc "Alan Turing"\n  sec "Early life" +2400c #e7${pad}`,
      perceive: async () => `doc "Alan Turing"\n  sec "Early life" +2400c #e7${pad}`,
      execute: async (a) => (a.kind === "read" ? "=== TEXT OF #e7 ===\nborn 23 June 1912\n=== END TEXT ===" : undefined),
    };
    const result = await runTask(TASK, "A", {
      model: model as never,
      driver,
      judge: async () => ({ success: true, rationale: "ok" }),
      settleMs: 0,
    });
    expect(seen[0]).not.toContain("born 23 June 1912");
    expect(seen[1]!.startsWith("=== TEXT OF #e7 ===\nborn 23 June 1912")).toBe(true);
    expect(result.transcript.join("\n")).toContain("read e7 -> ok (text is at the top of the next perception)");
    expect(result.perceptionInputTokens).toBe(seen[0]!.length + seen[1]!.length);
  }, 20_000); // first token measurement loads the tokenizer (~2 s, more under load)
});

describe("runTask", () => {
  it("propagates provider quota exhaustion instead of recording a bogus failure", async () => {
    const { driver } = fakeDriver("A", ['doc "Home"\n  btn "Go" #e1']);
    const quotaModel = {
      id: "quota-model",
      pricePerMTokens: { input: 0, output: 0 },
      async step(): Promise<never> {
        throw new Error("Ollama API quota exhausted (429): session usage limit");
      },
    };
    await expect(
      runTask(TASK, "A", {
        model: quotaModel,
        driver,
        judge: async () => ({ success: true, rationale: "must never grade a quota abort" }),
      }),
    ).rejects.toThrow(/quota exhausted/);
  });

  it("aborts (throws) when the browser connection dies instead of recording a failure", async () => {
    const driver: ArmDriver = {
      arm: "A",
      start: async () => {
        throw new Error("WebSocket is not open: readyState 3 (CLOSED)");
      },
      perceive: async () => "",
      execute: async () => {},
    };
    await expect(
      runTask(TASK, "A", {
        model: new MockModel(["done :: x"]),
        driver,
        judge: async () => ({ success: false, rationale: "must never grade a dead browser" }),
        settleMs: 0,
      }),
    ).rejects.toThrow(/harness lost/);
  });

  it("aborts when the browser dies before the judge's page text is read", async () => {
    const { driver } = fakeDriver("A", ['doc "Home"\n  btn "Go" #e1']);
    driver.groundTruth = async () => {
      throw new Error("WebSocket is not open: readyState 3 (CLOSED)");
    };
    await expect(
      runTask(TASK, "A", {
        model: new MockModel(["done :: x"]),
        driver,
        judge: async () => ({ success: true, rationale: "must not grade on unblinded evidence" }),
        settleMs: 0,
      }),
    ).rejects.toThrow(/harness lost/);
  });

  it("runs perceive→act→done, accounts tokens, and grades", async () => {
    const { driver, executed } = fakeDriver("A", [
      'doc "Home"\n  btn "Go" #e1',
      'doc "Result"\n  hdg "Answer 42"',
    ]);
    const model = new MockModel(["click e1", "done :: Answer 42"]);
    const result = await runTask(TASK, "A", {
      model,
      driver,
      judge: async (_t, evidence) => ({
        success: evidence.some((e) => e.includes("done :: Answer 42")),
        rationale: "final answer matched",
      }),
      settleMs: 0,
    });

    expect(executed).toEqual(["click e1"]);
    expect(result.success).toBe(true);
    expect(result.steps).toBe(2);
    expect(result.finalAnswer).toBe("Answer 42");
    expect(result.perceptionInputTokens).toBeGreaterThan(0);
    expect(result.outputTokens).toBeGreaterThan(0);
    expect(result.usd).toBe(0);
    expect(result.transcript.join("\n")).toContain("JUDGE: SUCCESS");
  });

  it("executes only the FIRST action of a batched reply (a trailing done must not end the episode)", async () => {
    const { driver, executed } = fakeDriver("A", ['doc\n  inp "Name" #e5\n  btn "Order" #e9']);
    const batched = [
      "type e5 :: Ada",
      "click e9",
      "done :: Order submitted.",
    ].join("\n");
    const model = new MockModel([batched, "click e9", "done :: submitted for real"]);
    const result = await runTask(TASK, "A", {
      model,
      driver,
      judge: async () => ({ success: true, rationale: "ok" }),
      settleMs: 0,
    });
    expect(executed).toEqual(["type e5 :: Ada", "click e9"]);
    expect(result.finalAnswer).toBe("submitted for real");
    expect(result.steps).toBe(3);
    expect(result.transcript.join("\n")).toContain("only the first was executed");
  });

  it("feeds action errors back and stops at the step cap", async () => {
    const { driver } = fakeDriver("A", ['doc "Home"\n  btn "Go" #e1']);
    const model = new MockModel(["click eBAD"]); // repeats forever
    const result = await runTask(TASK, "A", {
      model,
      driver,
      judge: async () => ({ success: false, rationale: "never finished" }),
      maxSteps: 3,
      settleMs: 0,
    });
    expect(result.steps).toBe(3);
    expect(result.success).toBe(false);
    expect(result.transcript.join("\n")).toContain("step budget exhausted");
  });

  it("refuses Arm C and driver/arm mismatches", async () => {
    const { driver } = fakeDriver("A", ["x"]);
    const deps = {
      model: new MockModel(),
      driver,
      judge: async () => ({ success: false, rationale: "" }),
    };
    await expect(runTask(TASK, "C", deps)).rejects.toThrow(/strawman/);
    await expect(runTask(TASK, "B", deps)).rejects.toThrow(/mismatch/);
  });
});

describe("parseJudgeReply", () => {
  it("parses clean and fenced JSON", () => {
    expect(parseJudgeReply('{"success": true, "rationale": "did it"}')).toEqual({
      success: true,
      rationale: "did it",
    });
    expect(
      parseJudgeReply('Here you go:\n```json\n{"success": false, "rationale": "nope"}\n```'),
    ).toEqual({ success: false, rationale: "nope" });
  });

  it("grades failure on garbage", () => {
    const r = parseJudgeReply("I think it went fine!");
    expect(r.success).toBe(false);
    expect(r.rationale).toContain("unparseable");
  });
});

function fakeResult(over: Partial<TaskResult>): TaskResult {
  return {
    taskId: "t",
    arm: "A",
    success: true,
    judgeRationale: "ok",
    steps: 3,
    perceptionInputTokens: 100,
    otherInputTokens: 50,
    outputTokens: 20,
    wallClockMs: 1000,
    usd: 0,
    transcript: [],
    ...over,
  };
}

describe("task report", () => {
  const results: TaskResult[] = [
    fakeResult({ taskId: "t1", arm: "A", perceptionInputTokens: 100, success: true }),
    fakeResult({ taskId: "t1", arm: "B", perceptionInputTokens: 400, success: true }),
    fakeResult({ taskId: "t2", arm: "A", perceptionInputTokens: 200, success: true }),
    fakeResult({ taskId: "t2", arm: "B", perceptionInputTokens: 500, success: false }),
  ];

  it("summarizes per arm with Wilson intervals", () => {
    const s = summarizeTasks(results);
    const a = s.find((x) => x.arm === "A")!;
    const b = s.find((x) => x.arm === "B")!;
    expect(a.successes).toBe(2);
    expect(b.successes).toBe(1);
    expect(a.medianPerceptionTokens).toBe(150);
    expect(b.medianPerceptionTokens).toBe(450);
    expect(a.prop.low).toBeGreaterThan(0);
    expect(a.prop.high).toBeLessThanOrEqual(1);
  });

  it("decides the gate on median perception tokens and the 3-point margin", () => {
    const g = taskGate(summarizeTasks(results));
    expect(g.tokenReductionPct).toBeCloseTo(66.7, 0);
    expect(g.tokenPass).toBe(true);
    expect(g.successPass).toBe(true); // A is ahead of B
    expect(g.pass).toBe(true);
  });

  it("counts the token saving against Playwright's pages without references", () => {
    const rs = results.map((r) => (r.arm === "B" ? { ...r, plainPerceptionTokens: r.perceptionInputTokens / 2 } : r));
    const g = taskGate(summarizeTasks(rs), rs);
    expect(g.tokenReductionPct).toBeCloseTo((1 - 150 / 225) * 100, 5);
    expect(g.detail).toContain("'s pages without references (66.7% vs what B read)");
    const md = renderTaskMarkdown(rs, { model: "m", judgeModel: "j", dateISO: "2026-12-25", maxSteps: 15 });
    expect(md).toContain("come to **225** tokens for the median task");
  });

  it("renders markdown + csv containing the essentials", () => {
    const md = renderTaskMarkdown(results, {
      model: "m",
      judgeModel: "j",
      dateISO: "2026-07-19",
      maxSteps: 15,
      notes: ["test note"],
    });
    expect(md).toContain("Gate (A vs B)");
    expect(md).toContain("PASS");
    expect(md).toContain("t2");
    const csv = renderTaskCsv(results);
    expect(csv.split("\n")[0]).toContain("perceptionInputTokens");
    expect(csv).toContain("t1,A,true");
  });
});

/* ---------------------------------------------------------------------------
 * Paired statistics — the arms run the SAME tasks, so the success difference is
 * a paired quantity. These tests pin the properties that make the gate honest.
 * ------------------------------------------------------------------------- */

describe("paired statistics", () => {
  it("builds the discordance table from per-task outcome pairs", () => {
    const t = pairedTable([
      { a: true, b: true },
      { a: true, b: false },
      { a: true, b: false },
      { a: false, b: true },
      { a: false, b: false },
    ]);
    expect(t).toEqual({ bothSuccess: 1, onlyA: 2, onlyB: 1, bothFail: 1, n: 5 });
  });

  it("McNemar: no discordant pairs means no evidence of a difference (p=1)", () => {
    expect(mcnemarExactP(0, 0)).toBe(1);
    // Perfectly split discordance is also maximally uninformative.
    expect(mcnemarExactP(5, 5)).toBe(1);
  });

  it("McNemar: one-sided discordance drives p down as evidence accumulates", () => {
    const p3 = mcnemarExactP(3, 0);
    const p8 = mcnemarExactP(8, 0);
    expect(p3).toBeCloseTo(0.25, 5); // 2 * 0.5^3
    expect(p8).toBeLessThan(p3);
    expect(p8).toBeLessThan(0.01);
  });

  it("McNemar is symmetric in its arguments", () => {
    expect(mcnemarExactP(2, 7)).toBeCloseTo(mcnemarExactP(7, 2), 12);
  });

  it("uses the pairing: identical marginals give a tighter interval when the arms agree", () => {
    // Both datasets have IDENTICAL marginals — each arm scores 18/20, so any
    // unpaired analysis reports exactly the same thing for both. They differ
    // only in WHICH tasks each arm got right, which is precisely the
    // information a paired analysis is supposed to use.
    const agree = [
      ...Array.from({ length: 18 }, () => ({ a: true, b: true })),
      ...Array.from({ length: 2 }, () => ({ a: false, b: false })), // 0 discordant
    ];
    const disagree = [
      ...Array.from({ length: 16 }, () => ({ a: true, b: true })),
      ...Array.from({ length: 2 }, () => ({ a: true, b: false })),
      ...Array.from({ length: 2 }, () => ({ a: false, b: true })), // 4 discordant
    ];
    const wAgree = pairedDifference(agree);
    const wDisagree = pairedDifference(disagree);

    // Same point estimate and same per-arm rates…
    expect(wAgree.diff).toBe(0);
    expect(wDisagree.diff).toBe(0);
    expect(wAgree.pA).toBeCloseTo(wDisagree.pA, 12);
    expect(wilsonInterval(18, 20).p).toBeCloseTo(wAgree.pA, 12);

    // …but perfect agreement is stronger evidence of equivalence, so its
    // interval must be strictly narrower.
    expect(wAgree.high - wAgree.low).toBeLessThan(wDisagree.high - wDisagree.low);
    expect(wAgree.p).toBe(1);
  });

  it("reports an interval that admits a real regression when discordance is one-sided", () => {
    const pairs = [
      ...Array.from({ length: 14 }, () => ({ a: true, b: true })),
      ...Array.from({ length: 6 }, () => ({ a: false, b: true })), // B wins 6, A wins 0
    ];
    const r = pairedDifference(pairs);
    expect(r.diff).toBeCloseTo(-0.3, 5);
    expect(r.high).toBeLessThan(0); // the interval excludes "no difference"
    expect(r.p).toBeLessThan(0.05);
  });

  it("never reports a zero-width interval from sparse data", () => {
    // Regression: the raw Newcombe phi estimate hits +/-1 whenever a discordant
    // cell is empty, collapsing the interval to zero width. A 2-pair pilot
    // really did render "95% CI [0.0, 0.0]" — a claim of perfect certainty
    // from two observations. Any tiny sample must yield a WIDE interval.
    const tiny = pairedDifference([
      { a: true, b: true },
      { a: false, b: false },
    ]);
    expect(tiny.diff).toBe(0);
    expect(tiny.high - tiny.low).toBeGreaterThan(0.5);

    // Same shape at every small size with zero discordance.
    for (const n of [2, 4, 6, 10]) {
      const pairs = Array.from({ length: n }, (_, i) => ({ a: i > 0, b: i > 0 }));
      const r = pairedDifference(pairs);
      expect(r.high - r.low).toBeGreaterThan(0);
    }
  });

  it("the sparse-cell correction fades as the sample grows", () => {
    // The adjustment must not permanently inflate large-sample intervals: with
    // the same 10% failure rate, the interval keeps shrinking with n.
    const build = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ a: i >= n / 10, b: i >= n / 10 }));
    const w = (n: number) => {
      const r = pairedDifference(build(n));
      return r.high - r.low;
    };
    expect(w(200)).toBeLessThan(w(50));
    expect(w(50)).toBeLessThan(w(20));
  });

  it("power check: small N cannot resolve a 3-point margin", () => {
    // The gate's margin is 3 points. At n=10 the achievable half-width is far
    // wider than that — this is exactly the honesty the report must state.
    expect(pairedHalfWidthAt(10)).toBeGreaterThan(0.03);
    // More tasks tighten it monotonically.
    expect(pairedHalfWidthAt(200)).toBeLessThan(pairedHalfWidthAt(50));
    expect(pairedHalfWidthAt(50)).toBeLessThan(pairedHalfWidthAt(10));
  });

  it("gate flags an underpowered PASS instead of letting it stand unqualified", () => {
    // Arms tie 4/5 each but disagree on which task they lost: Δ = 0 clears the
    // margin, yet 2 discordant pairs cannot rule out a large regression.
    const results: TaskResult[] = [
      fakeResult({ taskId: "p1", arm: "A", success: true, perceptionInputTokens: 100 }),
      fakeResult({ taskId: "p1", arm: "B", success: true, perceptionInputTokens: 400 }),
      fakeResult({ taskId: "p2", arm: "A", success: true, perceptionInputTokens: 100 }),
      fakeResult({ taskId: "p2", arm: "B", success: false, perceptionInputTokens: 400 }),
      fakeResult({ taskId: "p3", arm: "A", success: false, perceptionInputTokens: 100 }),
      fakeResult({ taskId: "p3", arm: "B", success: true, perceptionInputTokens: 400 }),
    ];
    const g = taskGate(summarizeTasks(results), results);
    expect(g.successDelta).toBe(0);
    expect(g.successPass).toBe(true);
    expect(g.underpowered).toBe(true);
    expect(g.paired!.table.onlyA).toBe(1);
    expect(g.paired!.table.onlyB).toBe(1);
    expect(g.detail).toContain("UNDERPOWERED");
  });

  it("only pairs tasks that ran BOTH arms", () => {
    const results: TaskResult[] = [
      fakeResult({ taskId: "both", arm: "A", success: true }),
      fakeResult({ taskId: "both", arm: "B", success: true }),
      fakeResult({ taskId: "orphan", arm: "A", success: false }), // no B counterpart
    ];
    const g = taskGate(summarizeTasks(results), results);
    expect(g.paired!.table.n).toBe(1);
  });
});

/* ---------------------------------------------------------------------------
 * Failure taxonomy — separates "the format failed" from "the site was down".
 * ------------------------------------------------------------------------- */

describe("failure taxonomy", () => {
  it("does not classify successes", () => {
    expect(classifyFailure(fakeResult({ success: true }))).toBeUndefined();
  });

  it("attributes action failures to addressing (the format's own evidence)", () => {
    const r = fakeResult({
      success: false,
      transcript: ["step 1: click e9 -> ERROR: element id not present in the current snapshot"],
    });
    expect(classifyFailure(r)).toBe("addressing");
  });

  it("attributes site outages to the site, not to either arm", () => {
    const r = fakeResult({
      success: false,
      transcript: ["--- step 1 ---", "503 Service Temporarily Unavailable"],
    });
    expect(classifyFailure(r)).toBe("site-error");
  });

  it("counts repeated rejected-target actions as addressing, even with a final answer", () => {
    // Shape seen in the Claude sweep: the agent keeps trying to click a
    // collapse sentinel the grammar rejects, then gives up with an answer.
    const stuck = (n: number) =>
      Array.from({ length: n }, (_, i) => [
        `model> The category list is collapsed, so I'll expand it.\n\nclick e17~more0`,
        `step ${i + 1}: (no valid action line in your reply — reply with exactly one action)`,
      ]).flat();
    const r = fakeResult({ success: false, finalAnswer: "could not find it", transcript: stuck(3) });
    expect(rejectedTargetSteps(r.transcript)).toBe(3);
    expect(classifyFailure(r)).toBe("addressing");

    // An empty-name role target counts the same way.
    const b = fakeResult({
      success: false,
      transcript: [
        `model> Unnamed spinbutton.\n\ntype spinbutton "" :: 42`,
        "step 1: (no valid action line in your reply — reply with exactly one action)",
        `model> Again.\n\ntype spinbutton "" :: 42`,
        "step 2: (no valid action line in your reply — reply with exactly one action)",
        "step budget exhausted",
      ],
    });
    expect(classifyFailure(b)).toBe("addressing");
  });

  it("does not treat one malformed reply or plain prose as addressing", () => {
    const r = fakeResult({
      success: false,
      finalAnswer: "12",
      transcript: [
        `model> I think the answer is twelve.`,
        "step 1: (no valid action line in your reply — reply with exactly one action)",
        `model> click e17~more0`,
        "step 2: (no valid action line in your reply — reply with exactly one action)",
      ],
    });
    expect(rejectedTargetSteps(r.transcript)).toBe(1);
    expect(classifyFailure(r)).toBe("wrong-answer");
  });

  it("does not mistake a 503 inside page content (an ISBN) for a site error", () => {
    const r = fakeResult({
      success: false,
      transcript: [`- link "Borrow": /url: /borrow/ia/isbn_9781892005038?ref=ol`, "step 1: type searchbox \"Search\" :: Dune -> ok"],
    });
    expect(classifyFailure(r)).not.toBe("site-error");
    const real = fakeResult({ success: false, transcript: ["HTTP 503 Service Unavailable"] });
    expect(classifyFailure(real)).toBe("site-error");
    const net = fakeResult({ success: false, transcript: ["step 2: click e3 -> ERROR: net::ERR_CONNECTION_RESET"] });
    expect(classifyFailure(net)).toBe("site-error");
  });

  it("separates a wrong answer from a perception failure", () => {
    const r = fakeResult({
      success: false,
      finalAnswer: "rfc-editor.org",
      transcript: ["step 1: click e5 -> ok"],
    });
    expect(classifyFailure(r)).toBe("wrong-answer");
  });

  it("harness/judge errors outrank every other signal", () => {
    const r = fakeResult({
      success: false,
      judgeRationale: "judge error: Ollama API 429",
      transcript: ["step 1: click e5 -> ERROR: nope", "503"],
    });
    expect(classifyFailure(r)).toBe("harness-error");
  });

  it("groups failures per arm for the report", () => {
    const tax = failureTaxonomy([
      fakeResult({ taskId: "x", arm: "A", success: false, transcript: ["-> ERROR: no such id"] }),
      fakeResult({ taskId: "y", arm: "A", success: false, transcript: ["503 Service Temporarily Unavailable"] }),
      fakeResult({ taskId: "z", arm: "B", success: true }),
    ]);
    expect(tax.get("A")!.get("addressing")).toEqual(["x"]);
    expect(tax.get("A")!.get("site-error")).toEqual(["y"]);
    expect(tax.has("B")).toBe(false);
  });
});

/* ---------------------------------------------------------------------------
 * BudgetGuard — a hard ceiling, enforced BEFORE a request can overshoot it.
 * ------------------------------------------------------------------------- */

describe("BudgetGuard", () => {
  it("refuses an unbounded budget (that is the footgun it exists to prevent)", () => {
    expect(() => new BudgetGuard(Number.POSITIVE_INFINITY)).toThrow(/finite positive/);
    expect(() => new BudgetGuard(0)).toThrow(/finite positive/);
    expect(() => new BudgetGuard(-1)).toThrow(/finite positive/);
  });

  it("blocks a request whose WORST case would breach the cap", () => {
    const g = new BudgetGuard(1);
    g.record(0.9, 1000, 100);
    // 0.9 spent + a request that could cost 0.2 exceeds the $1 cap.
    expect(() => g.assertHeadroom(0.2, "step")).toThrow(/budget exhausted/);
    // A request that fits is allowed.
    expect(() => g.assertHeadroom(0.05, "step")).not.toThrow();
  });

  it("reports spend so an aborted sweep can be resumed knowingly", () => {
    const g = new BudgetGuard(3);
    g.record(costUsd(1_000_000, 0, { input: 0.2, output: 0.7 }), 1_000_000, 0);
    const s = g.snapshot();
    expect(s.spentUsd).toBeCloseTo(0.2, 6);
    expect(s.remainingUsd).toBeCloseTo(2.8, 6);
    expect(s.calls).toBe(1);
    expect(s.inputTokens).toBe(1_000_000);
  });

  it("costUsd prices input and output independently", () => {
    expect(costUsd(1_000_000, 1_000_000, { input: 0.2, output: 0.7 })).toBeCloseTo(0.9, 6);
  });
});

describe("OpenAI cost projection", () => {
  it("refuses a model with no known price rather than defaulting to free", () => {
    const budget = new BudgetGuard(3);
    expect(() => new OpenAIModel("some-unlisted-model", { budget })).toThrow(/no price known/);
  });

  it("projects a worst case that scales with tasks, steps, and arms", () => {
    const base = {
      tasks: 50,
      arms: 2,
      maxSteps: 15,
      medianPerceptionTokensPerStep: 5000,
      otherInputTokensPerStep: 700,
      maxOutputTokensPerStep: 1024,
      agentPrice: { input: 0.2, output: 0.7 },
      judgeInputTokens: 24_000,
      judgeOutputTokens: 300,
      judgePrice: { input: 0.2, output: 0.7 },
    };
    const p = projectSweepCostUsd(base);
    expect(p.episodes).toBe(100);
    expect(p.totalUsd).toBeCloseTo(p.agentUsd + p.judgeUsd, 10);
    // Doubling the task count doubles the projection.
    const doubled = projectSweepCostUsd({ ...base, tasks: 100 });
    expect(doubled.totalUsd).toBeCloseTo(p.totalUsd * 2, 6);
  });
});

/* ---------------------------------------------------------------------------
 * Judge blinding — the judge must not be able to tell the arms apart from the
 * page evidence, or the format confound lands straight on the success metric.
 * ------------------------------------------------------------------------- */

describe("judge blinding", () => {
  function blindableDriver(arm: "A" | "B", perception: string, neutral: string) {
    const pad = "\n  txt \"— padding so the stability retry never fires in unit tests —\"";
    return {
      arm,
      async start() {
        return perception + pad;
      },
      async perceive() {
        return perception + pad;
      },
      async execute() {},
      async groundTruth() {
        return neutral;
      },
    } as ArmDriver;
  }

  it("grades from the arm-neutral rendering, not the arm's own perception", async () => {
    const seen: string[] = [];
    const result = await runTask(TASK, "A", {
      model: new MockModel(["done :: 42"]),
      driver: blindableDriver("A", 'doc "Home"\n  hdg "Answer 42" #e1', "NEUTRAL PAGE TEXT"),
      judge: async (_t, _e, finalPerception) => {
        seen.push(finalPerception);
        return { success: true, rationale: "ok" };
      },
    });
    expect(seen[0]).toBe("NEUTRAL PAGE TEXT");
    expect(seen[0]).not.toContain("#e1"); // no arm-A fingerprint reached the judge
    expect(result.judgeBlinded).toBe(true);
  });

  it("both arms hand the judge identically-shaped evidence", async () => {
    const neutral = "Answer 42";
    const seen: Record<string, string> = {};
    for (const arm of ["A", "B"] as const) {
      const perception = arm === "A" ? 'doc "Home"\n  hdg "Answer 42" #e1' : '- heading "Answer 42"';
      await runTask(TASK, arm, {
        model: new MockModel(["done :: 42"]),
        driver: blindableDriver(arm, perception, neutral),
        judge: async (_t, _e, finalPerception) => {
          seen[arm] = finalPerception;
          return { success: true, rationale: "ok" };
        },
      });
    }
    expect(seen.A).toBe(seen.B);
  });

  it("records the fallback when the neutral rendering is unavailable", async () => {
    const { driver } = fakeDriver("A", ['doc "Home"\n  hdg "Answer 42"']); // no groundTruth
    const result = await runTask(TASK, "A", {
      model: new MockModel(["done :: 42"]),
      driver,
      judge: async () => ({ success: true, rationale: "ok" }),
    });
    expect(result.judgeBlinded).toBe(false);
    expect(result.transcript.join("\n")).toContain("NOT blinded");
  });

  it("falls back rather than crashing when ground-truth extraction throws", async () => {
    const base = blindableDriver("A", 'doc "Home"\n  hdg "x"', "");
    const driver: ArmDriver = {
      ...base,
      async groundTruth(): Promise<string> {
        throw new Error("Runtime.evaluate failed");
      },
    };
    const result = await runTask(TASK, "A", {
      model: new MockModel(["done :: 42"]),
      driver,
      judge: async () => ({ success: true, rationale: "ok" }),
    });
    expect(result.judgeBlinded).toBe(false);
    expect(result.transcript.join("\n")).toContain("ground-truth extraction failed");
  });
});
