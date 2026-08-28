# UI-Reflect — Token Comparison Table

Serialization size only (no model calls, no cost). This is the cheap, immediately-publishable half of the benchmark.

**Arms:**

- **Arm A (ours):** UI-Reflect IR (`reflectPage` → `serialize`).
- **Arm B (incumbent — the REAL bar):** Playwright `page.locator("body").ariaSnapshot()` YAML. Actual Playwright output, not an approximation.
- **Arm C (STRAWMAN):** raw `Accessibility.getFullAXTree` JSON. Beating this is trivial and proves nothing on its own — it is included only to show the easy win and is labelled a strawman throughout.

Run: 2026-07-19T14:40:42.043Z against localhost:9223.

| URL | A cl100k | A o200k | B cl100k | B o200k | C cl100k | C o200k | A vs B (o200k) | A vs B (cl100k) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| https://example.com/ | 40 | 40 | 53 | 53 | 1403 | 1470 | +24.5% | +24.5% |
| https://en.wikipedia.org/wiki/Web_accessibility | 13854 | 13809 | 36838 | 36695 | 765687 | 799037 | +62.4% | +62.4% |
| https://news.ycombinator.com/ | 516 | 524 | 10157 | 10137 | 155531 | 162658 | +94.8% | +94.9% |
| https://developer.mozilla.org/en-US/docs/Web/HTML | 3270 | 3301 | 5716 | 5752 | 95829 | 100193 | +42.6% | +42.8% |
| https://playwright.dev/docs/aria-snapshots | 8991 | 9041 | 7945 | 7981 | 279272 | 293029 | -13.3% | -13.2% |
| https://en.wikipedia.org/wiki/Alan_Turing | 25043 | 25158 | 90786 | 90950 | 1890628 | 1974657 | +72.3% | +72.4% |
| https://en.wikipedia.org/wiki/Internet | 27341 | 27360 | 87271 | 87037 | 1857466 | 1939195 | +68.6% | +68.7% |
| http://books.toscrape.com/ | 623 | 605 | 4679 | 4657 | 124089 | 129545 | +87.0% | +86.7% |
| https://quotes.toscrape.com/ | 887 | 876 | 1446 | 1434 | 34781 | 36410 | +38.9% | +38.7% |
| https://the-internet.herokuapp.com/ | 128 | 128 | 1059 | 1061 | 20916 | 21946 | +87.9% | +87.9% |
| https://openlibrary.org/ | 2580 | 2538 | 3759 | 3714 | 124016 | 130505 | +31.7% | +31.4% |
| https://nodejs.org/en | 1336 | 1352 | 1548 | 1558 | 49042 | 51366 | +13.2% | +13.7% |
| https://getbootstrap.com/docs/5.3/getting-started/introduction/ | 3932 | 3926 | 4498 | 4496 | 124562 | 130581 | +12.7% | +12.6% |
| https://webscraper.io/test-sites/e-commerce/allinone | 846 | 848 | 1267 | 1263 | 29220 | 30667 | +32.9% | +33.2% |
| https://en.wiktionary.org/wiki/serendipity | 2561 | 2570 | 4528 | 4509 | 123081 | 128440 | +43.0% | +43.4% |
| https://www.selenium.dev/selenium/web/web-form.html | 219 | 218 | 303 | 303 | 11944 | 12520 | +28.1% | +27.7% |
| https://www.iana.org/ | 694 | 700 | 1044 | 1036 | 22602 | 23658 | +32.4% | +33.5% |
| https://developer.mozilla.org/en-US/ | 2192 | 2170 | 3184 | 3168 | 59501 | 62131 | +31.5% | +31.2% |

## Summary (Arm A vs Arm B — the incumbent)

- Comparable rows: 18/18.
- **Median reduction:** +35.9% (o200k), +36.1% (cl100k).
- **Mean reduction:** +44.0% (o200k), +44.0% (cl100k).
- N is small: treat these as indicative, not precise. The full per-URL distribution is the table above (no averaging away the outliers).

## Token gate (one HALF of the go/no-go)

The full gate (docs/benchmark-harness.md) needs BOTH ≥30% median token reduction vs Arm B AND task success within 3 points. This run decides only the token half.

- Token half: **PASS** (median o200k reduction +35.9% vs the ≥30% bar).
- Task-success half: **PENDING** (Phase 4b, needs API budget).

## Headline

> UI-Reflect delivered 35.9% median (44.0% mean) token reduction vs Playwright ARIA snapshots on N=18 pages (o200k_base). Task-success comparison pending (Phase 4b), so the full go/no-go gate is not yet decided.

---
_Arm C (raw AXTree) is a strawman; the meaningful comparison is Arm A vs Arm B (Playwright ARIA snapshot, the incumbent). Token counts use real tokenizers (js-tiktoken), never character proxies._
