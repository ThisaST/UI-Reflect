# UI-Reflect — Token Comparison Table

Serialization size only (no model calls, no cost). This is the cheap, immediately-publishable half of the benchmark.

**Arms:**

- **Arm A (ours):** UI-Reflect IR (`reflectPage` → `serialize`).
- **Arm B (incumbent — the REAL bar):** Playwright `page.locator("body").ariaSnapshot()` YAML. Actual Playwright output, not an approximation.
- **Arm C (STRAWMAN):** raw `Accessibility.getFullAXTree` JSON. Beating this is trivial and proves nothing on its own — it is included only to show the easy win and is labelled a strawman throughout.

Run: 2026-07-08T06:34:37.212Z against localhost:9222.

| URL | A cl100k | A o200k | B cl100k | B o200k | C cl100k | C o200k | A vs B (o200k) | A vs B (cl100k) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| https://example.com/ | 122 | 123 | 53 | 53 | 1463 | 1532 | -132.1% | -130.2% |
| https://news.ycombinator.com/ | 1531 | 1544 | 10076 | 10031 | 155458 | 162507 | +84.6% | +84.8% |
| https://en.wikipedia.org/wiki/Web_accessibility | 42413 | 42567 | 41501 | 41334 | 797251 | 831684 | -3.0% | -2.2% |

## Summary (Arm A vs Arm B — the incumbent)

- Comparable rows: 3/3.
- **Median reduction:** -3.0% (o200k), -2.2% (cl100k).
- **Mean reduction:** -16.8% (o200k), -15.9% (cl100k).
- N is small: treat these as indicative, not precise. The full per-URL distribution is the table above (no averaging away the outliers).

## Token gate (one HALF of the go/no-go)

The full gate (docs/benchmark-harness.md) needs BOTH ≥30% median token reduction vs Arm B AND task success within 3 points. This run decides only the token half.

- Token half: **FAIL** (median o200k reduction -3.0% vs the ≥30% bar).
- Task-success half: **PENDING** (Phase 4b, needs API budget).

## Headline

> UI-Reflect delivered -3.0% median (-16.8% mean) token reduction vs Playwright ARIA snapshots on N=3 pages (o200k_base). Task-success comparison pending (Phase 4b), so the full go/no-go gate is not yet decided.

---
_Arm C (raw AXTree) is a strawman; the meaningful comparison is Arm A vs Arm B (Playwright ARIA snapshot, the incumbent). Token counts use real tokenizers (js-tiktoken), never character proxies._
