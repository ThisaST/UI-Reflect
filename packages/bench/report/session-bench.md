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

- run started: 2026-08-28T10:57:58.040Z
- browser: Chrome/152.0.7977.64
- node: v22.14.0
- tokenizer: o200k_base
- repetitions: 3
- settle after each action: 1500ms

## Results by flow

### `storefront-browse` — Bookstore: category → product → back via breadcrumb

**Archetype: cross-page navigation.** Start: `http://books.toscrape.com/`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 12900 | 12900–12900 | — |
| `bare` | 3268 | 3268–3268 | 74.7% |
| `outline` | 3268 | 3268–3268 | 74.7% |
| `diff` | 3268 | 3268–3268 | 74.7% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 4657 | 684 | 684 | 684 *(full re-read)* |  |
| open Travel category | 3238 | 696 | 696 | 696 *(full re-read)* | diff: reset: navigated |
| open a product | 1767 | 1192 | 1192 | 1192 *(full re-read)* | diff: reset: navigated |
| breadcrumb back to Travel | 3238 | 696 | 696 | 696 *(full re-read)* | diff: reset: navigated |

### `quotes-paginate` — Quote listing: page forward three times

**Archetype: cross-page navigation.** Start: `https://quotes.toscrape.com/`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 5921 | 5921–5921 | — |
| `bare` | 3840 | 3840–3840 | 35.1% |
| `outline` | 2790 | 2790–2790 | 52.9% |
| `diff` | 3840 | 3840–3840 | 35.1% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 1434 | 1001 | 732 | 1001 *(full re-read)* |  |
| next page (1→2) | 1999 | 1107 | 835 | 1107 *(full re-read)* | diff: reset: navigated |
| next page (2→3) | 1221 | 829 | 566 | 829 *(full re-read)* | diff: reset: navigated |
| next page (3→4) | 1267 | 903 | 657 | 903 *(full re-read)* | diff: reset: navigated |

### `form-fill` — Web form: three fields then submit

**Archetype: same-page mutation.** Start: `https://www.selenium.dev/selenium/web/web-form.html`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 1257 | 1257–1257 | — |
| `bare` | 1290 | 1290–1290 | -2.6% |
| `outline` | 1290 | 1290–1290 | -2.6% |
| `diff` | 456 | 456–456 | 63.7% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 303 | 301 | 301 | 301 *(full re-read)* |  |
| type name | 308 | 311 | 311 | 43 |  |
| type password | 311 | 321 | 321 | 43 |  |
| type textarea | 314 | 327 | 327 | 39 |  |
| submit | 21 | 30 | 30 | 30 *(full re-read)* | diff: reset: navigated |

### `incremental-dom` — Add Element clicked four times — purely additive DOM change

**Archetype: same-page mutation.** Start: `https://the-internet.herokuapp.com/add_remove_elements/`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 480 | 480–480 | — |
| `bare` | 514 | 514–514 | -7.1% |
| `outline` | 514 | 514–514 | -7.1% |
| `diff` | 233 | 233–233 | 51.5% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 86 | 83 | 83 | 83 *(full re-read)* |  |
| add element 1 | 91 | 92 | 92 | 27 |  |
| add element 2 | 96 | 104 | 104 | 69 |  |
| add element 3 | 101 | 113 | 113 | 27 |  |
| add element 4 | 106 | 122 | 122 | 27 |  |

### `checkbox-toggle` — Toggle both checkboxes — the smallest possible state change

**Archetype: same-page mutation.** Start: `https://the-internet.herokuapp.com/checkboxes`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 293 | 293–293 | — |
| `bare` | 291 | 291–291 | 0.7% |
| `outline` | 291 | 291–291 | 0.7% |
| `diff` | 130 | 130–130 | 55.6% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 97 | 96 | 96 | 96 *(full re-read)* |  |
| toggle first checkbox | 99 | 99 | 99 | 20 |  |
| toggle it back | 97 | 96 | 96 | 14 |  |

### `wiki-read` — Wikipedia article: follow two in-article links

**Archetype: text-heavy read.** Start: `https://en.wikipedia.org/wiki/Alan_Turing`

| Strategy | Session total (median) | min–max | vs ARIA |
|---|---:|---:|---:|
| Playwright ARIA | 174992 | 174978–174992 | — |
| `bare` | 65248 | 65248–65248 | 62.7% |
| `outline` | 53857 | 53857–53857 | 69.2% |
| `diff` | 65248 | 65248–65248 | 62.7% |

Per-step detail (last repetition):

| Step | ARIA | `bare` | `outline` | `diff` | notes |
|---|---:|---:|---:|---:|---|
| initial load | 93658 | 27663 | 21566 | 27663 *(full re-read)* |  |
| follow link to Turing machine | 42436 | 23334 | 20398 | 23334 *(full re-read)* | diff: reset: navigated |
| follow link to Algorithm | 38898 | 14251 | 11893 | 14251 *(full re-read)* | diff: reset: navigated |

## Summary by archetype

| Flow | Archetype | ARIA | `bare` | `outline` | `diff` | best |
|---|---|---:|---:|---:|---:|---|
| `storefront-browse` | cross-page navigation | 12900 | 3268 | 3268 | 3268 | **`bare`** (74.7%) |
| `quotes-paginate` | cross-page navigation | 5921 | 3840 | 2790 | 3840 | **`outline`** (52.9%) |
| `form-fill` | same-page mutation | 1257 | 1290 | 1290 | 456 | **`diff`** (63.7%) |
| `incremental-dom` | same-page mutation | 480 | 514 | 514 | 233 | **`diff`** (51.5%) |
| `checkbox-toggle` | same-page mutation | 293 | 291 | 291 | 130 | **`diff`** (55.6%) |
| `wiki-read` | text-heavy read | 174992 | 65248 | 53857 | 65248 | **`outline`** (69.2%) |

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
