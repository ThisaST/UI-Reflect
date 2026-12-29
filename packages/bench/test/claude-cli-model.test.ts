/** ClaudeCliModel without the CLI: what is asked, what is counted, and which failures stop a sweep. */
import { describe, expect, it } from "vitest";
import { BudgetGuard } from "../src/budget.js";
import { ClaudeCliModel, type CliReply } from "../src/claude-cli-model.js";
import { SWEEP_STOP_RE } from "../src/task-runner.js";

const req = { system: "You are a web agent.", perception: 'btn "Submit" #e3', history: ["step 1: click e1 -> ok"] };
const good: CliReply = {
  is_error: false, result: "click e3\n", usage: { input_tokens: 600, cache_read_input_tokens: 100, output_tokens: 20 },
  modelUsage: { "claude-sonnet-5-6": {} },
};
function model(reply: CliReply, budget = new BudgetGuard(1)) {
  const calls: Array<{ args: string[]; stdin: string }> = [];
  const m = new ClaudeCliModel("claude-sonnet-5-6", { budget, run: async (args, stdin) => { calls.push({ args, stdin }); return reply; } });
  return { m, calls, budget };
}

describe("ClaudeCliModel", () => {
  it("asks with our system prompt, no tools, and the page on stdin", async () => {
    const { m, calls } = model(good);
    expect((await m.step(req)).text).toBe("click e3");
    const { args, stdin } = calls[0]!;
    expect(args[args.indexOf("--system-prompt") + 1]).toBe(req.system);
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("");
    expect(stdin).toContain(req.perception);
    expect(stdin).toContain(req.history[0]);
  });
  it("counts every billed input token once and caps the list price", async () => {
    const { m, budget } = model(good);
    const { usage } = await m.step(req);
    expect(usage.perceptionInputTokens + usage.otherInputTokens).toBe(700);
    expect(usage.outputTokens).toBe(20);
    expect(budget.spentUsd).toBeCloseTo((700 * 2 + 20 * 10) / 1e6, 10);
    await expect(model(good, new BudgetGuard(0.01)).m.step(req)).rejects.toThrow(SWEEP_STOP_RE);
  });
  it("stops the sweep at a plan limit, a lost login or a second model", async () => {
    for (const result of ["Claude AI usage limit reached|1767000000", "You've hit your session limit · resets 10:50pm", "Please log in: OAuth token has expired"])
      await expect(model({ is_error: true, result }).m.step(req)).rejects.toThrow(SWEEP_STOP_RE);
    await expect(model({ ...good, modelUsage: { "claude-sonnet-5-6": {}, "claude-opus-5-6": {} } }).m.step(req)).rejects.toThrow(SWEEP_STOP_RE);
  });
});
