# Held-out test: rules fixed before the run

*Written 2026-12-28, before any task below was run with a model.*

Two questions are open: does the shorter format cost task success, and does UI-Reflect
make fixing visual bugs cheaper? Whatever comes out is published, also if it speaks against us.

> **Added when this was published.** Two things differ from the text as it was written:
>
> - "None was used to tune anything" is not quite right. The first 20 of the 427 tasks had been run in three
>   trials on 25 and 26 December, after which we corrected an example in our prompt and the way Playwright's
>   side picks elements. The [result](held-out-result.md) is therefore also given without them.
> - Part 2 ran on a private app. Its list of bugs, the code and the table per bug are left out here.

## 1. Task success

| | |
|---|---|
| Tasks | All 427 of `tasks/sweep-tasks.json`. None was used to tune anything |
| Sides | A: UI-Reflect's snapshot. B: Playwright's `ariaSnapshot({ mode: "ai" })`. Everything else is the same |
| Agent and judge | Claude Sonnet 5.6, effort medium, through `claude -p` (`--provider claude-cli`). The judge does not see which side it grades |
| Check on the judge | Success counted again by matching the known answer |
| Settings | 15 steps at most, 800 ms settling, `bare` text |

The rule is the one in [go-no-go](../../../docs/go-no-go.md#what-would-decide-it), on the 95%
interval of the paired difference A − B, the wider of the two intervals in the report:

| Interval | Claim |
|---|---|
| Stays above −3 points | Within 3 points of Playwright: proven for this model and these tasks |
| Wholly below −3 points | Worse than Playwright: said plainly |
| Anything else | Not proven |

- One look, at the end. No stopping early because it looks good, no tasks added until it passes.
- An episode is repeated only if the harness failed (login, plan limit, lost browser), never
  because of its grade.
- A task whose site has changed so that its known answer is wrong is reported and still counted. A
  second figure without such tasks may stand next to the main one, never in its place.
- The chance of a clear answer is 50 to 72% even if both sides are equally good.

## 2. Fixing bugs

| | |
|---|---|
| Bugs | New ones, none of the three of 2026-12-26. Fixed, with their hidden checks, before the first run |
| Sides | UI-Reflect with `--style` against Playwright MCP. The prompt is the same |
| Agent | Claude Code with Claude Sonnet 5.6, effort medium, every bug twice on each side |
| Main figure | Cost at list price. Next to it: passed, time, tokens, screenshots |

- "Cheaper" is claimed only if the whole 95% interval of the saving is above zero, "dearer" only if
  it is below. Otherwise: no clear difference.
- Each check must fail on the broken app and pass on the original one before a run counts.
- The bugs are planted by us in one app. The report says so.
