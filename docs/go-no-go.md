# Go or no-go: summary for the decision

*2026-12-24. The criteria are from [the plan, §6](development-plan.md#6-success-criteria).
The numbers are explained in [the results post](results-post.md).*

**Decision: open.** To be filled in by the project owner: ☐ go ☐ no-go ☐ shorten the format, then the large sweep. Date:

## Recommendation: shorten the format first, then the large sweep, then decide

The token saving against Playwright is real on whole tasks. That it costs no task success
is likely but unproven. But since the plan was written the yardstick has moved: browser-use's
own page text is now shorter than ours and keeps more of the page. The sweep measures one
exact format, so paying for it before the format changes would mean paying twice.

| Criterion | Evidence | Met? |
|---|---|---|
| 1. At least 30% fewer tokens than Playwright's ARIA snapshot on 50+ real tasks | 50 tasks, twice, Claude Opus 5.5: 66.5% and 64.2% fewer page tokens in total | **Yes**, on one model, with exactly 50 tasks |
| 2. Task success within 3 points | Run 1: −2.0 points (95% interval −12.5 to +8.1). Run 2: +6.0 (−1.3 to +16.2), but on the tasks whose failures shaped the fixes | **Not proven.** Run 1 is too small, run 2 is not held out |
| 3. browser-use or Stagehand accepts it, or 500 stars | Nothing sent, nothing on npm, 0 stars | **Not started** |

## What speaks against it

- On single pages the saving is only 31.4%, and 25.4% with lists open. Much of the
  gain comes from folding long lists. If "30%" is read per page, criterion 1 is marginal.
- **browser-use's page text beats ours.** On the same 18 open tabs ours is 33.4% longer as served
  and 56.7% longer with lists open, while theirs keeps all visible words (median). Against
  Stagehand's we are 45.3% shorter ([measurement](../packages/bench/report/rival-formats.md)).
- Our snapshot clips texts at 80 characters. With nothing clipped the saving against Playwright
  is 24.9%.
- **In the runs so far, our Playwright arm was weaker than Playwright.** It took the first element with a
  given role and name, so it could not reach the second of two links with the same name. That cost it a
  task in both 50-task runs (`webscraper-tablets-first`) and one in the 20-task trial. Fixed on 2026-12-25:
  it now reads Playwright's `mode: "ai"` snapshot and acts by element reference, and the second trial got that
  task right.
- Compact pages and small forms save about nothing.
- Everything rests on one model family and on tasks we wrote. The 10-task pilot on another
  model is too small to count.
- browser-use has no reason to adopt ours as it is, so criterion 3 rests on Stagehand or on stars
  ([pitch notes](drafts/pitches.md)).

## What would decide it

Two 20-task trials on 2026-12-25, the same tasks, Claude Opus 5.6. In
[the first](../packages/bench/report/trial-opus-5-6/task-success.md) Playwright passed 18, and one of its two
losses was our setup's fault. In [the second](../packages/bench/report/trial-opus-5-6-refs/task-success.md), with
element references, it passed 19. UI-Reflect passed 20 both times. In the second it read 335,000 page tokens in
total, against 1,321,000 for Playwright, or 773,000 if its pages are counted without references (56.7% fewer).
The remaining loss is a page made of framesets, which Playwright's snapshot does not show. Twenty tasks prove
nothing about success.

The held-out sweep: 427 tasks, about $204 and 3.7 hours on Claude Opus 5.6, or $115 on Sonnet 5.6
([estimate](../packages/bench/report/sweep-estimate.md), give or take 50%; the second trial's rate gives about $170). It was $158 before
Playwright's side read the longer snapshot with references; the token gate still counts against
the shorter one. Fix the rule before
it runs, using the wider of the report's two intervals:

| Result | Decision |
|---|---|
| Interval stays above −3 points | **Go.** Publish, pitch, and run a second model family |
| Interval lies wholly below −3 points | **No-go.** Publish that, and take the pivot below |
| Anything else | **Not proven.** Publish with that wording. Do not add tasks until it passes |

The last row is likely even if both formats are equally good: 427 tasks settle it with a
chance of 50 to 72%, 800 tasks with 77 to 94%. If that is not good enough, choose 800 now,
not after seeing the result.

## If it is no-go

The plan names two ways out: offer the findings to Playwright, or keep only the diffs. The
diff route is weaker than the plan assumed. Over 50 tasks diffs save 18.5% if the client
keeps earlier results and cost 14.2% more if it does not. They pay on pages that change in
place, such as forms (63.7% on one flow).

Publishing 0.1.0 does not have to wait: the plan says to publish either way.
