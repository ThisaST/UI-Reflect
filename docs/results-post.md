# Fewer tokens for the same page: what we measured, including where it loses

*Draft, 2026-12-26. Not published. Every number is checked against the data in
[`packages/bench/report`](../packages/bench/report) by
[`results-post.test.ts`](../packages/bench/test/results-post.test.ts).*

An AI agent that works in a browser reads the page as text before every step.
UI-Reflect makes that text shorter. The format to beat is Playwright's ARIA
snapshot, a compact outline of the page that many agent tools already use. We set
two conditions before we began:

1. at least 30% fewer tokens than the ARIA snapshot, and
2. task success within 3 points of it.

**Where that stands.** The first holds: over 50 whole tasks (64.2% fewer), and since we
shortened the format on 2026-12-26 also on single pages, for the snapshot an agent
receives (50.5% at the median) and with every list open (46.3%). The second holds for one
model on 427 easy tasks: 425 solved with each format. It cost 22% more time.

## One page, one snapshot

18 live pages, 2026-12-26 (UTC), both formats captured in the same run, 2 seconds after loading, counted with the
o200k tokenizer. "As served" is what an agent gets: long lists are folded to one
line that it can open. "Lists open" has every list item in it, as the ARIA snapshot
always does. Ours still clips a text after 200 characters, which the ARIA snapshot does
not. With nothing clipped, the saving is 45.7%.

| Page | ARIA snapshot | As served | Saving | Lists open | Saving |
|---|---:|---:|---:|---:|---:|
| news.ycombinator.com | 9,008 | 443 | 95.1% | 3,599 | 60.0% |
| books.toscrape.com | 4,657 | 382 | 91.8% | 1,914 | 58.9% |
| en.wikipedia.org/wiki/Alan_Turing | 96,914 | 24,792 | 74.4% | 52,316 | 46.0% |
| en.wikipedia.org/wiki/Internet | 86,503 | 25,575 | 70.4% | 46,262 | 46.5% |
| en.wikipedia.org/wiki/Web_accessibility | 34,412 | 11,994 | 65.1% | 19,114 | 44.5% |
| getbootstrap.com/docs/5.3/getting-started/introduction | 8,409 | 3,160 | 62.4% | 4,230 | 49.7% |
| developer.mozilla.org/en-US/docs/Web/HTML | 6,589 | 2,893 | 56.1% | 3,073 | 53.4% |
| developer.mozilla.org/en-US | 3,598 | 1,703 | 52.7% | 1,703 | 52.7% |
| the-internet.herokuapp.com | 4,033 | 1,978 | 51.0% | 1,978 | 51.0% |
| en.wiktionary.org/wiki/serendipity | 5,600 | 2,794 | 50.1% | 2,902 | 48.2% |
| openlibrary.org | 6,083 | 3,073 | 49.5% | 3,073 | 49.5% |
| www.iana.org | 1,150 | 623 | 45.8% | 623 | 45.8% |
| webscraper.io/test-sites/e-commerce/allinone | 1,512 | 821 | 45.7% | 821 | 45.7% |
| playwright.dev/docs/aria-snapshots | 10,875 | 6,397 | 41.2% | 6,917 | 36.4% |
| quotes.toscrape.com | 1,434 | 956 | 33.3% | 956 | 33.3% |
| nodejs.org/en | 1,611 | 1,133 | 29.7% | 1,133 | 29.7% |
| www.selenium.dev/selenium/web/web-form.html | 303 | 267 | 11.9% | 267 | 11.9% |
| example.com | 245 | 232 | 5.3% | 232 | 5.3% |
| **Median** | | | **50.5%** | | **46.3%** |

- The best results are mostly folding. Hacker News saves 95.1%, but 60.0% with its
  stories shown. The bookstore goes from 91.8% to 58.9%.
- Compact pages gain less: 49.5% on Open Library, 11.9% on a plain form.
- **What changed.** Four days earlier the medians were 31.4% and 25.4%. Our text said most
  things two or three times: a link's name and the same words under it, a line for every bold
  word, a handle on items that cannot be clicked. Now it says each once. On the 18 pages no
  word and no control was lost by that. We then let a text run to 200 characters instead of 80:
  about half a point less saving as served, and 96% of the visible words instead of 77%.
- An earlier headline of ours said 40.8%. It left out the handles that an agent
  needs to click anything, so it was too good. Do not quote it.

## Against other agents' own page text

Playwright's snapshot is not what every agent reads. We also read the same 18
open tabs with browser-use's `bu.state()` and Stagehand's `page.snapshot()`
([all pages](../packages/bench/report/rival-formats.md)).

- **browser-use's text is still shorter than ours.** With nothing cut it keeps all the words a
  person sees on the page (median 100%), and ours with lists open is 21.2% longer at the
  median and also keeps 100%. With nothing clipped, ours is 23.5% longer. As served, with long lists
  folded, ours is still 9.0% longer. By default browser-use cuts
  a page at 3,000 characters, which keeps half of the words or fewer on 9 of the 18 pages.
