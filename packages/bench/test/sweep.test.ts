/** The parts the large sweep depends on: known answers, families, providers, clean stops. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { BudgetGuard } from "../src/budget.js";
import { makeModel } from "../src/providers.js";
import { clusteredInterval, pairedDifference } from "../src/stats.js";
import { renderTaskMarkdown, summarizeTasks, taskGate } from "../src/task-report.js";
import { containsAnswer, MockModel, runTask, type ArmDriver, type Task, type TaskResult } from "../src/task-runner.js";

const TASK: Task = { id: "t", goal: "g", startUrl: "https://example.test/", successRubric: "r", family: "f", answer: "1912" };
const driver = (): ArmDriver => ({ arm: "A", start: async () => 'doc "Home"', perceive: async () => 'doc "Home"', execute: async () => {} });
const PAGE = "word ".repeat(400);

let server: Server | undefined;
afterEach(() => void server?.close());
/** A stand-in for a model server: answers every request with `reply`. */
async function serve(reply: (body: Record<string, unknown>) => { status?: number; json: unknown }): Promise<{ url: string; bodies: Record<string, unknown>[] }> {
  const bodies: Record<string, unknown>[] = [];
  server = createServer((req, res) => {
    let s = "";
    req.on("data", (d) => (s += d));
    req.on("end", () => {
      bodies.push(JSON.parse(s) as Record<string, unknown>);
      const r = reply(bodies.at(-1)!);
      res.writeHead(r.status ?? 200, { "Content-Type": "application/json" }).end(JSON.stringify(r.json));
    });
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, bodies };
}
const chat = (prompt: number) => ({ json: { choices: [{ message: { content: "done :: 1912" } }], usage: { prompt_tokens: prompt, completion_tokens: 5 } } });

describe("containsAnswer", () => {
  it.each([
    ["He was born in 1912.", "1912", true],
    ["Population: 1,234,567", "1234567", true],
    ["By José Valim", "Jose Valim", true],
    ["It’s gone!", "It's gone!", true],
    ["$100.00 is due", "$100.00", true],
    ["19 results", "1912", false],
    ["there are 119 books", "19", false],
    ["£51.77", "1.77", false],
    ["", "x", false],
  ])("%j has %j: %s", (text, answer, want) => expect(containsAnswer(text, answer)).toBe(want));
});

describe("clusteredInterval", () => {
  const pair = (family: string, a: boolean, b: boolean) => ({ family, a, b });
  it("is wider than the plain one when a whole family fails in one arm", () => {
    const pairs = Array.from({ length: 200 }, (_, i) => pair(`f${i % 10}`, i % 10 !== 0, true));
    const c = clusteredInterval(pairs);
    expect(c.families).toBe(10);
    expect(c.low).toBeLessThan(pairedDifference(pairs).low);
  });
  it("is close to the plain one when failures do not follow families", () => {
    const pairs = Array.from({ length: 400 }, (_, i) => pair(`f${i % 40}`, i % 21 !== 0, i % 23 !== 0));
    const c = clusteredInterval(pairs);
    const p = pairedDifference(pairs);
    expect(Math.abs(c.low - p.low)).toBeLessThan(0.02);
    expect(Math.abs(c.high - p.high)).toBeLessThan(0.02);
  });
  it("gives the same numbers each time", () => {
    const pairs = Array.from({ length: 60 }, (_, i) => pair(`f${i % 6}`, i % 7 !== 0, i % 5 !== 0));
    expect(clusteredInterval(pairs)).toEqual(clusteredInterval(pairs));
  });
});

describe("a sweep stops instead of recording failures", () => {
  it.each(["budget exhausted: x", "X API auth failed (401)", "X model setup: not found (404)", "X API quota exhausted (429)"])("on: %s", async (msg) => {
    const model = { id: "m", pricePerMTokens: { input: 0, output: 0 }, step: async (): Promise<never> => { throw new Error(msg); } };
    await expect(runTask(TASK, "A", { model, driver: driver(), judge: async () => ({ success: true, rationale: "" }), settleMs: 0 })).rejects.toThrow(msg);
  });
  it("but a request the model refuses is still a failed episode", async () => {
    const model = { id: "m", pricePerMTokens: { input: 0, output: 0 }, step: async (): Promise<never> => { throw new Error("X API rejected the request (400): too long"); } };
    const r = await runTask(TASK, "A", { model, driver: driver(), judge: async () => ({ success: false, rationale: "no answer" }), settleMs: 0 });
    expect(r.success).toBe(false);
  });
});

describe("makeModel", () => {
  const budget = (): BudgetGuard => new BudgetGuard(1);
  const req = { system: "s", perception: PAGE, history: [] };

  it("does not run a paid endpoint without a price, a key name or an address", () => {
    const url = "https://models.example.com/v1";
    expect(() => makeModel("compat", "m", { budget: budget(), baseUrl: url, keyEnv: "K" })).toThrow(/price/);
    expect(() => makeModel("compat", "m", { budget: budget(), baseUrl: url, price: { input: 1, output: 1 } })).toThrow(/key-env/);
    expect(() => makeModel("compat", "m", { budget: budget() })).toThrow(/base-url/);
    // A name that only looks local is not local.
    expect(() => makeModel("compat", "m", { budget: budget(), baseUrl: "https://localhost.example.com/v1" })).toThrow(/key-env/);
  });
  it("uses a server on this machine with neither", async () => {
    const s = await serve(() => chat(420));
    const r = await makeModel("compat", "m", { budget: budget(), baseUrl: s.url }).step(req);
    expect(r.text).toBe("done :: 1912");
    expect(r.usage.perceptionInputTokens + r.usage.otherInputTokens).toBe(420);
    expect(s.bodies[0]).toMatchObject({ model: "m", max_tokens: 4096, temperature: 0 });
  });
  it("says so when the server cut the prompt", async () => {
    const s = await serve(() => chat(100));
    await expect(makeModel("compat", "m", { budget: budget(), baseUrl: s.url }).step(req)).rejects.toThrow(/model setup: the server read 100 of about 4\d\d/);
  });
  it("counts spending against the cap, before and after a call", async () => {
    const s = await serve(() => chat(420));
    const b = budget();
    await makeModel("compat", "m", { budget: b, baseUrl: s.url, price: { input: 100, output: 100 } }).step(req);
    expect(b.spentUsd).toBeCloseTo(0.0425);
    await expect(makeModel("compat", "m", { budget: b, baseUrl: s.url, price: { input: 1e4, output: 0 } }).step(req)).rejects.toThrow(/budget exhausted/);
    expect(s.bodies).toHaveLength(1);
  });
  it("stops at once on a model that is not there", async () => {
    const s = await serve(() => ({ status: 404, json: { error: "no such model" } }));
    await expect(makeModel("compat", "nope", { budget: budget(), baseUrl: s.url }).step(req)).rejects.toThrow(/model setup: nope was not found/);
    expect(s.bodies).toHaveLength(1);
  });
});

describe("the report", () => {
  const result = (taskId: string, arm: "A" | "B", over: Partial<TaskResult>): TaskResult => ({
    taskId, arm, success: true, judgeRationale: "", steps: 1, perceptionInputTokens: arm === "A" ? 10 : 100, otherInputTokens: 0, outputTokens: 0,
    wallClockMs: 0, usd: 0, judgeBlinded: true, transcript: [], ...over,
  });
  it("lets the wider interval decide whether the run was large enough", () => {
    // One family of ten is lost in Arm A: 400 tasks, but only 10 kinds of task.
    const rs = Array.from({ length: 400 }, (_, i) => i).flatMap((i) => [
      result(`t${i}`, "A", { family: `f${i % 10}`, success: i % 10 !== 0 || i % 4 !== 0 }),
      result(`t${i}`, "B", { family: `f${i % 10}` }),
    ]);
    const g = taskGate(summarizeTasks(rs), rs);
    expect(g.clustered!.families).toBe(10);
    expect(g.underpowered).toBe(true);
    expect(g.detail).toContain("allowing for 10 task families");
  });
  it("lists where the judge and the known answer disagree", () => {
    const md = renderTaskMarkdown(
      [result("x", "A", { answerMatch: false }), result("x", "B", { answerMatch: true, success: false }), result("y", "A", { answerMatch: true }), result("y", "B", { answerMatch: true })],
      { model: "m", judgeModel: "j", dateISO: "2026-12-24", maxSteps: 15 },
    );
    expect(md).toContain("A 1/2, B 2/2");
    expect(md).toContain("passed an answer without the known text: 1 (x-A)");
    expect(md).toContain("(often: the page was not visited): 1 (x-B)");
  });
  it("records the family and the match with the known answer", async () => {
    const r = await runTask(TASK, "A", { model: new MockModel(["done :: in 1912"]), driver: driver(), judge: async () => ({ success: true, rationale: "" }), settleMs: 0 });
    expect(r).toMatchObject({ family: "f", answerMatch: true });
  });
});

describe("sweep-tasks.json", () => {
  const read = (f: string): Task[] => JSON.parse(readFileSync(new URL(`../tasks/${f}`, import.meta.url), "utf8")) as Task[];
  const tasks = read("sweep-tasks.json");
  it("has enough tasks, all different, none from the set the fixes were made on", () => {
    expect(tasks.length).toBeGreaterThanOrEqual(400);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(tasks.length);
    const old = new Set(read("live-tasks.json").map((t) => t.goal));
    expect(tasks.filter((t) => old.has(t.goal))).toEqual([]);
  });
  it("gives every task a family and an answer that its goal does not give away", () => {
    for (const t of tasks) {
      expect(t.family && t.answer && t.successRubric.includes(t.answer), t.id).toBeTruthy();
      // Widgets name the option or code to use; there the action is the test.
      if (t.family !== "widgets") expect(containsAnswer(t.goal, t.answer!), t.id).toBe(false);
    }
  });
  it("has a fair mix in any first part", () => {
    const share = (ts: Task[]): number => ts.filter((t) => t.family!.startsWith("wiki-")).length / ts.length;
    expect(Math.abs(share(tasks.slice(0, 200)) - share(tasks))).toBeLessThan(0.06);
  });
});
