# Our snapshot against browser-use's and Stagehand's own page text

Made by `bin/rival-formats.ts` on 2026-12-24. 18 of 18 live pages, tokens counted with o200k. No model was called.
browser-use: `browser_use/ax.py` from its main branch that day, unchanged. Stagehand 4.5.0.

- All formats read the same open tab of one headless Chrome, 1280 × 900, within seconds.
- In brackets: how many of the different words visible on the page also occur in the text. It says nothing about structure, states or handles.
- `bu.state()` cuts the page to 3,000 characters unless told otherwise; the agent then reads on with a larger limit or its own script.
- UI-Reflect "as served" folds long lists to one line that can be opened; "lists open" has every item. Both clip a text after 80 characters; "nothing clipped" does not, which no setting offers today.

## Our saving, median over the pages

| Against | As served | Smaller on | Lists open | Smaller on | Nothing clipped | Smaller on | Their text kept |
|---|---:|---:|---:|---:|---:|---:|---:|
| Stagehand `page.snapshot()` | 52.3% | 16 of 18 | 45.3% | 16 of 18 | 41.7% | 16 of 18 | 100% |
| browser-use, nothing cut | -33.4% | 6 of 18 | -56.7% | 1 of 18 | -65.7% | 0 of 18 | 100% |
| browser-use `bu.state()` | -210.0% | 3 of 18 | -268.8% | 1 of 18 | -302.8% | 0 of 18 | 57% |
| Playwright ARIA snapshot | 37.6% | 18 of 18 | 30.3% | 18 of 18 | 24.9% | 17 of 18 | 100% |

Ours keeps 77% of the words as served and 90% with lists open and 100% with nothing clipped. A minus means that ours is longer.

## Per page: tokens (words kept)

| Page | Playwright ARIA snapshot | UI-Reflect, as served | UI-Reflect, lists open | UI-Reflect, lists open and nothing clipped | browser-use `bu.state()` | browser-use, nothing cut | Stagehand `page.snapshot()` |
|---|---:|---:|---:|---:|---:|---:|---:|
| example.com | 245 (100%) | 141 (52%) | 141 (52%) | 232 (100%) | 228 (100%) | 228 (100%) | 351 (100%) |
| en.wikipedia.org/wiki/Web_accessibility | 34,412 (98%) | 13,829 (63%) | 22,881 (74%) | 25,870 (98%) | 884 (7%) | 16,391 (98%) | 44,060 (98%) |
| news.ycombinator.com | 9,084 (100%) | 560 (15%) | 4,835 (100%) | 4,836 (100%) | 1,080 (49%) | 2,242 (100%) | 8,358 (100%) |
| developer.mozilla.org/en-US/docs/Web/HTML | 6,585 (100%) | 3,776 (76%) | 4,025 (76%) | 4,420 (100%) | 863 (38%) | 2,663 (100%) | 7,324 (100%) |
| playwright.dev/docs/aria-snapshots | 10,875 (100%) | 9,120 (79%) | 10,142 (85%) | 10,700 (100%) | 949 (20%) | 5,862 (100%) | 25,051 (100%) |
| en.wikipedia.org/wiki/Alan_Turing | 96,914 (98%) | 29,392 (60%) | 63,903 (83%) | 68,462 (98%) | 937 (4%) | 43,402 (98%) | 120,032 (98%) |
| en.wikipedia.org/wiki/Internet | 86,503 (99%) | 30,855 (59%) | 56,847 (86%) | 60,105 (99%) | 869 (4%) | 37,774 (99%) | 104,325 (99%) |
| books.toscrape.com | 4,657 (100%) | 555 (31%) | 2,853 (96%) | 2,867 (100%) | 1,010 (79%) | 1,467 (100%) | 5,156 (100%) |
| quotes.toscrape.com | 1,434 (100%) | 997 (93%) | 997 (93%) | 1,017 (100%) | 787 (100%) | 787 (100%) | 2,064 (100%) |
| the-internet.herokuapp.com | 4,033 (100%) | 3,492 (100%) | 3,492 (100%) | 3,558 (100%) | 745 (100%) | 745 (100%) | 2,915 (100%) |
| openlibrary.org | 4,275 (100%) | 3,392 (100%) | 3,392 (100%) | 4,332 (100%) | 884 (65%) | 1,928 (99%) | 3,210 (99%) |
| nodejs.org/en | 1,611 (100%) | 1,447 (89%) | 1,447 (89%) | 1,471 (100%) | 949 (99%) | 945 (100%) | 2,596 (100%) |
| getbootstrap.com/docs/5.3/getting-started/introduction | 8,410 (100%) | 4,456 (74%) | 6,205 (91%) | 6,351 (100%) | 1,053 (27%) | 3,497 (100%) | 12,532 (100%) |
| webscraper.io/test-sites/e-commerce/allinone | 1,554 (100%) | 1,128 (91%) | 1,128 (91%) | 1,165 (100%) | 704 (100%) | 704 (100%) | 1,838 (100%) |
| en.wiktionary.org/wiki/serendipity | 5,600 (95%) | 3,755 (87%) | 3,917 (87%) | 3,962 (95%) | 1,107 (42%) | 2,289 (95%) | 6,659 (95%) |
| www.selenium.dev/selenium/web/web-form.html | 303 (100%) | 299 (100%) | 299 (100%) | 299 (100%) | 224 (100%) | 224 (100%) | 634 (100%) |
| www.iana.org | 1,150 (100%) | 919 (92%) | 919 (92%) | 950 (100%) | 475 (100%) | 475 (100%) | 1,402 (100%) |
| developer.mozilla.org/en-US | 3,608 (100%) | 2,087 (63%) | 2,087 (63%) | 2,382 (100%) | 743 (50%) | 1,565 (100%) | 3,924 (100%) |
