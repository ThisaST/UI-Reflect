# Perception modes — token cost vs Playwright ARIA snapshot

- date: 2026-12-16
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
| `bare-norefs` | **41.2%** | 47.1% | complete, no handles (not what an agent receives) |
| `full` | **22.0%** | 29.0% | complete (legacy encoding) |
| `bare` | **28.4%** | 35.1% | complete (lossless re-encoding) |
| `outline` | **38.1%** | 40.0% | prose deferred, retrievable by id |
| `agent` | **28.4%** | 35.3% | **what an agent receives**; long lists folded, expandable by id |
| `expanded` | **24.6%** | 25.9% | agent snapshot with every list expanded (equal information) |

## Per page (o200k tokens)

| Page | Playwright ARIA | ours `bare-norefs` | ours `full` | ours `bare` | ours `outline` | ours `agent` | ours `expanded` | items folded in `agent` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| example.com/ | 245 | 138 | 158 | 141 | 141 | 141 | 141 | 0 |
| en.wikipedia.org/wiki/Web_accessibility | 33881 | 11180 | 15324 | 13795 | 12093 | 13795 | 22642 | 96 |
| news.ycombinator.com/ | 9247 | 492 | 639 | 596 | 596 | 596 | 596 | 89 |
| developer.mozilla.org/en-US/docs/Web/HTML | 5727 | 2992 | 3946 | 3653 | 3584 | 3623 | 3623 | 0 |
| playwright.dev/docs/aria-snapshots | 8030 | 7788 | 10725 | 8794 | 8115 | 8794 | 8794 | 0 |
| en.wikipedia.org/wiki/Alan_Turing | 96468 | 24127 | 32800 | 29200 | 22911 | 29200 | 62649 | 370 |
| en.wikipedia.org/wiki/Internet | 85327 | 24183 | 34223 | 30520 | 24851 | 30514 | 55875 | 289 |
| books.toscrape.com/ | 4657 | 553 | 736 | 684 | 684 | 684 | 3923 | 64 |
| quotes.toscrape.com/ | 1434 | 775 | 1102 | 1001 | 732 | 1001 | 1001 | 0 |
| the-internet.herokuapp.com/ | 4033 | 2874 | 3664 | 3492 | 3492 | 3492 | 3492 | 0 |
| openlibrary.org/ | 4173 | 2561 | 3385 | 3299 | 3299 | 3299 | 3299 | 0 |
| nodejs.org/en | 1464 | 1096 | 1544 | 1348 | 1040 | 1348 | 1348 | 0 |
| getbootstrap.com/docs/5.3/getting-started/introduction/ | 4792 | 3219 | 4376 | 3668 | 2914 | 3668 | 3917 | 10 |
| webscraper.io/test-sites/e-commerce/allinone | 988 | 629 | 782 | 725 | 725 | 725 | 725 | 0 |
| en.wiktionary.org/wiki/serendipity | 5112 | 2563 | 3586 | 3273 | 3133 | 3273 | 3435 | 9 |
| www.selenium.dev/selenium/web/web-form.html | 303 | 217 | 302 | 301 | 301 | 301 | 301 | 0 |
| www.iana.org/ | 1096 | 720 | 989 | 973 | 973 | 973 | 973 | 0 |
| developer.mozilla.org/en-US/ | 3182 | 2010 | 2672 | 2525 | 2465 | 2465 | 2465 | 0 |
