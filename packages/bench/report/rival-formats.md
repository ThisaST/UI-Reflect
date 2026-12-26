# Our snapshot against browser-use's and Stagehand's own page text

Made by `bin/rival-formats.ts` on 2026-12-26. 18 of 18 live pages, tokens counted with o200k. No model was called.
browser-use: `browser_use/ax.py` from its main branch that day, unchanged. Stagehand 4.5.0.

- All formats read the same open tab of one headless Chrome, 1280 × 900, within seconds.
- In brackets: how many of the different words visible on the page also occur in the text. It says nothing about structure, states or handles.
- `bu.state()` cuts the page to 3,000 characters unless told otherwise; the agent then reads on with a larger limit or its own script.
- UI-Reflect "as served" folds long lists to one line that can be opened; "lists open" has every item. Both clip a text after 200 characters; "nothing clipped" does not, which no setting offers today.

## Our saving, median over the pages

| Against | As served | Smaller on | Lists open | Smaller on | Nothing clipped | Smaller on | Their text kept |
|---|---:|---:|---:|---:|---:|---:|---:|
| Stagehand `page.snapshot()` | 58.0% | 18 of 18 | 56.4% | 18 of 18 | 55.4% | 18 of 18 | 100% |
| browser-use, nothing cut | -9.0% | 6 of 18 | -21.2% | 0 of 18 | -23.5% | 0 of 18 | 100% |
| browser-use `bu.state()` | -141.0% | 2 of 18 | -163.8% | 0 of 18 | -163.8% | 0 of 18 | 57% |
| Playwright ARIA snapshot | 50.5% | 18 of 18 | 46.3% | 18 of 18 | 45.7% | 18 of 18 | 100% |

Ours keeps 96% of the words as served and 100% with lists open and 100% with nothing clipped. A minus means that ours is longer.

## Per page: tokens (words kept)

| Page | Playwright ARIA snapshot | UI-Reflect, as served | UI-Reflect, lists open | UI-Reflect, lists open and nothing clipped | browser-use `bu.state()` | browser-use, nothing cut | Stagehand `page.snapshot()` |
|---|---:|---:|---:|---:|---:|---:|---:|
| example.com | 245 (100%) | 232 (99%) | 232 (99%) | 232 (100%) | 228 (100%) | 228 (100%) | 351 (100%) |
| en.wikipedia.org/wiki/Web_accessibility | 34,412 (98%) | 11,994 (79%) | 19,114 (89%) | 20,193 (98%) | 884 (6%) | 16,392 (98%) | 44,061 (98%) |
| news.ycombinator.com | 9,008 (100%) | 443 (14%) | 3,599 (100%) | 3,599 (100%) | 1,108 (49%) | 2,235 (100%) | 8,357 (100%) |
| developer.mozilla.org/en-US/docs/Web/HTML | 6,813 (100%) | 2,916 (97%) | 3,096 (97%) | 3,159 (100%) | 788 (32%) | 2,678 (100%) | 7,382 (100%) |
| playwright.dev/docs/aria-snapshots | 10,875 (100%) | 6,397 (91%) | 6,917 (97%) | 7,030 (100%) | 949 (20%) | 5,863 (100%) | 25,052 (100%) |
| en.wikipedia.org/wiki/Alan_Turing | 96,914 (98%) | 24,792 (69%) | 52,316 (93%) | 53,726 (98%) | 937 (4%) | 43,405 (98%) | 120,034 (98%) |
| en.wikipedia.org/wiki/Internet | 86,503 (99%) | 25,575 (68%) | 46,262 (96%) | 47,026 (99%) | 869 (4%) | 37,774 (99%) | 104,325 (99%) |
| books.toscrape.com | 4,657 (100%) | 382 (34%) | 1,914 (100%) | 1,914 (100%) | 1,010 (80%) | 1,467 (100%) | 5,156 (100%) |
| quotes.toscrape.com | 1,434 (100%) | 956 (100%) | 956 (100%) | 956 (100%) | 787 (100%) | 787 (100%) | 2,064 (100%) |
| the-internet.herokuapp.com | 4,033 (100%) | 1,978 (100%) | 1,978 (100%) | 1,978 (100%) | 745 (100%) | 745 (100%) | 2,915 (100%) |
| openlibrary.org | 6,083 (100%) | 3,073 (100%) | 3,073 (100%) | 3,348 (100%) | 909 (65%) | 2,473 (100%) | 6,950 (100%) |
| nodejs.org/en | 1,611 (100%) | 1,133 (100%) | 1,133 (100%) | 1,133 (100%) | 949 (99%) | 945 (100%) | 2,596 (100%) |
| getbootstrap.com/docs/5.3/getting-started/introduction | 8,403 (100%) | 3,165 (83%) | 4,235 (100%) | 4,239 (100%) | 1,053 (27%) | 3,500 (100%) | 12,535 (100%) |
| webscraper.io/test-sites/e-commerce/allinone | 1,512 (100%) | 821 (100%) | 821 (100%) | 821 (100%) | 660 (100%) | 660 (100%) | 1,801 (100%) |
| en.wiktionary.org/wiki/serendipity | 5,600 (95%) | 2,794 (94%) | 2,902 (95%) | 2,902 (95%) | 1,107 (42%) | 2,290 (95%) | 6,660 (95%) |
| www.selenium.dev/selenium/web/web-form.html | 303 (100%) | 267 (100%) | 267 (100%) | 267 (100%) | 224 (100%) | 224 (100%) | 634 (100%) |
| www.iana.org | 1,150 (100%) | 623 (100%) | 623 (100%) | 623 (100%) | 475 (100%) | 475 (100%) | 1,402 (100%) |
| developer.mozilla.org/en-US | 3,588 (100%) | 1,703 (89%) | 1,703 (89%) | 1,809 (100%) | 742 (49%) | 1,568 (100%) | 3,940 (100%) |
