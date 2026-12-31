# Goal tests on Larkmoor: the grading works, the goals are too easy

31 December 2026. A prototype of `ui-reflect eval`: an agent gets a goal in words, and the app is then checked without a
model. Ten goals ([`larkmoor.ui.yaml`](../goal-bench/larkmoor.ui.yaml)), two models, five trials each.

**Once three goals had been reworded, both models reached every goal every time.** Counting the first wording too, it is 65 of 65 trials for Sonnet
and 63 of 65 for Haiku. The rule set before the runs was to go on only if the goals tell the two models
apart and the checks agree with a reading of the runs. The second holds, the first does not.

| | Sonnet 5.6 | Haiku 5.5 |
|---|---:|---:|
| Goals reached | 50/50 | 50/50 |
| Cost of a trial, at API prices | $0.087 | $0.008 |
| Median time | 26 s | 34 s |
| Median number of tool calls | 12 | 22 |

Both ran as headless Claude Code at medium effort, with UI-Reflect's MCP server and no other tool. No other browser tool was tried,
so this says nothing about UI-Reflect against others.

## Three goals were run again

In the first run Haiku reached 48 of 50. Both misses were on "rebook on a clear night", which asked for a night that is "clear all night". Haiku
took one that the site calls "Clear until seven". In one trial it explained that darkness ends at 07:00 then, which is a fair reading, so the
goal was unclear. In the other it wrote that it took the words as the site's own label, and still booked that night, which looks like a
mistake of its own. The goal now names the site's own words, and with them Haiku passed 5 of 5.

Two more goals were reworded before they had failed, after a review. In "ice on the track" the "first" night offered could be the earliest or
the one listed first. The answer to "free seats" was 29, which is also a date the agent may mention. All three were run again for both models,
30 trials, and all passed. The table has those 30 and the 70 trials of the seven goals that did not change. The wording of the
first goal was changed after its result was known, so its 5/5 proves less than the others. Even with the two misses the models would not be told
apart: equal agents would have such a gap in 44% of such runs.

## Can the grading be trusted?

- A script that does each goal right passes 10/10. One that makes 30 likely mistakes (the wrong night, one seat short, a night too
  many, a note forgotten) passes 0/30.
- The page and the database were checked apart from each other in 100 trials and never disagreed, also not on the two misses.
- All answers to the four goals that ask for one were read, and a sample of transcripts. Agents only opened pages of the app.
- Three rounds of review found ways to a wrong result, such as a check that was killed and counted as passed. Those of the first round were
  fixed between the two runs, the others after both, and the two stand-ins gave the same 10/10 and 0/30 again. Nothing suggests that they touched the results: no run was interrupted, and where page and database were both checked they agree.

## What else came out

- **A bug in Larkmoor.** Signing in on a freshly opened page led back to the welcome page until it was loaded again. Found by the
  pilot, in which Haiku gave up on it and Sonnet got around it. The runs used a copy with that fixed.
- Haiku made 106 tool calls that failed in its first 50 trials, Sonnet 3. In 39 of them Haiku clicked on an element `x` that it had made up.

## What it would take

The goals need a dozen steps and hold traps, and still tell nothing apart. More of the same kind will not either. What might: apps the model cannot
read as neatly as this one, work of fifty steps and more, or weaker agents.
