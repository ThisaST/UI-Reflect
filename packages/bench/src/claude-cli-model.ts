/**
 * ClaudeCliModel — AgentModel on the machine's Claude login, for a sweep without
 * an API key. Every step is one `claude -p` call with our own system prompt, no
 * tools, no settings, no saved session and an empty folder, so the model sees
 * what it would see through the Messages API plus about 500 tokens that Claude
 * Code adds. Both arms get the same 500.
 *
 * Billed to the plan, not in dollars: the `usd` it yields is the list price, and
 * the BudgetGuard caps that. Running into a plan limit throws "quota exhausted",
 * which stops a sweep without recording the episode.
 */

import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measureTokens } from "@ui-reflect/schema";
import { ANTHROPIC_PRICE_TABLE, type ClaudeEffort } from "./anthropic-model.js";
import { BudgetGuard, costUsd } from "./budget.js";
import { userMessage, type AgentModel, type ModelRequest, type ModelStep } from "./task-runner.js";

/** What Claude Code itself adds to a prompt, in tokens (measured 2026-12-28 with 2.1.346). */
const CLI_OVERHEAD = 500;

export interface CliReply {
  is_error?: boolean;
  result?: string;
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    output_tokens?: number;
  };
  /** Every model that answered. More than one would mix two agents in one arm. */
  modelUsage?: Record<string, unknown>;
}

export type RunCli = (args: string[], stdin: string) => Promise<CliReply>;

export interface ClaudeCliModelOptions {
  budget: BudgetGuard;
  effort?: ClaudeEffort;
  timeoutMs?: number;
  pricePerMTokens?: { input: number; output: number };
  /** inject a runner (tests) */
  run?: RunCli;
}

const LIMIT_RE = /usage limit|limit reached|hit your .*limit|rate.?limit|\b429\b|out of .*usage/i;
const LOGIN_RE = /log ?in|authenticat|oauth|\b401\b|\b403\b/i;

export class ClaudeCliModel implements AgentModel {
  readonly id: string;
  readonly pricePerMTokens: { input: number; output: number };
  private readonly budget: BudgetGuard;
  private readonly effort: ClaudeEffort;
  private readonly run: RunCli;

  constructor(modelId: string, opts: ClaudeCliModelOptions) {
    const price = opts.pricePerMTokens ?? ANTHROPIC_PRICE_TABLE[modelId];
    if (!price) throw new Error(`ClaudeCliModel: no price known for "${modelId}". Pass --price-in and --price-out.`);
    this.id = modelId;
    this.pricePerMTokens = price;
    this.budget = opts.budget;
    this.effort = opts.effort ?? "medium";
    this.run = opts.run ?? cli(opts.timeoutMs ?? 300_000);
  }

  async step(request: ModelRequest): Promise<ModelStep> {
    const user = userMessage(request);
    const perceptionLocal = measureTokens(request.perception, "o200k_base");
    const promptLocal = measureTokens(request.system + "\n" + user, "o200k_base");
    this.budget.assertHeadroom(
      costUsd(Math.ceil(promptLocal * 1.35) + CLI_OVERHEAD, 16_000, this.pricePerMTokens),
      `${this.id} step (~${promptLocal} prompt tok)`,
    );
    const args = [
      "-p", "--model", this.id, "--effort", this.effort, "--system-prompt", request.system,
      "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands",
      "--no-session-persistence", "--output-format", "json",
    ];
    let reply!: CliReply;
    for (let attempt = 0; ; attempt++) {
      reply = await this.run(args, user);
      if (!reply.is_error && typeof reply.result === "string") break;
      const why = String(reply.result ?? "no reply").slice(0, 300);
      if (LIMIT_RE.test(why)) throw new Error(`Claude plan quota exhausted: ${why}`);
      if (LOGIN_RE.test(why)) throw new Error(`Claude login auth failed: ${why}`);
      if (reply.stop_reason === "refusal") { reply = { ...reply, result: "REFUSAL (model declined)" }; break; }
      // Not the agent's doing. "harness lost" makes the runner repeat the episode.
      if (attempt >= 2) throw new Error(`harness lost: claude -p: ${why}`);
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
    }
    const others = Object.keys(reply.modelUsage ?? {}).filter((m) => !m.startsWith(this.id));
    if (others.length > 0) throw new Error(`model setup: ${others.join(", ")} answered as well as ${this.id}`);

    const u = reply.usage ?? {};
    const billedIn = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    const outputTokens = u.output_tokens ?? 0;
    this.budget.record(costUsd(billedIn, outputTokens, this.pricePerMTokens), billedIn, outputTokens);
    const perceptionInputTokens = Math.round((billedIn * perceptionLocal) / (promptLocal + CLI_OVERHEAD));
    return {
      text: reply.result!.trim(),
      usage: { perceptionInputTokens, otherInputTokens: billedIn - perceptionInputTokens, outputTokens },
    };
  }
}

function cli(timeoutMs: number): RunCli {
  const cwd = mkdtempSync(join(tmpdir(), "uir-claude-"));
  const env: NodeJS.ProcessEnv = { ...process.env, DISABLE_PROMPT_CACHING: "1" };
  for (const k of Object.keys(env)) if (/^CLAUDE/.test(k) || k === "ANTHROPIC_API_KEY") delete env[k];
  return (args, stdin) =>
    new Promise((done) => {
      const p = spawn("claude", args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      let err = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      const t = setTimeout(() => p.kill("SIGTERM"), timeoutMs);
      p.on("error", (e) => { clearTimeout(t); done({ is_error: true, result: e.message }); });
      p.on("close", () => {
        clearTimeout(t);
        const line = out.split("\n").filter((l) => l.startsWith("{")).pop();
        try { done(JSON.parse(line ?? "") as CliReply); } catch { done({ is_error: true, result: err.slice(-300) || "no JSON in the reply" }); }
      });
      p.stdin.on("error", () => {});
      p.stdin.end(stdin);
    });
}
