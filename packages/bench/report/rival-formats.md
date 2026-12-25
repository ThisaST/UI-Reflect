# Our snapshot against browser-use's and Stagehand's own page text

Made by `bin/rival-formats.ts` on 2026-12-25. 18 of 18 live pages, tokens counted with o200k. No model was called.
browser-use: `browser_use/ax.py` from its main branch that day, unchanged. Stagehand 4.5.0.

- All formats read the same open tab of one headless Chrome, 1280 × 900, within seconds.
- In brackets: how many of the different words visible on the page also occur in the text. It says nothing about structure, states or handles.
- `bu.state()` cuts the page to 3,000 characters unless told otherwise; the agent then reads on with a larger limit or its own script.
- UI-Reflect "as served" folds long lists to one line that can be opened; "lists open" has every item. Both clip a text after 80 characters; "nothing clipped" does not, which no setting offers today.

## Our saving, median over the pages

| Against | As served | Smaller on | Lists open | Smaller on | Nothing clipped | Smaller on | Their text kept |
|---|---:|---:|---:|---:|---:|---:|---:|
| Stagehand `page.snapshot()` | 60.5% | 18 of 18 | 57.9% | 18 of 18 | 55.4% | 18 of 18 | 100% |
| browser-use, nothing cut | 0.3% | 9 of 18 | -17.5% | 2 of 18 | -22.9% | 0 of 18 | 100% |
| browser-use `bu.state()` | -126.7% | 3 of 18 | -161.2% | 1 of 18 | -163.8% | 0 of 18 | 59% |
| Playwright ARIA snapshot | 51.0% | 18 of 18 | 49.1% | 18 of 18 | 45.4% | 18 of 18 | 100% |

Ours keeps 77% of the words as served and 90% with lists open and 100% with nothing clipped. A minus means that ours is longer.

## Per page: tokens (words kept)

| Page | Playwright ARIA snapshot | UI-Reflect, as served | UI-Reflect, lists open | UI-Reflect, lists open and nothing clipped | browser-use `bu.state()` | browser-use, nothing cut | Stagehand `page.snapshot()` |
|---|---:|---:|---:|---:|---:|---:|---:|
| example.com | 245 (100%) | 141 (52%) | 141 (52%) | 232 (100%) | 228 (100%) | 228 (100%) | 351 (100%) |
| en.wikipedia.org/wiki/Web_accessibility | 34,412 (98%) | 10,224 (63%) | 17,255 (74%) | 20,193 (98%) | 884 (6%) | 16,389 (98%) | 44,058 (98%) |
| news.ycombinator.com | 9,035 (100%) | 406 (14%) | 3,586 (100%) | 3,623 (100%) | 1,107 (52%) | 2,265 (100%) | 8,432 (100%) |
| developer.mozilla.org/en-US/docs/Web/HTML | 6,591 (100%) | 2,566 (76%) | 2,746 (76%) | 3,136 (100%) | 862 (38%) | 2,661 (100%) | 7,324 (100%) |
| playwright.dev/docs/aria-snapshots | 10,875 (100%) | 5,994 (79%) | 6,514 (85%) | 7,030 (100%) | 949 (20%) | 5,865 (100%) | 25,054 (100%) |
| en.wikipedia.org/wiki/Alan_Turing | 96,914 (98%) | 22,138 (60%) | 49,201 (83%) | 53,726 (98%) | 937 (4%) | 43,398 (98%) | 120,029 (98%) |
| en.wikipedia.org/wiki/Internet | 86,503 (99%) | 23,649 (59%) | 43,808 (86%) | 47,026 (99%) | 869 (4%) | 37,774 (99%) | 104,325 (99%) |
| books.toscrape.com | 4,657 (100%) | 375 (31%) | 1,903 (96%) | 1,914 (100%) | 1,010 (80%) | 1,467 (100%) | 5,156 (100%) |
| quotes.toscrape.com | 1,434 (100%) | 936 (93%) | 936 (93%) | 956 (100%) | 787 (100%) | 787 (100%) | 2,064 (100%) |
| the-internet.herokuapp.com | 4,033 (100%) | 1,969 (100%) | 1,969 (100%) | 1,978 (100%) | 745 (100%) | 745 (100%) | 2,915 (100%) |
| openlibrary.org | 5,593 (100%) | 2,941 (99%) | 2,941 (99%) | 3,111 (99%) | 876 (65%) | 2,493 (99%) | 5,337 (100%) |
| nodejs.org/en | 1,611 (100%) | 1,109 (89%) | 1,109 (89%) | 1,133 (100%) | 949 (99%) | 945 (100%) | 2,596 (100%) |
| getbootstrap.com/docs/5.3/getting-started/introduction | 8,402 (100%) | 3,027 (74%) | 4,096 (91%) | 4,234 (100%) | 1,053 (27%) | 3,496 (100%) | 12,531 (100%) |
| webscraper.io/test-sites/e-commerce/allinone | 1,569 (100%) | 826 (90%) | 826 (90%) | 860 (100%) | 702 (100%) | 702 (100%) | 1,894 (100%) |
| en.wiktionary.org/wiki/serendipity | 5,600 (95%) | 2,749 (87%) | 2,857 (87%) | 2,902 (95%) | 1,107 (42%) | 2,290 (95%) | 6,660 (95%) |
| www.selenium.dev/selenium/web/web-form.html | 303 (100%) | 267 (100%) | 267 (100%) | 267 (100%) | 224 (100%) | 224 (100%) | 634 (100%) |
| www.iana.org | 1,150 (100%) | 592 (92%) | 592 (92%) | 623 (100%) | 475 (100%) | 475 (100%) | 1,402 (100%) |
| developer.mozilla.org/en-US | 3,609 (100%) | 1,524 (63%) | 1,524 (63%) | 1,809 (100%) | 743 (48%) | 1,569 (100%) | 3,934 (100%) |
