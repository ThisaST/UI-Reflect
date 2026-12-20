/**
 * AnthropicModel unit tests — no network. A fake MessagesClient stands in for
 * the SDK so request shape, budget enforcement, token accounting, refusal
 * handling and error classification are all checked offline.
 */

import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { AnthropicModel, classifyError, type MessagesClient } from "../src/anthropic-model.js";
import { BudgetGuard } from "../src/budget.js";

function fakeMessage(over: Partial<Anthropic.Message> & { usage?: Partial<Anthropic.Usage> } = {}): Anthropic.Message {
  const { usage, ...rest } = over;
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [{ type: "text", text: "click #e3", citations: null }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: 1000,
      output_tokens: 200,
      cache_creation_input_tokens: null,
      cache_read_input_tokens: null,
      ...usage,
    },
    ...rest,
  } as unknown as Anthropic.Message;
}

function fakeClient(reply: Anthropic.Message | Error): MessagesClient & { calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        if (reply instanceof Error) throw reply;
        return reply;
      },
    },
  };
}

const req = {
  system: "You are a web agent.",
  perception: "button Submit #e3\nlink Home #e4",
  history: ["step 1: click #e1 -> ok"],
};

describe("AnthropicModel", () => {
  it("requires a known price and a budget", () => {
    expect(() => new AnthropicModel("claude-unknown", { budget: new BudgetGuard(1) })).toThrow(/no price known/);
    expect(
      () => new AnthropicModel("claude-opus-5-5", { budget: undefined as unknown as BudgetGuard }),
    ).toThrow(/BudgetGuard is required/);
  });

  it("sends effort, no sampling params, and the perception in one user turn", async () => {
    const client = fakeClient(fakeMessage());
    const m = new AnthropicModel("claude-opus-5-5", { budget: new BudgetGuard(10), client, effort: "high" });
    const res = await m.step(req);
    expect(res.text).toBe("click #e3");
    const p = client.calls[0]!;
    expect(p.model).toBe("claude-opus-5-5");
    expect(p.output_config).toEqual({ effort: "high" });
    expect(p.system).toBe(req.system);
    expect("temperature" in p).toBe(false);
    expect("thinking" in p).toBe(false);
    expect(p.messages).toHaveLength(1);
    const content = p.messages[0]!.content as string;
    expect(content).toContain("=== PREVIOUS STEPS ===");
    expect(content).toContain(req.perception);
  });

  it("splits billed input proportionally so perception + other == billed", async () => {
    const client = fakeClient(fakeMessage({ usage: { input_tokens: 900, cache_read_input_tokens: 100, output_tokens: 50 } }));
    const m = new AnthropicModel("claude-opus-5-5", { budget: new BudgetGuard(10), client });
    const { usage } = await m.step(req);
    expect(usage.perceptionInputTokens + usage.otherInputTokens).toBe(1000);
    expect(usage.perceptionInputTokens).toBeGreaterThan(0);
    expect(usage.perceptionInputTokens).toBeLessThan(1000);
    expect(usage.outputTokens).toBe(50);
  });

  it("records billed spend on the shared budget", async () => {
    const budget = new BudgetGuard(10);
    const client = fakeClient(fakeMessage({ usage: { input_tokens: 1_000_000, output_tokens: 100_000 } }));
    const m = new AnthropicModel("claude-opus-5-5", { budget, client });
    await m.step(req);
    // $4/M in + $20/M out
    expect(budget.spentUsd).toBeCloseTo(4 + 2, 6);
    expect(budget.snapshot().calls).toBe(1);
  });

  it("refuses to send a request whose worst case breaches the cap", async () => {
    const client = fakeClient(fakeMessage());
    // 16k output allowance at $20/M = $0.32 worst case > $0.10 cap
    const m = new AnthropicModel("claude-opus-5-5", { budget: new BudgetGuard(0.1), client });
    await expect(m.step(req)).rejects.toThrow(/budget exhausted/);
    expect(client.calls).toHaveLength(0);
  });

  it("turns a refusal into an explicit REFUSAL step instead of an empty reply", async () => {
    const client = fakeClient(
      fakeMessage({
        content: [],
        stop_reason: "refusal",
        stop_details: { type: "refusal", category: "cyber", explanation: null },
      } as unknown as Partial<Anthropic.Message>),
    );
    const m = new AnthropicModel("claude-opus-5-5", { budget: new BudgetGuard(10), client });
    const res = await m.step(req);
    expect(res.text).toMatch(/^REFUSAL/);
    expect(res.text).toContain("cyber");
  });
});

describe("classifyError", () => {
  const h = new Headers();
  // Real API errors carry a JSON body; the SDK builds .message from it.
  const body = (type: string, message: string) => ({ type: "error", error: { type, message } });
  it("maps auth failures without echoing any key", () => {
    const e = classifyError(new Anthropic.AuthenticationError(401, body("authentication_error", "invalid x-api-key"), undefined, h));
    expect(e.message).toMatch(/auth failed/);
    expect(e.message).not.toMatch(/sk-ant/);
  });

  it("maps credit exhaustion and surviving 429s to the quota-abort path", () => {
    const credit = classifyError(
      new Anthropic.BadRequestError(
        400,
        body("invalid_request_error", "Your credit balance is too low to access the Anthropic API."),
        undefined,
        h,
      ),
    );
    expect(credit.message).toMatch(/quota exhausted/);
    const rl = classifyError(new Anthropic.RateLimitError(429, body("rate_limit_error", "Number of requests exceeded"), undefined, h));
    expect(rl.message).toMatch(/quota exhausted/);
  });

  it("maps other 400s to a permanent rejection", () => {
    const e = classifyError(new Anthropic.BadRequestError(400, body("invalid_request_error", "max_tokens: too large"), undefined, h));
    expect(e.message).toMatch(/rejected the request/);
  });
});
