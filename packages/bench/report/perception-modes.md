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
| `bare-norefs` | **46.9%** | 51.4% | complete, no handles (not what an agent receives) |
| `full` | **27.7%** | 34.3% | complete (legacy encoding) |
| `bare` | **31.6%** | 38.6% | complete (lossless re-encoding) |
| `outline` | **38.4%** | 42.4% | prose deferred, retrievable by id |
| `agent` | **31.5%** | 38.3% | **what an agent receives**; long lists folded, expandable by id |
| `expanded` | **26.8%** | 25.2% | agent snapshot with every list expanded (equal information) |

## Per page (o200k tokens)

| Page | Playwright ARIA | ours `bare-norefs` | ours `full` | ours `bare` | ours `outline` | ours `agent` | ours `expanded` | items folded in `agent` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| example.com/ | 245 | 138 | 158 | 141 | 141 | 141 | 141 | 0 |
| en.wikipedia.org/wiki/Web_accessibility | 34412 | 11043 | 15346 | 13829 | 12127 | 13829 | 22881 | 104 |
| news.ycombinator.com/ | 8849 | 477 | 629 | 588 | 588 | 588 | 4823 | 89 |
| developer.mozilla.org/en-US/docs/Web/HTML | 6275 | 3039 | 4042 | 3719 | 3650 | 3776 | 4025 | 12 |
| playwright.dev/docs/aria-snapshots | 10875 | 7217 | 9692 | 8637 | 7929 | 8637 | 9659 | 50 |
| en.wikipedia.org/wiki/Alan_Turing | 96914 | 24138 | 32931 | 29386 | 23099 | 29386 | 63893 | 378 |
| en.wikipedia.org/wiki/Internet | 99507 | 24271 | 34484 | 30806 | 25112 | 30806 | 56798 | 305 |
| books.toscrape.com/ | 4657 | 532 | 715 | 663 | 663 | 663 | 3573 | 64 |
| quotes.toscrape.com/ | 1434 | 771 | 1094 | 997 | 728 | 997 | 997 | 0 |
| the-internet.herokuapp.com/ | 4033 | 2874 | 3664 | 3492 | 3492 | 3492 | 3492 | 0 |
| openlibrary.org/ | 4143 | 3178 | 4127 | 4041 | 4041 | 4050 | 4050 | 0 |
| nodejs.org/en | 1604 | 1163 | 1646 | 1447 | 1139 | 1447 | 1447 | 0 |
| getbootstrap.com/docs/5.3/getting-started/introduction/ | 8156 | 3394 | 4561 | 4192 | 3571 | 4192 | 5941 | 28 |
| webscraper.io/test-sites/e-commerce/allinone | 1575 | 896 | 1226 | 1173 | 1173 | 1173 | 1173 | 0 |
| en.wiktionary.org/wiki/serendipity | 5560 | 2826 | 4074 | 3756 | 3621 | 3756 | 3918 | 9 |
| www.selenium.dev/selenium/web/web-form.html | 303 | 212 | 296 | 296 | 296 | 296 | 296 | 0 |
| www.iana.org/ | 1150 | 687 | 963 | 944 | 944 | 944 | 944 | 0 |
| developer.mozilla.org/en-US/ | 3064 | 1609 | 2188 | 2122 | 2256 | 2256 | 2256 | 0 |
