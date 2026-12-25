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
| B (incumbent) | Playwright ARIA snapshot. Token tables: `page.locator('body').ariaSnapshot()`. Task runs: `page.ariaSnapshot({ mode: "ai" })`, with element references | same agent loop |
| C (baseline) | Raw CDP getFullAXTree JSON | context only, shows the easy win |

Same model, same prompt template, same action space, same max-steps across arms. Only the perception payload differs.

**Arm B in task runs, since 2026-12-25.** The agent acts by `[ref=…]`, as with Playwright's own agent tools, and
chooses a dropdown option by typing its text. Before, it named an element by role and name and got the first match,
so it could never reach the second of two links with the same name. The form with references is about 1.4 to 1.9
times as long. So that this does not flatter our saving, each episode also counts the same pages in the plain
snapshot, and the token gate uses that smaller number. Runs from before the change have no such count and cannot be
resumed with the new setup. A page made of framesets gives an empty snapshot in this mode, which the agent is told.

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
- Metered providers (`--provider anthropic`, `--provider openai`) run under a hard `--budget-usd`
  ceiling enforced in code (`BudgetGuard`): each request's worst case is checked before it is sent.
  A breach or exhausted credit aborts cleanly; resume with `--offset`.

## Statistical honesty

- Report success as x/N with a 95% Wilson interval; 50 tasks gives wide intervals — say so.
- Token reduction: report median and mean %, per-task distribution plot.
- Publish the harness, task list, prompts, raw transcripts (redact nothing except keys). Reproducibility is the entire credibility play.
- **Success is PAIRED, not two independent samples.** Both arms run the same
  task list, so the A−B difference must be reported with a paired interval
  (Newcombe score interval) and an exact McNemar test on the discordant pairs.
  Two separate per-arm Wilson intervals describe each arm but say nothing about
  the difference, which is what the gate actually claims.

### ⚠️ The 3-point margin is not reachable at 50 tasks

Measured from the harness's own paired-interval implementation
(`pairedHalfWidthAt`), the achievable 95% half-width on the A−B difference is:

| tasks | arms never disagree | 10% discordance | 20% discordance |
|---:|---:|---:|---:|
| 50 | ±6.3 pts | ±9.9 pts | ±12.7 pts |
| 100 | ±3.2 pts | ±6.7 pts | ±8.9 pts |
| 200 | ±1.6 pts | ±4.6 pts | ±6.2 pts |
| 400 | ±0.8 pts | ±3.2 pts | ±4.4 pts |
| 800 | ±0.4 pts | ±2.2 pts | ±3.1 pts |

So at the planned 50 tasks the interval is 2–4× wider than the margin it is
supposed to test. **A 50-task sweep cannot demonstrate "within 3 points."** It
can only demonstrate "no evidence of a difference," which is a weaker and
different claim.

Three honest options, in order of preference:

1. **Reframe the criterion** to what the sample supports: *no statistically
   detectable success difference (McNemar p > 0.05), with the paired interval
   published*. This is achievable at 50 tasks and is what the report now states.
2. **Scale to ~400–800 tasks** if the literal 3-point claim is required. Note
   the cost scales with it.
3. **Widen the margin** to something 50 tasks can resolve (~10 points) and say
   so explicitly.

The report flags any PASS whose paired interval still admits a regression worse
than the margin as `UNDERPOWERED`, so this cannot be quietly glossed over.

### The large sweep

`packages/bench/tasks/sweep-tasks.json` holds more than 400 tasks for the literal
3-point claim. None repeats the 50 tasks of `live-tasks.json`, whose failures shaped
the fixes, so the set is held out. `bin/make-tasks.ts` makes it from the live sites:
each answer is read from the page at that moment, and the order is a fixed shuffle,
so any first part of it is a fair mix.

What it costs, how long it takes and how likely it is to settle the question:
[`sweep-estimate.md`](../packages/bench/report/sweep-estimate.md).

```bash
cd packages/bench && pnpm build
node --experimental-strip-types bin/make-tasks.ts        # fresh answers, about 40 s, free
node --experimental-strip-types bin/sweep-estimate.ts    # tokens, cost, hours, free
node --experimental-strip-types bin/solvable.ts          # can each side do the tasks? a script plays the agent, free
```

`solvable.ts` finds what a side would lose to our setup and not to its format. On 2026-12-25, over 97 tasks from
all 27 families, UI-Reflect could do all of them and Playwright all but `widgets-windows`, a page made of framesets
that its snapshot does not show.

Then, with the key in the environment (never in a file), first 20 tasks and then all.
The same command goes on where it stopped, whether a budget, a quota or a crash
stopped it; it refuses to mix two setups in one folder.

