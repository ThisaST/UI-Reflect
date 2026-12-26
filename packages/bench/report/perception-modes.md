# Perception modes — token cost vs Playwright ARIA snapshot

- date: 2026-12-26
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
| `bare-norefs` | **61.3%** | 61.0% | long lists folded, texts clipped at 200 characters; no handles (not what an agent receives) |
| `full` | **26.9%** | 32.2% | the same with handles (legacy encoding) |
| `bare` | **50.9%** | 51.8% | the same as `full`, shorter encoding |
| `outline` | **53.2%** | 57.4% | prose deferred, retrievable by id |
| `agent` | **50.5%** | 51.8% | **what an agent receives**; long lists folded, expandable by id |
| `expanded` | **46.3%** | 42.7% | agent snapshot with every list expanded; texts clipped at 200 characters |

## Per page (o200k tokens)

| Page | Playwright ARIA | ours `bare-norefs` | ours `full` | ours `bare` | ours `outline` | ours `agent` | ours `expanded` | items folded in `agent` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| example.com/ | 245 | 229 | 245 | 232 | 232 | 232 | 232 | 0 |
| en.wikipedia.org/wiki/Web_accessibility | 34412 | 10066 | 17082 | 11994 | 8609 | 11994 | 19114 | 104 |
| news.ycombinator.com/ | 9008 | 335 | 585 | 443 | 443 | 443 | 3599 | 89 |
| developer.mozilla.org/en-US/docs/Web/HTML | 6589 | 2343 | 4353 | 2893 | 2331 | 2893 | 3073 | 12 |
| playwright.dev/docs/aria-snapshots | 10875 | 5396 | 10984 | 6388 | 4704 | 6397 | 6917 | 50 |
| en.wikipedia.org/wiki/Alan_Turing | 96914 | 20313 | 35448 | 24792 | 16033 | 24792 | 52316 | 378 |
| en.wikipedia.org/wiki/Internet | 86503 | 20100 | 36330 | 25565 | 18139 | 25575 | 46262 | 305 |
| books.toscrape.com/ | 4657 | 305 | 595 | 382 | 382 | 382 | 1914 | 64 |
| quotes.toscrape.com/ | 1434 | 737 | 1114 | 956 | 671 | 956 | 956 | 0 |
| the-internet.herokuapp.com/ | 4033 | 1655 | 3724 | 1978 | 1978 | 1978 | 1978 | 0 |
| openlibrary.org/ | 6083 | 2354 | 4471 | 3036 | 3036 | 3073 | 3073 | 0 |
| nodejs.org/en | 1611 | 854 | 1668 | 1133 | 903 | 1133 | 1133 | 0 |
| getbootstrap.com/docs/5.3/getting-started/introduction/ | 8409 | 2687 | 5198 | 3171 | 2104 | 3160 | 4230 | 28 |
| webscraper.io/test-sites/e-commerce/allinone | 1512 | 650 | 1148 | 821 | 821 | 821 | 821 | 0 |
| en.wiktionary.org/wiki/serendipity | 5600 | 2172 | 4072 | 2758 | 2623 | 2794 | 2902 | 9 |
| www.selenium.dev/selenium/web/web-form.html | 303 | 187 | 299 | 267 | 267 | 267 | 267 | 0 |
| www.iana.org/ | 1150 | 476 | 964 | 623 | 623 | 623 | 623 | 0 |
| developer.mozilla.org/en-US/ | 3598 | 1368 | 2337 | 1703 | 1703 | 1703 | 1703 | 0 |
