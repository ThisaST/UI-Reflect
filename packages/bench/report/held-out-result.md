# Held-out test: task success

*Run on 2026-12-28 by the [rules fixed before it](held-out-protocol.md). All numbers per task:
[`sweep-sonnet-5-6/task-success.md`](sweep-sonnet-5-6/task-success.md).*

**UI-Reflect stays within 3 points of Playwright's snapshot: proven for Claude Sonnet 5.6 and these
427 tasks.** Both sides solved 425 of 427. The 95% interval of the difference is −1.1 to +1.1 points,
and the rule asked for more than −3. The agent paid 74% less, but needed 23% more steps and 22% more time.

| 427 tasks per side | UI-Reflect | Playwright | Difference (95% interval) |
|---|---:|---:|---|
| Solved, blind judge | 425 | 425 | 0.0 points (−1.1 to +1.1) |
| Solved, known answer found in the text | 425 | 427 | −0.5 points (−1.7 to +0.4) |
| Page tokens read | 4,478,347 | 23,810,702 | 81% fewer (79% to 83%) |
| Page tokens, Playwright's without references | 4,478,347 | 14,394,972 | 69% fewer |
| Cost at list price, agent only | $13.10 | $51.01 | 74% less (68% to 78%) |
| Steps | 1,293 | 1,049 | 23% more |
| Time, with the grading call | 6,366 s | 5,225 s | 22% more (12% to 31%) |

The intervals for tokens, cost and time draw whole task families, 27 of them. They were not part of
the rules, so read them as description.

Playwright's side read the snapshot with element references, `ariaSnapshot({ mode: "ai" })`, because an agent
needs them to act. The same pages without references are shorter, which is the second token row.

## Without the 20 tasks we had tried before

The first 20 of the 427 tasks had been run in three trials before, and led to a fix on each side. On the
other 407, UI-Reflect solved 405 and Playwright 406: −0.2 points (−1.4 to +0.7). The answer is the same.

## Why it takes longer

UI-Reflect folds long lists. If the link that is needed is in the folded part, the agent first has to
open the list: 728 clicks against 481. Finding a book category takes 3 steps instead of 2, reading a
country's capital 2 instead of 1. On Wikipedia, where nothing needs opening, both take 3.

## The tasks that were not solved

| Task | Side | What happened |
|---|---|---|
| `widgets-redirect` | UI-Reflect | Followed one link too many and reported the heading of the wrong page |
| `widgets-windows` | Playwright | Its snapshot of a page made of framesets is empty |
| `widgets-form-checkbox` | both | The right message was reported, but the judge could not see that both boxes had been changed |

The text count is wrong twice: it misses "Yukihiro "Matz" Matsumoto" for UI-Reflect, and it accepts
Playwright's "I couldn't retrieve the text of the middle frame" because the answer is "MIDDLE". By
either count the interval stays above −3.

## What this does not show

- **The tasks are easy.** Both sides solve 99.5%, in 3 steps on average. Harder, longer tasks may
  separate the two, in either direction.
- **One model**, which is also the judge. The rules in [go-no-go](../../../docs/go-no-go.md) ask for a
  second model family next.
- **12 public sites**, many of them built for practice. No logins, no large web apps.
- **We wrote the tasks** and chose the sites.
- **The cost holds for this setup:** one page per call, no prompt caching, list prices. In Claude Code most of
  the bill is not page text, and for fixing bugs we saw no clear saving (next section).
- This compares two snapshot formats in our own harness, not UI-Reflect's MCP server with Playwright's.

## Fixing bugs: no clear difference

Part 2 of the rules. Claude Code with Sonnet 5.6 fixed ten bugs that we had planted in one private app, each twice
with UI-Reflect and twice with Playwright MCP. Both sides fixed all of them, 20 of 20. UI-Reflect cost 1.2% less,
with an interval from 11.6% dearer to 15.9% cheaper, so **it did not make fixing bugs cheaper**. The app is not
public, so this part cannot be checked from here.

## How it ran

- To repeat it: `pnpm task-bench --provider claude-cli --tasks ../tasks/sweep-tasks.json --out report/sweep-new
  --budget-usd 100 --resume`. It uses the machine's Claude login. The transcripts (73 MB) are not in the
  repository, the result of every task is.
- All 854 episodes were graded. None was repeated because of its grade, and none was left out.
- The run was paused once at 396 episodes because of a plan limit. No result was worked out then.
  Each part of the run did print its own subtotal to a log.
- Two of the parts stopped before their first task, because they read the settings file while another
  part was writing it. Their 40 tasks were run at the end with the same settings.
- `widgets-windows` was graded from each side's own snapshot, because the page has no plain text to
  show the judge. The other 852 episodes were graded blind.