```bash
pnpm task-bench --provider anthropic --model claude-opus-5-6 --judge claude-opus-5-6 \
  --tasks ../tasks/sweep-tasks.json --out report/sweep-claude --budget-usd 20 --resume --limit 20
```

A second model family uses the same tasks and the **same judge**, so that only the
agent changes. `--provider openai`, or `compat` for any other OpenAI-compatible
endpoint (Gemini here), with its price, without which the cap could not work:

```bash
pnpm task-bench --provider openai --model gpt-6.1-terra \
  --judge-provider anthropic --judge claude-opus-5-6 \
  --tasks ../tasks/sweep-tasks.json --out report/sweep-openai --budget-usd 20 --resume --limit 20

pnpm task-bench --provider compat --model gemini-3.8-flash \
  --base-url https://generativelanguage.googleapis.com/v1beta/openai --key-env GEMINI_API_KEY \
  --price-in 1.5 --price-out 7.5 --judge-provider anthropic --judge claude-opus-5-6 \
  --tasks ../tasks/sweep-tasks.json --out report/sweep-gemini --budget-usd 20 --resume --limit 20
```

A model on this machine needs no key: `--provider compat --base-url
http://localhost:11434/v1`. Give the server a context that holds the longest page
(`OLLAMA_CONTEXT_LENGTH`); the harness stops if a prompt was cut.

How to read the result:

- **Tasks of one family are alike.** Thirty "open category X" tasks are not thirty
  independent looks at the format. The report gives a second interval that draws
  whole families, and the wider of the two decides whether a run is `UNDERPOWERED`.
- **The judge is checked.** Each task has a known answer. The report counts success
  a second time by text match alone, and lists where the judge disagrees with it.
- **What stops a sweep** (budget, quota, a bad key, a missing model, a prompt that
  was cut, a dead browser) is never recorded as a failure of an arm.

### Judge blinding

The judge grades partly from the final page state. Handing it that state in each
arm's own perception format would let the judge's parsing preference land
directly on the success metric. Both drivers therefore expose an identical
arm-neutral rendering (`document.body.innerText`) that is what the judge
actually sees; the report states how many episodes were graded blind.

### Failure taxonomy

Failures are classified so the report distinguishes evidence about the
perception format (`addressing`, weakly `step-budget`) from losses any
perception layer would have taken (`site-error`, `wrong-answer`,
`harness-error`). A tie in raw success counts can hide very different stories.

## Report output

`bench/report/` → a single markdown report + CSV. Table stub:

| Arm | Success | Median tokens/task | Δ vs B | Cost/task |
|---|---|---|---|---|

Headline sentence template: "UI-Reflect delivered X% median token reduction vs Playwright ARIA snapshots at Y vs Z task success (N=…, model=…)."


## Multi-turn session benchmark (`session-bench`)

Everything above measures a single snapshot. That is not the unit of cost an
agent pays — it perceives, acts, and re-perceives, several times per task. The
multi-turn benchmark measures **cumulative perception cost** across realistic
flows, under four strategies (Playwright ARIA, our `bare`, our `outline`, and
`bare` + `get_ui_diff`).

```bash
chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/uir
pnpm --filter @ui-reflect/bench session-bench --port 9222 --reps 3
```

Design decisions that make the numbers trustworthy:

- **Flows are grouped by archetype**, and there is deliberately **no single
  headline average across them**. Cross-page navigation resets the diff
  baseline; same-page mutation is where diffing pays. A mean over both
  describes no real workload.
- **Each strategy runs as an independent pass on its own session.** Perceiving
  one step several ways inside one session consumes snapshot versions and
  perturbs the diff baseline — an early version of this benchmark did exactly
  that and reported every diff as a reset.
- **A reset diff is charged as the full re-read it actually is**, and labelled
  as such, rather than being quietly banked as a saving.
- **Repetitions** (`--reps`) capture run-to-run spread on live pages; tables
  report median with min–max.
- **Unaddressable steps are recorded**, never silently dropped.

Output: `report/session-bench.md` (with methodology, environment capture, and
per-step detail) and `report/session-bench.csv` (per-repetition raw totals).

### Related fix: diff baseline durability

Building this surfaced a real product bug. `SnapshotStore` retained only 3
snapshots, so a client that perceived a couple of extra times between diffs had
its baseline evicted and silently received a full re-read — precisely the cost
`get_ui_diff` exists to avoid. Retention is now `DEFAULT_KEEP = 10` and
constructor-configurable, and `get_ui_diff` returns a `resetReason` of
`navigated` (normal), `evicted` (the caller is paying full-read prices and
should re-baseline), or `unknown-version` (caller error). `ReflectSession.render()`
re-serializes the stored snapshot in another prose mode without spending a
capture.
