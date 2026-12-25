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
receives (51.0% at the median) and with every list open (49.1%). The second is not
proven. Our largest sweep has 50 tasks, and that is too few to show it. It also ran
with the older, longer format.

## One page, one snapshot

18 live pages, 2026-12-25 (UTC), both formats captured in the same run, 2 seconds after loading, counted with the
o200k tokenizer. "As served" is what an agent gets: long lists are folded to one
line that it can open. "Lists open" has every list item in it, as the ARIA snapshot
always does. Ours still clips a text after 80 characters, which the ARIA snapshot does
not. With nothing clipped, the saving is 45.4%.

| Page | ARIA snapshot | As served | Saving | Lists open | Saving |
|---|---:|---:|---:|---:|---:|
| news.ycombinator.com | 9,035 | 406 | 95.5% | 3,586 | 60.3% |
| books.toscrape.com | 4,657 | 375 | 91.9% | 1,903 | 59.1% |
| en.wikipedia.org/wiki/Alan_Turing | 96,914 | 22,138 | 77.2% | 49,201 | 49.2% |
| en.wikipedia.org/wiki/Internet | 86,503 | 23,649 | 72.7% | 43,808 | 49.4% |
| en.wikipedia.org/wiki/Web_accessibility | 34,412 | 10,224 | 70.3% | 17,255 | 49.9% |
| getbootstrap.com/docs/5.3/getting-started/introduction | 8,414 | 3,031 | 64.0% | 4,100 | 51.3% |
| developer.mozilla.org/en-US/docs/Web/HTML | 6,577 | 2,566 | 61.0% | 2,746 | 58.2% |
| developer.mozilla.org/en-US | 3,593 | 1,524 | 57.6% | 1,524 | 57.6% |
| the-internet.herokuapp.com | 4,033 | 1,969 | 51.2% | 1,969 | 51.2% |
| en.wiktionary.org/wiki/serendipity | 5,600 | 2,749 | 50.9% | 2,857 | 49.0% |
| www.iana.org | 1,150 | 592 | 48.5% | 592 | 48.5% |
| openlibrary.org | 5,593 | 2,941 | 47.4% | 2,941 | 47.4% |
| webscraper.io/test-sites/e-commerce/allinone | 1,538 | 819 | 46.7% | 819 | 46.7% |
| playwright.dev/docs/aria-snapshots | 10,875 | 5,994 | 44.9% | 6,514 | 40.1% |
| example.com | 245 | 141 | 42.4% | 141 | 42.4% |
| quotes.toscrape.com | 1,434 | 936 | 34.7% | 936 | 34.7% |
| nodejs.org/en | 1,611 | 1,109 | 31.2% | 1,109 | 31.2% |
| www.selenium.dev/selenium/web/web-form.html | 303 | 267 | 11.9% | 267 | 11.9% |
| **Median** | | | **51.0%** | | **49.1%** |

- The best results are mostly folding. Hacker News saves 95.5%, but 60.3% with its
  stories shown. The bookstore goes from 91.9% to 59.1%.
- Compact pages gain less: 47.4% on Open Library, 11.9% on a plain form.
- **What changed.** Three days earlier the medians were 31.4% and 25.4%. Our text said most
  things two or three times: a link's name and the same words under it, a line for every bold
  word, a handle on items that cannot be clicked. Now it says each once. On the 18 pages no
  word and no control was lost by that.
- An earlier headline of ours said 40.8%. It left out the handles that an agent
  needs to click anything, so it was too good. Do not quote it.

## Against other agents' own page text

Playwright's snapshot is not what every agent reads. We also read the same 18
open tabs with browser-use's `bu.state()` and Stagehand's `page.snapshot()`
([all pages](../packages/bench/report/rival-formats.md)).

- **browser-use's text is still shorter than ours.** With nothing cut it keeps all the words a
  person sees on the page (median 100%), and ours with lists open is 17.5% longer at the
  median and keeps 90%. With nothing clipped, ours is 22.9% longer. As served, with long lists
  folded, the two are level (ours is 0.3% shorter). By default browser-use cuts
  a page at 3,000 characters, which keeps half of the words or fewer on 9 of the 18 pages.
- **Stagehand's is longer.** Ours takes 57.9% fewer tokens with lists open and 55.4% fewer
  with nothing clipped, and is smaller on 18 of the 18 pages.

browser-use leaves out nesting and prints one short handle for each control. We spend
tokens on indentation, which shows what belongs together, and on longer handles. This compares
page text only: we have not run tasks against either.

## Where it costs more, or did

- **playwright.dev, −13.3%.** In our first table (July 2026) this documentation page
  took 13.3% *more* tokens in our format. Now it takes 44.9% fewer as served
  and 40.1% fewer with lists open. The task on that site still cost us 11.3% more in
  the last sweep, because the agent needed one more step.
- **Small pages used in place.** In August, filling in a form cost 2.6% more than the ARIA
  snapshot and clicking "Add Element" four times 7.1% more. With the shorter format the form
  costs 1,114 tokens against 1,257 (11.4% fewer) with a full snapshot after each step, and 358
  if only what changed is sent. The four clicks save 15.9%.
- **Diffs do not always help.** Replayed over 50 tasks, they save 18.5% if the
  client keeps earlier results, and cost 14.2% more if it keeps only the latest page.
- **Holding back long text does not pay.** It looks better on a single page (55.6%),
  but over 50 tasks it used as many tokens as the normal mode, because the agent
  then asks for the text.

## Whole tasks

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
what caused them on both sides, and ran the same 50 tasks again. It needs tasks we have
not seen.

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

- Whether success is within 3 points. That takes 400 to 800 new tasks. The task set
  (427, none used before) and the harness are ready; the run has not been paid for.
- Whether it holds for other model families. The only other one so far is the pilot.
- Whether agents work as well with the shorter format. A script that plays the agent can still
  do all 97 tasks we tried it on, but no model has used it yet.

We chose the pages and wrote the tasks. Everything needed to check or repeat this is in
the repository, failed runs included.
