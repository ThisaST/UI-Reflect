/**
 * openai-preflight — answer "does my key work, and what will a sweep cost?"
 * BEFORE committing to a run. Spend here is ~$0.00002 (one 1-token call).
 *
 * It does four things:
 *   1. validates OPENAI_API_KEY with a minimal request;
 *   2. lists the models the key can actually reach (free endpoint);
 *   3. prints the price assumptions the budget cap will use — verify these
 *      against current pricing, since a stale price weakens the cap;
 *   4. projects worst-case sweep cost from the REAL perception-token
 *      measurements taken in the pilot run, so the budget is grounded in
 *      measured data rather than a guess.
 *
 * Usage:
 *   export OPENAI_API_KEY=...            # never paste the key into a file or chat
 *   pnpm --filter @ui-reflect/bench openai-preflight [--tasks 50] [--max-steps 15] \
 *     [--model gpt-4o-mini] [--judge gpt-4o-mini] [--budget-usd 3]
 */

import { listOpenAIModels, OPENAI_PRICE_TABLE, projectSweepCostUsd } from "../dist/index.js";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/**
 * Measured in the Phase 4b pilot (minimax-m3, 10 live tasks, both arms) —
 * per-EPISODE medians, not guesses. See report/task-success.md.
 */
const PILOT = {
  armAPerceptionPerEpisode: 3765,
  armBPerceptionPerEpisode: 14022,
  otherInputPerEpisode: 5521 - 3765, // Arm A total input minus its perception share
  outputPerEpisode: 337,
  medianSteps: 2.5,
};

