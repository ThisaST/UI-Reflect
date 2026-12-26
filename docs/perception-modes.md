# Layered perception — design and evidence

The competitive landscape moved in 2026: `browser-use` dropped Playwright for
raw CDP, Playwright shipped a CLI that is ~4× cheaper than Playwright MCP, and
Vercel Labs shipped `agent-browser` (Rust, direct CDP, accessibility tree with
`@e1` refs). Public write-ups credit `agent-browser` with "200–400 tokens per
page", which reads like a direct threat to this project's premise.

**It is not, and the measurements say why.** `agent-browser`'s cheap number comes
from its `-i` (interactive-only) mode, which discards page prose. At equal
information content our encoding is *substantially* cheaper than theirs. Their
advantage is layering, not encoding — so this project added layering.

## The three prose modes

| Mode | Prose | Use |
|---|---|---|
| `full` | `txt "…"` wrapper on every text node | legacy; parsers that expect it |
| `bare` | text content alone, and each thing said once | **default** — cheaper, same words and controls as `full` (both clip a text after 200 characters) |
| `outline` | deferred behind ` +<n>c #id` markers | navigation-heavy work on text-heavy pages |

`bare` is a pure win: a text node carries no state, affordance, or ref, so the
`txt` tag and quotes are pure overhead. Since 2026-12-26 it also joins neighbouring
texts, puts plain table rows on one line, and leaves out inline wrappers, empty lines
and words that a name has already said ([rules](schema-spec.md#serialization)). `outline`
builds on the same layout.

`outline` defers prose and marks each container with how many characters it is
holding and which id returns them (`describe_element`). It is **not** a simple
"drop the text" filter, because that was measured to be actively harmful — see
below.

## What the measurements actually showed

Measured on 18 live pages, `o200k_base`, reproducible via
`pnpm --filter @ui-reflect/bench perception-modes`. Re-measured 2026-12-26 with
Playwright's snapshot captured in the same loop, and with two new columns taken
through `ReflectSession` (the object behind `get_ui_snapshot`):

| Comparison (vs Playwright ARIA) | Median |
|---|---:|
| `get_ui_snapshot` as served: `bare`, `#id` handles, long lists folded | **50.5%** |
| the same with every folded list expanded (texts still clipped at 200 characters) | **46.3%** |
| `outline`, with handles | **53.2%** |
| `bare` without handles (encoding only; not what an agent receives) | 61.3% |

The first row is the one that counts for an agent. It was 31.4%, and 25.4% with lists
expanded, on 2026-12-22, before `bare` began to say each thing once. Texts were clipped at 80 characters until 2026-12-26, which
kept 77% of the visible words as served instead of 96%, for about half a point more saving. The last row is the comparison the earlier 40.8% headline used: it left
out the handles an agent needs to act at all.

Against `agent-browser` (measured 2026-08 with the old no-handles method, not
re-measured):

| Comparison | Median |
|---|---:|
| `bare` vs `agent-browser` full snapshot (equal information) | 41.8% |
| `outline` vs `agent-browser` full snapshot | 52.0% |
| `outline` vs `agent-browser -i` (their most aggressive mode) | −12.3% |

The last row is the honest one to keep in view: their `-i` is ~12% smaller than
our `outline`, because it throws away short factual strings — prices, counts,
table cells — that our round-trip test showed are exactly what extraction tasks
read. We chose not to match that number. Whether the trade is correct is a
task-success question, not a token question, and it is unresolved until the
task sweep runs.

### Three findings that changed the design

1. **Whitespace is free.** Switching to 1-space indent saved **0.1%**, and
   depth-capping saved **0.0%** — BPE already merges runs of spaces. Two
   "obvious" optimizations, both worthless. Only measurement caught it.
2. **Prose is 55.4% of a payload** (interactive elements 26%, headings 2.6%).
   That is where the budget is, and it is why `bare` and `outline` target it.
3. **Naive deferral loses answers.** Deferring every text node scored well on
   tokens and then failed the round-trip test: prose directly under the root has
   no handle (the root deliberately carries none), so it became unreachable, and
   on text-light pages the markers cost *more* than the prose they replaced
   (85 tokens vs 83).

Hence the container-level **text budget** (`DEFAULT_TEXT_BUDGET`, 200 chars):
prose is deferred only when a container holds enough of it to be worth
deferring, only when that container can carry a handle, and never when it would
strand the text. Budgeting per *container* rather than per *node* matters
because names are already truncated at `NAME_MAX`, so a region's cost is driven
by how many text runs it holds, not how long any one of them is.

The result is a mode that is sound rather than merely small: on the Alan Turing
article, `outline` saves 22% while leaving the infobox — including the birth
year a typical task asks for — inline and directly readable.

## Reproducing

```bash
pnpm --filter @ui-reflect/bench perception-modes            # launches its own headless Chrome
pnpm --filter @ui-reflect/bench perception-modes --port 9222 # or use a running one
```

For the `agent-browser` comparison, `packages/bench/bin/collect-agent-browser.sh`
collects its snapshots (`npm i agent-browser`) in `full`, `compact`,
`interactive`, and `interactive+urls` modes over the same page list.

## Still open

`outline` is verified for **token cost** and **answer reachability**, not yet for
**task success**. The Phase 4b sweep must run all three modes before any mode
becomes the recommended default for agent workloads.

---

# Worked example — a whole agent session, costed

Everything above measures a *single* snapshot. An agent does not take one
snapshot: it perceives, acts, and re-perceives. `pnpm --filter @ui-reflect/bench
worked-example` replays two realistic flows and charges every strategy for the
whole session. It is also the first thing here to exercise `get_ui_diff`, which
the docs had long claimed was "the biggest multi-turn saver" without evidence.

## Flow 1 — storefront browse (cross-page)

`books.toscrape.com`: home → Travel category → a product → back to Travel.

| | Playwright ARIA | ours `bare` | ours `diff` |
|---|---:|---:|---:|
| session total | 12,900 | **1,843** | 1,843 |

**85.7% cheaper over the session.** `diff` matches `bare` and beats it nowhere:
every step is a new document, so the diff baseline resets and each "diff" is
really a full read. The report labels each one *(reset → full read)* rather than
quietly banking it as a saving.

## Flow 2 — form completion (same-page)

`selenium.dev/selenium/web/web-form.html`: fill three fields, submit.

| | Playwright ARIA | ours `bare` | ours `diff` |
|---|---:|---:|---:|
| session total | 1,257 | 1,114 | **358** |
| reduction | — | **11.4%** | **71.5%** |

Two things worth stating plainly:

1. **Our full snapshot saves little here (11.4%; before 2026-12-26 it lost by 2.6%).**
   On a small, control-dense page there is no prose to compress and our `#id`
   handles are added weight. A single headline median hides this.
2. **The diff turns that into a 71.5% win.** Individual steps cost 23, 23
   and 21 tokens against ARIA's 308, 311 and 314 — over 13× cheaper per step,
   because a filled field is a handful of changed nodes, not a document.

## What this implies for using the library

The right strategy is workload-dependent, and the two flows point opposite ways:

- **Navigation-heavy work** (browsing, search, link-following): the snapshot
  itself is the win. `diff` cannot help across documents.
- **In-page work** (forms, filters, expanding panels, live-updating widgets):
  take one snapshot, then `get_ui_diff`. This is where the multi-turn claim is
  real, and where a full re-read is most wasteful.
- **Text-heavy pages**: add `outline` and expand with `describe_element`.

A caveat found while building this: perceiving the same step several different
ways inside one session evicts the diff baseline (only the last few snapshots
are retained), which makes every diff look like a reset. The benchmark therefore
runs each strategy as an independent pass, and `ReflectSession.render()` exists
so a caller can re-serialize the stored snapshot in another mode without
spending a capture.
