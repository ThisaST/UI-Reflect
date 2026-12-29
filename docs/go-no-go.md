# Go or no-go: summary for the decision

*2026-12-26. The criteria are from [the plan, §6](development-plan.md#6-success-criteria).
The numbers are explained in [the results post](results-post.md).*

**Decision: go.** ☑ go ☐ no-go ☐ the large sweep first. Date: 2026-12-27.

This was the project owner's judgement, made before the large sweep had run.

**Update, 2026-12-28: the sweep has run and the result is "go" by the rule [below](#what-would-decide-it).**
Claude Sonnet 5.6 solved 425 of 427 tasks with each format, and the 95% interval of the difference is −1.1 to
+1.1 points. So criterion 2 is met for this model and these easy tasks
([result and limits](../packages/bench/report/held-out-result.md)). By the same rule, a second model family is
next. Criterion 3, adoption, has not started.

The rest of this page is the summary the decision was made on, unchanged.

## Recommendation before the decision: run the large sweep, then decide

The token saving against Playwright is real on whole tasks. That it costs no task success
is likely but unproven. The format is shorter since 2026-12-26 and is what the sweep should
measure. A 20-task trial with it went well (20 of 20). Both 50-task runs used the older one.

| Criterion | Evidence | Met? |
|---|---|---|
| 1. At least 30% fewer tokens than Playwright's ARIA snapshot on 50+ real tasks | 50 tasks, twice, Claude Opus 5.5: 66.5% and 64.2% fewer page tokens in total | **Yes**, on one model, with exactly 50 tasks |
| 2. Task success within 3 points | Run 1: −2.0 points (95% interval −12.5 to +8.1). Run 2: +6.0 (−1.3 to +16.2), but on the tasks whose failures shaped the fixes | **Not proven.** Run 1 is too small, run 2 is not held out |
| 3. browser-use or Stagehand accepts it, or 500 stars | Nothing sent, nothing on npm, 0 stars | **Not started** |

## What speaks against it

- Only 20 tasks have been run with the shorter format. On single pages the saving is now 50.5%, 46.3% with lists open (before: 31.4% and 25.4%).
- **browser-use's page text still beats ours.** On the same 18 open tabs ours is 9.0% longer as served
  and 21.2% longer with lists open, and theirs keeps all visible words (median). Against
  Stagehand's we are 56.4% shorter ([measurement](../packages/bench/report/rival-formats.md)).
- Our snapshot clips texts at 200 characters. With nothing clipped the saving against Playwright
  is 45.7%.
- **In the runs so far, our Playwright arm was weaker than Playwright.** It took the first element with a
  given role and name, so it could not reach the second of two links with the same name. That cost it a
  task in both 50-task runs (`webscraper-tablets-first`) and one in the 20-task trial. Fixed on 2026-12-25:
  it now reads Playwright's `mode: "ai"` snapshot and acts by element reference, and the second trial got that
  task right.
- Small forms save little (11.9% on one).
- Everything rests on one model family and on tasks we wrote. The 10-task pilot on another
  model is too small to count.
- browser-use has no reason to adopt ours as it is, so criterion 3 rests on Stagehand or on stars
  ([pitch notes](drafts/pitches.md)).

## What would decide it

Three 20-task trials of the same tasks, Claude Opus 5.6. On 2026-12-25, in
[the first](../packages/bench/report/trial-opus-5-6/task-success.md) Playwright passed 18, and one of its two
losses was our setup's fault. In [the second](../packages/bench/report/trial-opus-5-6-refs/task-success.md), with
element references, it passed 19. UI-Reflect passed 20 both times. In the second it read 335,000 page tokens in
total, against 1,321,000 for Playwright, or 773,000 if its pages are counted without references (56.7% fewer).
The remaining loss is a page made of framesets, which Playwright's snapshot does not show.
[The third](../packages/bench/report/trial-opus-5-6-short/task-success.md), on 2026-12-26, used the shorter format:
again 20 against 19, with 249,000 page tokens against 1,311,000, or 767,000 without references (67.5% fewer).
Our side read 25.7% less than the day before. Part of that is four wasted first steps that a corrected example in
our prompt removed; on the other 16 tasks it is 20.9%. Twenty tasks prove nothing about success.

The held-out sweep: 427 tasks, about $204 and 3.7 hours on Claude Opus 5.6, or $115 on Sonnet 5.6
([estimate](../packages/bench/report/sweep-estimate.md), give or take 50%; the third trial's rate gives about $161). It was $158 before
Playwright's side read the longer snapshot with references; the token gate still counts against
the shorter one. The estimate assumes our older format, so our side should cost a little less. Fix the rule before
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
place, such as forms (71.5% on one flow).

Publishing 0.1.0 does not have to wait: the plan says to publish either way.
