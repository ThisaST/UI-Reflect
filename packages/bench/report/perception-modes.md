# Perception modes — token cost vs Playwright ARIA snapshot

- date: 2026-12-22
- pages: 18 of 18 live (o200k_base tokenizer)
- Arm B is the REAL `page.locator('body').ariaSnapshot()` — the incumbent — captured live in the same loop as ours
- `full`/`bare`/`outline` measured WITH ` #id` refs; `bare-norefs` without (like-for-like encoding, no handles either side)
- `agent` = get_ui_snapshot exactly as served (ReflectSession: `bare` + refs, long sibling runs collapsed to `…×N more #id`)
- `expanded` = the same after acting on every `…×N more` sentinel: every list item present (ARIA never folds lists)
- outline text budget: prose <= 200 chars stays inline (short answers must stay reachable)
- `outline` withholds prose behind ` +<n>c #id` markers; `describe_element` returns it

## Median reduction vs Playwright ARIA

| Mode | Median reduction | Mean | Information |
|---|---:|---:|---|
| `bare-norefs` | **46.9%** | 50.6% | long lists folded, texts clipped at 80 characters; no handles (not what an agent receives) |
| `full` | **27.5%** | 34.0% | the same with handles (legacy encoding) |
| `bare` | **31.6%** | 37.7% | the same as `full`, shorter encoding |
| `outline` | **37.9%** | 42.7% | prose deferred, retrievable by id |
| `agent` | **31.4%** | 37.5% | **what an agent receives**; long lists folded, expandable by id |
| `expanded` | **25.4%** | 24.1% | agent snapshot with every list expanded; texts clipped at 80 characters |

## Per page (o200k tokens)

| Page | Playwright ARIA | ours `bare-norefs` | ours `full` | ours `bare` | ours `outline` | ours `agent` | ours `expanded` | items folded in `agent` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| example.com/ | 245 | 138 | 158 | 141 | 141 | 141 | 141 | 0 |
| en.wikipedia.org/wiki/Web_accessibility | 34412 | 11068 | 15390 | 13854 | 12152 | 13854 | 22906 | 104 |
| news.ycombinator.com/ | 8889 | 448 | 600 | 559 | 559 | 559 | 4805 | 89 |
| developer.mozilla.org/en-US/docs/Web/HTML | 6275 | 3114 | 3983 | 3776 | 3707 | 3776 | 4025 | 12 |
| playwright.dev/docs/aria-snapshots | 10875 | 8132 | 11310 | 9571 | 8888 | 9571 | 10593 | 50 |
| en.wikipedia.org/wiki/Alan_Turing | 96914 | 24166 | 32980 | 29414 | 23127 | 29414 | 63962 | 378 |
| en.wikipedia.org/wiki/Internet | 86327 | 24308 | 34552 | 30845 | 25184 | 30845 | 56837 | 305 |
| books.toscrape.com/ | 4657 | 532 | 715 | 663 | 663 | 663 | 3573 | 64 |
| quotes.toscrape.com/ | 1434 | 771 | 1094 | 997 | 728 | 997 | 997 | 0 |
| the-internet.herokuapp.com/ | 4033 | 2874 | 3664 | 3492 | 3492 | 3492 | 3492 | 0 |
| openlibrary.org/ | 4143 | 3178 | 3363 | 4041 | 3277 | 4050 | 4050 | 0 |
| nodejs.org/en | 1611 | 1163 | 1646 | 1447 | 1139 | 1447 | 1447 | 0 |
| getbootstrap.com/docs/5.3/getting-started/introduction/ | 8156 | 3687 | 5074 | 4493 | 3611 | 4490 | 6239 | 28 |
| webscraper.io/test-sites/e-commerce/allinone | 1501 | 856 | 1183 | 1133 | 1133 | 1133 | 1133 | 0 |
| en.wiktionary.org/wiki/serendipity | 5560 | 2830 | 4095 | 3760 | 3623 | 3760 | 3922 | 9 |
| www.selenium.dev/selenium/web/web-form.html | 303 | 212 | 296 | 296 | 296 | 296 | 296 | 0 |
| www.iana.org/ | 1150 | 662 | 938 | 919 | 919 | 919 | 919 | 0 |
| developer.mozilla.org/en-US/ | 3064 | 1609 | 2188 | 2122 | 2256 | 2256 | 2256 | 0 |