async function main(): Promise<void> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    console.error("OPENAI_API_KEY is not set.");
    console.error("Set it in your shell (never in a file or a chat message):");
    console.error("  export OPENAI_API_KEY=sk-...");
    process.exit(1);
  }

  const tasks = Number(flag("--tasks") ?? 50);
  const maxSteps = Number(flag("--max-steps") ?? 15);
  const modelId = flag("--model") ?? "gpt-4o-mini";
  const judgeId = flag("--judge") ?? "gpt-4o-mini";
  const budgetUsd = Number(flag("--budget-usd") ?? 3);

  // 1. Validate the key with the smallest possible call.
  console.log("1. Validating key with a 1-token request…");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: modelId,
      messages: [{ role: "user", content: "hi" }],
      max_tokens: 1,
    }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    console.error(`   ✗ FAILED (${res.status}): ${detail}`);
    if (res.status === 401) console.error("   → the key is invalid or revoked.");
    if (res.status === 429) console.error("   → the key is valid but out of quota/credit.");
    process.exit(1);
  }
  const body = (await res.json()) as { usage?: { prompt_tokens?: number; completion_tokens?: number } };
  console.log(`   ✓ key works. This validation cost ${body.usage?.prompt_tokens ?? "?"} in + ${body.usage?.completion_tokens ?? "?"} out tokens (~$0.00002).`);

  // 2. What can this key reach?
  console.log("\n2. Models reachable with this key:");
  const models = await listOpenAIModels(key);
  const chat = models.filter((m) => /^(gpt|o\d)/.test(m));
  console.log(`   ${chat.length} chat-capable of ${models.length} total:`);
  for (const m of chat.slice(0, 40)) {
    const p = OPENAI_PRICE_TABLE[m];
    console.log(`     ${m}${p ? `  ($${p.input}/$${p.output} per 1M in/out — assumed)` : ""}`);
  }
  if (chat.length > 40) console.log(`     … and ${chat.length - 40} more`);

  const agentPrice = OPENAI_PRICE_TABLE[modelId];
  const judgePrice = OPENAI_PRICE_TABLE[judgeId];
  if (!agentPrice || !judgePrice) {
    console.error(`\n✗ No price on file for ${!agentPrice ? modelId : judgeId}.`);
    console.error("  Pass --price-in/--price-out to task-bench, or pick a model from the table above.");
    process.exit(1);
  }

  // 3–4. Ground the projection in the pilot's measured token counts.
  console.log("\n3. Price assumptions used by the budget cap (VERIFY at platform.openai.com/docs/pricing):");
  console.log(`   agent ${modelId}: $${agentPrice.input} in / $${agentPrice.output} out per 1M tokens`);
  console.log(`   judge ${judgeId}: $${judgePrice.input} in / $${judgePrice.output} out per 1M tokens`);
  console.log("   (rounded UP from last-known list prices — the cap errs toward stopping early, never overspending)");

  console.log("\n4. Cost projection, grounded in the pilot's MEASURED token counts:");
  console.log(`   pilot medians/episode — Arm A perception ${PILOT.armAPerceptionPerEpisode} tok, Arm B ${PILOT.armBPerceptionPerEpisode} tok, output ${PILOT.outputPerEpisode} tok, ${PILOT.medianSteps} steps\n`);

  // Realistic: the pilot's actual per-episode consumption, both arms.
  const perEpisodeIn = (arm: "A" | "B"): number =>
    (arm === "A" ? PILOT.armAPerceptionPerEpisode : PILOT.armBPerceptionPerEpisode) + PILOT.otherInputPerEpisode;
  const realisticUsd =
    (tasks *
      ((perEpisodeIn("A") + perEpisodeIn("B")) * agentPrice.input +
        2 * PILOT.outputPerEpisode * agentPrice.output)) /
      1e6 +
    // one judge call per episode; the final page dominates its input
    (tasks * 2 * (8000 * judgePrice.input + 200 * judgePrice.output)) / 1e6;

  // Worst case: every episode runs to the step cap, every completion fills max_tokens.
  const worst = projectSweepCostUsd({
    tasks,
    arms: 2,
    maxSteps,
    medianPerceptionTokensPerStep: PILOT.armBPerceptionPerEpisode / PILOT.medianSteps,
    otherInputTokensPerStep: PILOT.otherInputPerEpisode / PILOT.medianSteps,
    maxOutputTokensPerStep: 1024,
    agentPrice,
    judgeInputTokens: 24_000,
    judgeOutputTokens: 300,
    judgePrice,
  });

  console.log(`   REALISTIC (pilot-rate) for ${tasks} tasks × 2 arms:  $${realisticUsd.toFixed(2)}`);
  console.log(`   WORST CASE (every episode hits the ${maxSteps}-step cap): $${worst.totalUsd.toFixed(2)}`);
  console.log(`     agent $${worst.agentUsd.toFixed(2)} + judge $${worst.judgeUsd.toFixed(2)} over ${worst.episodes} episodes`);

  console.log(`\n   Your budget cap: $${budgetUsd.toFixed(2)}`);
  if (worst.totalUsd <= budgetUsd) {
    console.log(`   ✓ Even the worst case fits. Safe to run the full sweep.`);
  } else if (realisticUsd <= budgetUsd) {
    const affordable = Math.floor((budgetUsd / realisticUsd) * tasks);
    console.log(`   ⚠ The realistic cost fits, but the worst case does not.`);
    console.log(`     The BudgetGuard hard-stops at $${budgetUsd.toFixed(2)} and the sweep resumes with --offset,`);
    console.log(`     so this is safe — it may just need more than one run to finish.`);
    console.log(`     Fully-safe single-run size at this budget: ~${affordable} tasks.`);
  } else {
    const affordable = Math.max(1, Math.floor((budgetUsd / realisticUsd) * tasks));
    console.log(`   ✗ Even the realistic cost exceeds the budget.`);
    console.log(`     Run ~${affordable} tasks instead (--limit ${affordable}), or raise --budget-usd.`);
  }

  console.log(`\nNext: OPENAI_API_KEY=... pnpm --filter @ui-reflect/bench task-bench \\`);
  console.log(`        --provider openai --model ${modelId} --judge ${judgeId} --budget-usd ${budgetUsd}`);
}

main().catch((err) => {
  console.error("preflight failed:", err?.message ?? err);
  process.exit(1);
});