- **Stagehand's is longer.** Ours takes 56.4% fewer tokens with lists open and 55.4% fewer
  with nothing clipped, and is smaller on 18 of the 18 pages.

browser-use leaves out nesting and prints one short handle for each control. We spend
tokens on indentation, which shows what belongs together, and on longer handles. This compares
page text only: we have not run tasks against either.

## Where it costs more, or did

- **playwright.dev, −13.3%.** In our first table (July 2026) this documentation page
  took 13.3% *more* tokens in our format. Now it takes 41.2% fewer as served
  and 36.4% fewer with lists open. The task on that site still cost us 11.3% more in
  the last sweep, because the agent needed one more step.
- **Small pages used in place.** In August, filling in a form cost 2.6% more than the ARIA
  snapshot and clicking "Add Element" four times 7.1% more. With the shorter format the form
  costs 1,114 tokens against 1,257 (11.4% fewer) with a full snapshot after each step, and 358
  if only what changed is sent. The four clicks save 15.9%.
- **Diffs do not always help.** Replayed over 50 tasks, they save 18.5% if the
  client keeps earlier results, and cost 14.2% more if it keeps only the latest page.
- **Holding back long text does not pay.** It looks better on a single page (53.2%),
  but over 50 tasks it used as many tokens as the normal mode, because the agent
  then asks for the text.

## Whole tasks: 427 of them

On 2026-12-28 Claude Sonnet 5.6 did 427 tasks with each format, by [rules fixed before the
run](../packages/bench/report/held-out-protocol.md) and with the shorter format.

| | UI-Reflect | ARIA snapshot | Difference |
|---|---:|---:|---|
| Solved | 425/427 | 425/427 | 0.0 points (95% interval −1.1 to +1.1) |
| Page tokens | 4,478,347 | 23,810,702 | 81.2% fewer |
| Agent's cost at list price | $13.10 | $51.01 | 74.3% less |
| Steps | 1,293 | 1,049 | 23.3% more |
| Time | 6,366 s | 5,225 s | 21.8% more |

- **It is slower.** Long lists are folded, so the agent sometimes has to open one first.
- **The tasks are easy.** Both sides solve 99.5% of them. Harder ones may separate the two.
- Playwright's side read its snapshot with element references. Against the shorter one without
  them the saving is 69%.
- 20 of the tasks had been tried before. Without them it is 405 against 406 of 407.
- The cost is without prompt caching. When Claude Code fixed bugs in an app, there was no clear
  difference in cost.

[The whole result](../packages/bench/report/held-out-result.md), with the tasks that failed.

## The earlier runs, 50 tasks

Claude Opus 5.5 did 50 tasks on live sites with each format. The same model was the
judge, and saw the final page in one neutral form, so that it could not tell the
formats apart. **Both runs used our older, longer format.**

| | UI-Reflect | ARIA snapshot | Difference (95% interval) |
|---|---:|---:|---:|
| Run 1, 2026-12-16 | 45/50 | 46/50 | −2.0 points (−12.5 to +8.1) |
| Run 2, after fixes | 50/50 | 47/50 | +6.0 points (−1.3 to +16.2) |

One Playwright loss in each run (`webscraper-tablets-first`) is our setup's fault: our Playwright arm took
the first link with a given name, and that page has two with the same name. The benchmark now uses
Playwright's own element references, which reach the second. These runs came before that.

**Run 2 is not a fair test of the success condition.** We read run 1's failures, fixed
what caused them on both sides, and ran the same 50 tasks again. That is why the 427 tasks
above are other ones.

In run 2 all page text together came to 1.02 million tokens against 2.85 million,
**64.2% fewer**, and the agent's bill to $4.64 against $12.16. The task in the middle
saves 61.1%. We have also quoted 75.4%, which compares the median task of one side with
the median task of the other; the first two say more about a real bill. Wikipedia
articles make up most of these tokens. Tasks save more than single pages because these
are other pages, visited several times, with lists folded.

**The pilot was underpowered.** Our first run had 10 tasks on another model
(minimax-m3): 8 of 10 with each format. The interval on that difference is ±21.8
points. It shows that the harness works and nothing about which format is better.

## What we do not know

- Whether success stays equal on harder and longer tasks, behind logins or in large web apps.
- Whether it holds for other model families. The only other one so far is the pilot.
- Whether it holds for larger Claude models. In a trial of 20 tasks with Claude Opus 5.6
  they passed 20 of 20 with it and 19 of 20 with Playwright's, for 67.5% fewer page tokens. That is
  far too few tasks to tell the two apart.

We chose the pages and wrote the tasks. Everything needed to check or repeat this is in
the repository, failed runs included.
