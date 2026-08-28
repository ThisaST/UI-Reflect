# Perception modes — token cost vs Playwright ARIA snapshot

- date: 2026-08-28
- pages: 18 live (o200k_base tokenizer)
- Arm B is the REAL `page.locator('body').ariaSnapshot()` — the incumbent
- all our modes measured WITH ` #id` refs (what an agent receives); ARIA has no refs, so this is conservative against us
- outline text budget: prose <= 200 chars stays inline (short answers must stay reachable)
- `outline` withholds prose behind ` +<n>c #id` markers; `describe_element` returns it

## Median reduction vs Playwright ARIA

| Mode | Median reduction | Mean | Information |
|---|---:|---:|---|
| `full` | **21.3%** | 32.1% | complete (legacy encoding) |
| `bare` | **27.8%** | 37.8% | complete (lossless re-encoding) |
| `outline` | **34.8%** | 42.6% | prose deferred, retrievable by id |

## Per page (o200k tokens)

| Page | Playwright ARIA | ours `full` | ours `bare` | ours `outline` |
|---|---:|---:|---:|---:|
| example.com/ | 53 | 43 | 40 | 40 |
| en.wikipedia.org/wiki/Web_accessibility | 36625 | 16629 | 14968 | 13117 |
| news.ycombinator.com/ | 9856 | 604 | 565 | 565 |
| developer.mozilla.org/en-US/docs/Web/HTML | 5752 | 3926 | 3663 | 3594 |
| playwright.dev/docs/aria-snapshots | 7981 | 9992 | 8200 | 7592 |
| en.wikipedia.org/wiki/Alan_Turing | 106403 | 30991 | 27663 | 21566 |
| en.wikipedia.org/wiki/Internet | 84709 | 34304 | 30590 | 24960 |
| books.toscrape.com/ | 4657 | 736 | 684 | 684 |
| quotes.toscrape.com/ | 1434 | 1102 | 1001 | 732 |
| the-internet.herokuapp.com/ | 1061 | 167 | 164 | 164 |
| openlibrary.org/ | 3370 | 2915 | 2825 | 2825 |
| nodejs.org/en | 1489 | 1566 | 1366 | 1058 |
| getbootstrap.com/docs/5.3/getting-started/introduction/ | 4520 | 4426 | 3662 | 2903 |
| webscraper.io/test-sites/e-commerce/allinone | 962 | 775 | 717 | 717 |
| en.wiktionary.org/wiki/serendipity | 4352 | 3281 | 3021 | 2881 |
| www.selenium.dev/selenium/web/web-form.html | 303 | 302 | 301 | 301 |
| www.iana.org/ | 1096 | 989 | 973 | 973 |
| developer.mozilla.org/en-US/ | 3193 | 2647 | 2553 | 2553 |
