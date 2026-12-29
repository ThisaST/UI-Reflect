---
description: Measured token savings and task success of UI-Reflect against other browser tools, including where it loses.
---

# Results

Page text is measured against Playwright's ARIA snapshot, which many agent tools use.

**In short:** the text is about half as long at the median. On 427 easy tasks one model succeeded equally
often with it, at 74% lower cost, but took 22% longer.

## One page

18 live pages on 26 December 2026, both formats taken from the same page, counted with the o200k
tokenizer.

| What is compared | Median saving |
|---|---:|
| As an agent receives it, long lists folded | **50.5%** |
| Every list written out | **46.3%** |
| Every list written out and no text cut | **45.7%** |

The median hides a wide spread:

| Page | ARIA snapshot | UI-Reflect | Saving | Lists written out |
|---|---:|---:|---:|---:|
| Hacker News | 9,008 | 443 | 95.1% | 60.0% |
| Wikipedia, Internet | 86,503 | 25,575 | 70.4% | 46.5% |
| MDN, HTML | 6,589 | 2,893 | 56.1% | 53.4% |
| Playwright docs, ARIA snapshots | 10,875 | 6,397 | 41.2% | 36.4% |
| Selenium's web form | 303 | 267 | 11.9% | 11.9% |

**A small page with only controls saves little or nothing.** There is no prose to shorten, and the ids
take room. The [demo form](https://reflector.thisara.me/demo.html){target="_blank"} on this site is 120
tokens with ids, against 112 for an ARIA snapshot without any.

## Whole tasks

Claude Sonnet 5.6 did 427 tasks on 12 public sites with each format on 28 December 2026, by rules fixed
before the run.

| | UI-Reflect | ARIA snapshot | Difference |
|---|---:|---:|---|
| Solved | 425 of 427 | 425 of 427 | 0.0 points (95% interval −1.1 to +1.1) |
| Page tokens | 4.5 million | 23.8 million | 81% fewer |
| Agent's cost at list price | $13.10 | $51.01 | 74% less |
| Time | 6,366 s | 5,225 s | 22% **more** |

- It takes longer because long lists are folded and the agent sometimes has to open one.
- The tasks are easy, and one model was both agent and judge. Harder tasks may separate the two.
- Playwright's side read its snapshot with element references. Against the one without, it is 69% fewer tokens.
- The cost is without prompt caching. For fixing bugs in code we found no clear difference in cost.

[The whole result and its limits](https://github.com/ThisaST/UI-Reflect/blob/main/packages/bench/report/held-out-result.md)

### Earlier runs, 50 tasks

Claude Opus 5.5 did 50 tasks on live sites with each format.

| | UI-Reflect | ARIA snapshot | Difference (95% interval) |
|---|---:|---:|---:|
| Run 1 | 45 of 50 | 46 of 50 | −2.0 points (−12.5 to +8.1) |
| Run 2, after fixes | 50 of 50 | 47 of 50 | +6.0 points (−1.3 to +16.2) |

In run 2 the page text came to 64.2% fewer tokens in total, and the agent's bill to $4.64 against
$12.16. Read it with care:

- Run 2 repeats the tasks whose failures led to the fixes, so it is not a fair test.
- One loss on the Playwright side in each run was our setup's fault.
- Both runs used an older, longer version of the text.
- We chose the pages and wrote the tasks.

## Awkward controls

48 cases such as moving buttons, hidden checkboxes, closed shadow roots, date fields and drags:

| | Works | Fails and says so | Fails silently |
|---|---:|---:|---:|
| UI-Reflect | 48 | 0 | 0 |
| Playwright MCP 0.0.88 | 43 | 3 | 2 |
| agent-browser 0.45.1 | 44 | 2 | 2 |

We wrote the cases and fixed UI-Reflect until it passed them, so read this as "these work", not as a
ranking.

## Where it loses

- **browser-use's page text is shorter.** On the same 18 pages ours is 9.0% longer as received and 21.2%
  longer with every list written out. Theirs leaves out nesting. Stagehand's is longer than ours.
- **Diffs do not always help.** They pay on a page that changes in place, such as a form. After a
  navigation there is nothing to compare with.
- **Holding long text back does not pay** over whole tasks, because the agent then asks for it.

## Check it yourself

The reports, data and scripts are
[in the repository](https://github.com/ThisaST/UI-Reflect/tree/main/packages/bench/report), failed runs
included.
