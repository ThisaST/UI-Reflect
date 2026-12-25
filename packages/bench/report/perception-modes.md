# Perception modes — token cost vs Playwright ARIA snapshot

- date: 2026-12-25
- pages: 18 of 18 live (o200k_base tokenizer)
- Arm B is the REAL `page.locator('body').ariaSnapshot()` — the incumbent — captured live in the same loop as ours
- every column reads the page 2 s after its load event; until 2026-12-25 Playwright's read at once and ours after 0.8 s
- `full`/`bare`/`outline` measured WITH ` #id` refs; `bare-norefs` without (like-for-like encoding, no handles either side)
- `agent` = get_ui_snapshot exactly as served (ReflectSession: `bare` + refs, long sibling runs collapsed to `…×N more #id`)
- `expanded` = the same after acting on every `…×N more` sentinel: every list item present (ARIA never folds lists)
- outline text budget: prose <= 200 chars stays inline (short answers must stay reachable)
- `outline` withholds prose behind ` +<n>c #id` markers; `describe_element` returns it

## Median reduction vs Playwright ARIA

| Mode | Median reduction | Mean | Information |
|---|---:|---:|---|
| `bare-norefs` | **61.7%** | 64.9% | long lists folded, texts clipped at 80 characters; no handles (not what an agent receives) |
| `full` | **31.6%** | 36.0% | the same with handles (legacy encoding) |
| `bare` | **51.4%** | 55.6% | the same as `full`, shorter encoding |
| `outline` | **55.6%** | 59.8% | prose deferred, retrievable by id |
| `agent` | **51.0%** | 55.6% | **what an agent receives**; long lists folded, expandable by id |
| `expanded` | **49.1%** | 46.6% | agent snapshot with every list expanded; texts clipped at 80 characters |

## Per page (o200k tokens)

| Page | Playwright ARIA | ours `bare-norefs` | ours `full` | ours `bare` | ours `outline` | ours `agent` | ours `expanded` | items folded in `agent` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| example.com/ | 245 | 138 | 158 | 141 | 141 | 141 | 141 | 0 |
| en.wikipedia.org/wiki/Web_accessibility | 34412 | 8299 | 15346 | 10224 | 8616 | 10224 | 17255 | 104 |
| news.ycombinator.com/ | 9035 | 298 | 592 | 406 | 406 | 406 | 3586 | 89 |
| developer.mozilla.org/en-US/docs/Web/HTML | 6577 | 2016 | 4042 | 2566 | 2508 | 2566 | 2746 | 12 |
| playwright.dev/docs/aria-snapshots | 10875 | 4994 | 10579 | 5985 | 4586 | 5994 | 6514 | 50 |
| en.wikipedia.org/wiki/Alan_Turing | 96914 | 17659 | 32943 | 22138 | 16149 | 22138 | 49201 | 378 |
| en.wikipedia.org/wiki/Internet | 86503 | 18177 | 34531 | 23639 | 18401 | 23649 | 43808 | 305 |
| books.toscrape.com/ | 4657 | 298 | 589 | 375 | 375 | 375 | 1903 | 64 |
| quotes.toscrape.com/ | 1434 | 717 | 1094 | 936 | 670 | 936 | 936 | 0 |
| the-internet.herokuapp.com/ | 4033 | 1646 | 3664 | 1969 | 1969 | 1969 | 1969 | 0 |
| openlibrary.org/ | 5593 | 2225 | 4212 | 2904 | 2904 | 2941 | 2941 | 0 |
| nodejs.org/en | 1611 | 830 | 1646 | 1109 | 923 | 1109 | 1109 | 0 |
| getbootstrap.com/docs/5.3/getting-started/introduction/ | 8414 | 2557 | 5072 | 3029 | 2077 | 3031 | 4100 | 28 |
| webscraper.io/test-sites/e-commerce/allinone | 1538 | 648 | 1145 | 819 | 819 | 819 | 819 | 0 |
| en.wiktionary.org/wiki/serendipity | 5600 | 2127 | 4047 | 2713 | 2599 | 2749 | 2857 | 9 |
| www.selenium.dev/selenium/web/web-form.html | 303 | 187 | 299 | 267 | 267 | 267 | 267 | 0 |
| www.iana.org/ | 1150 | 445 | 938 | 592 | 592 | 592 | 592 | 0 |
| developer.mozilla.org/en-US/ | 3593 | 1190 | 2158 | 1524 | 1524 | 1524 | 1524 | 0 |
