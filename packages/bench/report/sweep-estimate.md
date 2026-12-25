# Cost of the large sweep (estimate)

Made by `bin/sweep-estimate.ts` on 2026-12-25. No model was called.

- **427 tasks** in 27 families (`tasks/sweep-tasks.json`), two arms: **854 episodes**, about 3036 steps
- agent input: **42.8M tokens** (Arm A 8.1M, Arm B 34.7M); output 0.4M
- judge: 5.1M in, 0.3M out (assumed 6000 and 300 for each episode)
- time: **about 3.7 hours**, one episode after another, at the pace of claude-opus-5-5-r2

| Agent model | $ per 1M in / out | Agent | Judge: same model | Judge: claude-opus-5-6 | Total with the Opus judge |
|---|---:|---:|---:|---:|---:|
| claude-opus-5-6 | 4 / 20 | $178 | $26 | $26 | **$204** |
| claude-sonnet-5-6 | 2 / 10 | $89 | $13 | $26 | **$115** |
| claude-haiku-5-5 (0.50/2.50 for a prompt over 100K tokens; our cap counts every call at that rate) | 0.1 / 0.5 | $4 | $1 | $26 | **$30** |
| gpt-6.1-terra | 1 / 5 | $45 | $6 | $26 | **$70** |
| gpt-6-luna | 0.1 / 0.5 | $4 | $1 | $26 | **$30** |
| gemini-3.8-flash (doubles on 2027-01-01) | 0.75 / 3.75 | $33 | $5 | $26 | **$59** |

Token counts are Claude's. Other models count text differently and may think more or less, so allow 50% either way,
run 20 tasks first (`--limit 20`), and set `--budget-usd`: that is the real limit.

## Is it large enough?

The gate needs the 95% interval to stay above −3 points. In the two 50-task Claude sweeps the arms disagreed on
5 and 3 tasks, 10% and 6%. If the two arms are in truth equally good, the chance that a sweep shows it:

| Tasks | arms disagree on 6% | on 10% |
|---:|---:|---:|
| 427 | ±2.4 pts, 72% | ±3.1 pts, 50% |
| 600 | ±2.0 pts, 85% | ±2.6 pts, 64% |
| 800 | ±1.7 pts, 94% | ±2.2 pts, 77% |

The interval that allows for task families can be wider than this.

## Where the tokens go

The countries page folds its 250 entries for Arm A, and the agent has to unfold them; the figure here is before that,
so Arm A will use more on those tasks than shown.

The earlier sweep read Playwright's plain snapshot. Arm B now reads the form with element references, so its figures are
multiplied by what that adds on each site's start page: the-internet.herokuapp.com 1.71, books.toscrape.com 1.72, en.wikipedia.org 1.42, webscraper.io 1.68, quotes.toscrape.com 1.65, developer.mozilla.org 1.41, en.wiktionary.org 1.37, www.selenium.dev 1.93.

| Family | Tasks | Arm A perception, tokens per task | Arm B | From |
|---|---:|---:|---:|---|
| books-count | 30 | 3233 | 29828 | earlier sweep |
| books-page2 | 11 | 4310 | 39771 | earlier sweep |
| books-price | 24 | 4310 | 39771 | earlier sweep |
| books-stock | 23 | 4310 | 39771 | earlier sweep |
| books-upc | 24 | 4310 | 39771 | earlier sweep |
| countries-capital | 18 | 1027 | 141050 | start page, measured now |
| countries-population | 20 | 1027 | 141050 | start page, measured now |
| gutenberg-author | 10 | 5004 | 19009 | start page, measured now |
| gutenberg-release | 10 | 3410 | 12555 | start page, measured now |
| hockey-search | 24 | 3560 | 29768 | start page, measured now |
| mdn-status | 12 | 8738 | 31623 | earlier sweep |
| quotes-born | 22 | 3593 | 10247 | earlier sweep |
| quotes-next | 8 | 3593 | 10247 | earlier sweep |
| quotes-place | 22 | 3593 | 10247 | earlier sweep |
| quotes-tag | 24 | 3593 | 10247 | earlier sweep |
| rfc-date | 12 | 11291 | 24242 | start page, measured now |
| shop-price | 33 | 4238 | 29717 | earlier sweep |
| todo | 4 | 4530 | 10800 | start page, measured now |
| widgets | 12 | 1060 | 6245 | earlier sweep |
| wiki-author | 10 | 74593 | 274755 | earlier sweep |
| wiki-born | 16 | 74593 | 274755 | earlier sweep |
| wiki-designer | 8 | 74593 | 274755 | earlier sweep |
| wiki-died | 10 | 74593 | 274755 | earlier sweep |
| wiki-director | 10 | 74593 | 274755 | earlier sweep |
| wiki-element | 10 | 74593 | 274755 | earlier sweep |
| wiki-opened | 8 | 74593 | 274755 | earlier sweep |
| wikt-pos | 12 | 39359 | 79970 | earlier sweep |
