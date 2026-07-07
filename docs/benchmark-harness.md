# Benchmark Harness — @ui-reflect/bench

## What we're proving (go/no-go gate)

On 50–100 real web tasks:
1. **≥30% fewer tokens** than Playwright ARIA snapshot (the incumbent — NOT raw AXTree, which is a strawman)
2. **Task success within 3 points** of the ARIA-snapshot arm (or better)

If either fails: stop feature work, publish the negative result, decide pivot (contribute to Playwright upstream, or narrow to the diff/incremental angle).

## Arms

| Arm | Perception | Notes |
|---|---|---|
| A (ours) | UI-Reflect IR via MCP | snapshot + diff after actions |
| B (incumbent) | Playwright ARIA snapshot (`page.locator('body').ariaSnapshot()` / snapshot mode in Playwright MCP) | same agent loop |
| C (baseline) | Raw CDP getFullAXTree JSON | context only, shows the easy win |

Same model, same prompt template, same action space, same max-steps across arms. Only the perception payload differs.

## Task sources

- Primary: **Online-Mind2Web** subset (it's live-web; pick ~50 tasks that don't require logins). Use their WebJudge-style evaluation or manual grading with a rubric.
- Secondary: a WebArena slice (self-hosted, reproducible) if time allows.
- Also record the 7-page token comparison table (no tasks, just serialization size) — cheap, publishable immediately.

## Metrics per task

- input tokens total (sum across steps, split by perception-payload vs other)
- output tokens total
- steps taken, success (boolean + judge rationale), wall-clock, USD cost
- Tokenize with the target model's tokenizer; report both cl100k_base and o200k_base counts for the serialization-only table.

## Cost control

- Volume runs on a cheap model (Gemini Flash / GPT-mini class); ONE headline sweep on a frontier model.
- Expected spend: $300–1,500 total. Cache page states where the harness allows; cap max steps at 20/task.
- Run arms interleaved (A,B,C per task, not all-A then all-B) so site drift doesn't bias one arm.

## Statistical honesty

- Report success as x/N with a 95% Wilson interval; 50 tasks gives wide intervals — say so.
- Token reduction: report median and mean %, per-task distribution plot.
- Publish the harness, task list, prompts, raw transcripts (redact nothing except keys). Reproducibility is the entire credibility play.

## Report output

`bench/report/` → a single markdown report + CSV. Table stub:

| Arm | Success | Median tokens/task | Δ vs B | Cost/task |
|---|---|---|---|---|

Headline sentence template: "UI-Reflect delivered X% median token reduction vs Playwright ARIA snapshots at Y vs Z task success (N=…, model=…)."
