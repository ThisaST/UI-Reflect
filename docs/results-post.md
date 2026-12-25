# Fewer tokens for the same page: what we measured, including where it loses

*Draft, 2026-12-24. Not published. Every number is checked against the data in
[`packages/bench/report`](../packages/bench/report) by
[`results-post.test.ts`](../packages/bench/test/results-post.test.ts).*

An AI agent that works in a browser reads the page as text before every step.
UI-Reflect makes that text shorter. The format to beat is Playwright's ARIA
snapshot, a compact outline of the page that many agent tools already use. We set
two conditions before we began:

1. at least 30% fewer tokens than the ARIA snapshot, and
2. task success within 3 points of it.

**Where that stands.** Over 50 whole tasks the first holds clearly (64.2% fewer). On
single pages it holds barely for the snapshot an agent receives (31.4% at the median)
and fails with every list open (25.4%). The second is not
proven. Our largest sweep has 50 tasks, and
that is too few to show it.

## One page, one snapshot

18 live pages, 2026-12-22, both formats captured in the same run, counted with the
o200k tokenizer. "As served" is what an agent gets: long lists are folded to one
line that it can open. "Lists open" has every list item in it, as the ARIA snapshot
always does. Ours still clips a text after 80 characters, which the ARIA snapshot does
not. Measured again on 2026-12-24 with nothing clipped, the saving is 24.9%.

| Page | ARIA snapshot | As served | Saving | Lists open | Saving |
|---|---:|---:|---:|---:|---:|
| news.ycombinator.com | 8,889 | 559 | 93.7% | 4,805 | 45.9% |
| books.toscrape.com | 4,657 | 663 | 85.8% | 3,573 | 23.3% |
| en.wikipedia.org/wiki/Alan_Turing | 96,914 | 29,414 | 69.6% | 63,962 | 34.0% |
| en.wikipedia.org/wiki/Internet | 86,327 | 30,845 | 64.3% | 56,837 | 34.2% |
| en.wikipedia.org/wiki/Web_accessibility | 34,412 | 13,854 | 59.7% | 22,906 | 33.4% |
| getbootstrap.com/docs/5.3/getting-started/introduction | 8,156 | 4,490 | 44.9% | 6,239 | 23.5% |
| example.com | 245 | 141 | 42.4% | 141 | 42.4% |
| developer.mozilla.org/en-US/docs/Web/HTML | 6,275 | 3,776 | 39.8% | 4,025 | 35.9% |
| en.wiktionary.org/wiki/serendipity | 5,560 | 3,760 | 32.4% | 3,922 | 29.5% |
| quotes.toscrape.com | 1,434 | 997 | 30.5% | 997 | 30.5% |
| developer.mozilla.org/en-US | 3,064 | 2,256 | 26.4% | 2,256 | 26.4% |
| webscraper.io/test-sites/e-commerce/allinone | 1,501 | 1,133 | 24.5% | 1,133 | 24.5% |
| www.iana.org | 1,150 | 919 | 20.1% | 919 | 20.1% |
| the-internet.herokuapp.com | 4,033 | 3,492 | 13.4% | 3,492 | 13.4% |
| playwright.dev/docs/aria-snapshots | 10,875 | 9,571 | 12.0% | 10,593 | 2.6% |
| nodejs.org/en | 1,611 | 1,447 | 10.2% | 1,447 | 10.2% |
| www.selenium.dev/selenium/web/web-form.html | 303 | 296 | 2.3% | 296 | 2.3% |
| openlibrary.org | 4,143 | 4,050 | 2.2% | 4,050 | 2.2% |
| **Median** | | | **31.4%** | | **25.4%** |

- The best results are mostly folding. Hacker News saves 93.7%, but 45.9% with its
  stories shown. The bookstore goes from 85.8% to 23.3%.
- Compact pages gain almost nothing: 2.2% on Open Library, 2.3% on a plain form.
- An earlier headline of ours said 40.8%. It left out the handles that an agent
  needs to click anything, so it was too good. Do not quote it.

## Against other agents' own page text

Playwright's snapshot is not what every agent reads. On 2026-12-24 we read the same 18
open tabs with browser-use's `bu.state()` and Stagehand's `page.snapshot()` as well
([all pages](../packages/bench/report/rival-formats.md)).

- **browser-use's text is shorter than ours.** With nothing cut it keeps all the words a
  person sees on the page (median 100%), and ours with lists open is 56.7% longer at the
  median and keeps 90%. As served, ours is still 33.4% longer. By default browser-use cuts
  a page at 3,000 characters, which keeps half of the words or fewer on 9 of the 18 pages.
- **Stagehand's is longer.** Ours takes 45.3% fewer tokens with lists open and 41.7% fewer
  with nothing clipped, and is smaller on 16 of the 18 pages.

browser-use leaves out nesting and prints one short handle for each control. We spend
tokens on indentation, longer handles and lines that only name a role. This compares
page text only: we have not run tasks against either.

## Where it costs more

- **playwright.dev, −13.3%.** In our first table (July 2026) this documentation page
  took 13.3% *more* tokens in our format. In December it takes 12.0% fewer as served
  and 2.6% fewer with lists open. The page and our format have both changed since, and
  we cannot say how much each did. The task on that site still cost us 11.3% more in
  the last sweep, because the agent needed one more step.
- **Filling in a form, −2.6%.** Four edits on one small page, with a full snapshot
  after each, cost 1,290 tokens against 1,257. Sending only what changed costs 456.
- **Clicking "Add Element" four times, −7.1%** with full snapshots, for the same
  reason. (Both flows were measured in August and not again.)
- **Diffs do not always help.** Replayed over 50 tasks, they save 18.5% if the
  client keeps earlier results, and cost 14.2% more if it keeps only the latest page.
- **Holding back long text does not pay.** It looks better on a single page (37.9%),
  but over 50 tasks it used as many tokens as the normal mode, because the agent
  then asks for the text.

## Whole tasks

Claude Opus 5.5 did 50 tasks on live sites with each format. The same model was the
judge, and saw the final page in one neutral form, so that it could not tell the
formats apart.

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
- Whether the saving lasts. It was 28.6% on 2026-12-16 and 31.4% six days later,
  after changes on our side and on the pages.

We chose the pages and wrote the tasks. Everything needed to check or repeat this is in
the repository, failed runs included.
