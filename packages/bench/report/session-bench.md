# Multi-turn session benchmark

## What this measures

Cumulative **perception cost** of driving a live page through a realistic
multi-step flow. No model is called — this is the payload an agent's context
would absorb, not an end-to-end task-success result. Task success is measured
separately by `task-bench` and is **not** established by these numbers.

| Strategy | Perception after each action |
|---|---|
| `ARIA` | Playwright `locator('body').ariaSnapshot()` — the incumbent |
| `bare` | our IR, prose inline without the `txt "…"` wrapper (default) |
| `outline` | our IR, prose deferred behind ` +<n>c #id` markers |
| `diff` | our IR once, then `get_ui_diff`; a RESET diff is charged as the full re-read it is |

## Method

- Each strategy runs each flow as an **independent pass on its own session**.
  Perceiving one step several ways in a single session consumes snapshot
  versions and perturbs the diff baseline.
- Each (flow, strategy) pair is repeated **3×**; tables report the median,
  with min–max shown where the spread is non-trivial. Live pages drift.
- Each arm addresses elements the way it naturally would: ours by ` #id`
  handle, Playwright's by role+name. Each arm drives its own tab.
- Tokens counted with the real tokenizer (`o200k_base`), never estimated.
- Unaddressable steps are recorded in the notes column, never dropped.

## Environment

- run started: 2026-12-25T22:11:26.816Z
- browser: Chrome/159.0.8154.113
- node: v26.8.1
- tokenizer: o200k_base
- repetitions: 3
- settle after each action: 1500ms

## Results by flow

### `storefront-browse` — Bookstore: category → product → back via breadcrumb

**Archetype: cross-page navigation.** Start: `http://books.toscrape.com/`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 12900 | 12900–12900 | — |
| `bare` | 1792 | 1792–1792 | 86.1% |
| `outline` | 1792 | 1792–1792 | 86.1% |
| `diff` | 1792 | 1792–1792 | 86.1% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 4657 | 375 | 375 | 375 *(full re-read)* |  |
| open Travel category | 3238 | 381 | 381 | 381 *(full re-read)* | diff: reset: navigated |
| open a product | 1767 | 655 | 655 | 655 *(full re-read)* | diff: reset: navigated |
| breadcrumb back to Travel | 3238 | 381 | 381 | 381 *(full re-read)* | diff: reset: navigated |

### `quotes-paginate` — Quote listing: page forward three times

**Archetype: cross-page navigation.** Start: `https://quotes.toscrape.com/`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 5921 | 5921–5921 | — |
| `bare` | 3565 | 3565–3565 | 39.8% |
| `outline` | 2527 | 2527–2527 | 57.3% |
| `diff` | 3565 | 3565–3565 | 39.8% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 1434 | 936 | 670 | 936 *(full re-read)* |  |
| next page (1→2) | 1999 | 1036 | 767 | 1036 *(full re-read)* | diff: reset: navigated |
| next page (2→3) | 1221 | 761 | 501 | 761 *(full re-read)* | diff: reset: navigated |
| next page (3→4) | 1267 | 832 | 589 | 832 *(full re-read)* | diff: reset: navigated |

### `form-fill` — Web form: three fields then submit

**Archetype: same-page mutation.** Start: `https://www.selenium.dev/selenium/web/web-form.html`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 1257 | 1257–1257 | — |
| `bare` | 1114 | 1114–1114 | 11.4% |
| `outline` | 1114 | 1114–1114 | 11.4% |
| `diff` | 358 | 358–358 | 71.5% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 303 | 267 | 267 | 267 *(full re-read)* |  |
| type name | 308 | 271 | 271 | 23 |  |
| type password | 311 | 275 | 275 | 23 |  |
| type textarea | 314 | 277 | 277 | 21 |  |
| submit | 21 | 24 | 24 | 24 *(full re-read)* | diff: reset: navigated |

### `incremental-dom` — Add Element clicked four times — purely additive DOM change

**Archetype: same-page mutation.** Start: `https://the-internet.herokuapp.com/add_remove_elements/`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 725 | 725–725 | — |
| `bare` | 610 | 610–610 | 15.9% |
| `outline` | 610 | 610–610 | 15.9% |
| `diff` | 323 | 323–323 | 55.4% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 133 | 104 | 104 | 104 *(full re-read)* |  |
| add element 1 | 139 | 113 | 113 | 51 |  |
| add element 2 | 145 | 122 | 122 | 69 |  |
| add element 3 | 151 | 131 | 131 | 48 |  |
| add element 4 | 157 | 140 | 140 | 51 |  |

### `checkbox-toggle` — Toggle both checkboxes — the smallest possible state change

**Archetype: same-page mutation.** Start: `https://the-internet.herokuapp.com/checkboxes`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 440 | 440–440 | — |
| `bare` | 363 | 363–363 | 17.5% |
| `outline` | 363 | 363–363 | 17.5% |
| `diff` | 158 | 158–158 | 64.1% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 146 | 120 | 120 | 120 *(full re-read)* |  |
| toggle first checkbox | 148 | 123 | 123 | 20 |  |
| toggle it back | 146 | 120 | 120 | 18 |  |

### `wiki-read` — Wikipedia article: follow two in-article links

**Archetype: text-heavy read.** Start: `https://en.wikipedia.org/wiki/Alan_Turing`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 182608 | 182608–182608 | — |
| `bare` | 53849 | 53849–53849 | 70.5% |
| `outline` | 42922 | 42922–42922 | 76.5% |
| `diff` | 53849 | 53849–53849 | 70.5% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 96914 | 22138 | 16149 | 22138 *(full re-read)* |  |
| follow link to Turing machine | 46327 | 20518 | 17744 | 20518 *(full re-read)* | diff: reset: navigated |
| follow link to Algorithm | 39367 | 11193 | 9029 | 11193 *(full re-read)* | diff: reset: navigated |

## Summary by archetype

| Flow | Archetype | ARIA | `bare` | `outline` | `diff` | best |
|---|---|---:|---:|---:|---:|---|
| `storefront-browse` | cross-page navigation | 12900 | 1792 | 1792 | 1792 | **`bare`** (86.1%) |
| `quotes-paginate` | cross-page navigation | 5921 | 3565 | 2527 | 3565 | **`outline`** (57.3%) |
| `form-fill` | same-page mutation | 1257 | 1114 | 1114 | 358 | **`diff`** (71.5%) |
| `incremental-dom` | same-page mutation | 725 | 610 | 610 | 323 | **`diff`** (55.4%) |
| `checkbox-toggle` | same-page mutation | 440 | 363 | 363 | 158 | **`diff`** (64.1%) |
| `wiki-read` | text-heavy read | 182608 | 53849 | 42922 | 53849 | **`outline`** (76.5%) |

> There is deliberately no single headline average across flows. The
> archetypes behave differently on purpose — cross-page navigation resets the
> diff baseline, same-page mutation is where diffing pays — and a mean over
> them would describe no real workload.

## Limitations

- **Perception cost only.** No model was called; this says nothing about
  whether an agent succeeds as often under each strategy.
- **Live pages drift.** Repetitions capture run-to-run spread, not
  week-to-week site changes.
- **Flows are hand-written**, not sampled from a task distribution; they were
  chosen to separate archetypes, not to represent typical agent traffic.
- `outline` savings depend on prose volume, so control-dense pages show
  little difference from `bare`.

## Reproducing

```bash
chrome --headless=new --remote-debugging-port=9222 --user-data-dir=/tmp/uir
pnpm --filter @ui-reflect/bench session-bench --port 9222 --reps 3
```
