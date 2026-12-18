# @ui-reflect/reflect-web

The CDP web reflector: maps a live page's Chrome accessibility tree into the
UI-Reflect compact IR. Authoritative spec:
[`docs/web-reflector.md`](../../docs/web-reflector.md).

## Two entry points (transport-agnostic core)

The core must run both in Node and, later, in a Chrome extension, so it carries
**no Node-only imports**:

```ts
// Core — pure, transport-agnostic. Works anywhere.
import { reflectAXTree, ElementResolver, normalizeBox } from "@ui-reflect/reflect-web";

// Node — live CDP transport + page reflection (imports chrome-remote-interface).
import { connectCDP, reflectPage } from "@ui-reflect/reflect-web/node";
```

`reflectAXTree(axTree, opts)` takes a raw `Accessibility.getFullAXTree` result
(plus optional geometry/viewport) and returns `{ tree, backendIds }`. It talks
**raw CDP only** — never Playwright's tree processing, since we benchmark
against Playwright's ARIA snapshot.

## Default vs spatial mode

- **Default** (`spatial: false`) — **omits `bbox`**. This is what keeps us lighter
  than the ARIA-snapshot incumbent (which has no coordinates). No geometry calls
  are made, so it's also faster.
- **Spatial** (`spatial: true`) — gathers `DOM.getBoxModel` geometry and emits
  normalized 0–1000 `bbox` on every node, marks off-viewport actionable nodes
  with `off:1`, and is the mode for drag/geometry tasks.

This is the open decision carried into Phase 2 (see `docs/schema-spec.md`).

## Edge cases handled

| Case | Behavior |
|---|---|
| a11y-ignored / `aria-hidden` nodes | skipped, children reparented — **except** stateful form inputs, which are kept |
| Wrapper nodes (`generic`/`none`) | collapsed via `schema.prune()` |
| Repeated siblings (>10 identical) | first 3 + `…×N more` sentinel (`schema.prune()`) |
| Virtualized lists | name annotated `(virtualized, N of M)` from `setsize`; never claims completeness |
| Canvas / WebGL / opaque regions | emitted as `{role:"img", name:"canvas", aff:["c"]}`; `onOpaqueRegion(backendId, bbox)` hook for a future vision parser (not built in MVP) |
| Off-viewport actionable nodes | `off:1`, never dropped (spatial mode) |
| Element resolution | `backendIds` map + `ElementResolver` (invalidate all on nav, ids on diff `rm`) |

## Try it on a real page

The Phase 2 gate is *the reflector survives 20–30 real pages (incl. shadow DOM,
iframes, virtual lists) without crashing, and the elements an agent needs are
present.* To collect that evidence:

```bash
# 1. Launch Chrome with remote debugging (separate profile is safest):
chrome --remote-debugging-port=9222 --user-data-dir=/tmp/uir-profile

# 2. Reflect a page and print IR + token counts (builds first):
pnpm --filter @ui-reflect/reflect-web reflect:sample https://example.com
pnpm --filter @ui-reflect/reflect-web reflect:sample https://example.com --spatial
```

Run it against the fixed 7-page list from `docs/web-reflector.md` — a news
homepage, a SaaS dashboard, an e-commerce product list, a multi-step form, a
Gmail-like SPA (virtual list + shadow DOM), a page with same- and cross-origin
iframes, and a canvas app (Figma/Excalidraw) — and paste the token counts and any
crashes back. Token count per page must not grow >5% between reflector changes
without justification.

## Measured on real pages (Phase 2, headless Edge/Chromium, default mode)

Token counts via the real `o200k_base` tokenizer, after the omission-rule-6
text-fragment drop (`InlineTextBox`/`LineBreak` + StaticText echoes):

| Page | IR nodes | IR tokens | tokens/node | vs raw AXTree |
|---|---|---|---|---|
| example.com | 6 | 123 | 20.5 | 12× lighter |
| news.ycombinator.com | 78 | 1,544 | 19.8 | ~100× lighter |
| en.wikipedia.org (long article) | 2,011 | 42,567 | 21.2 | ~19× lighter |

Dropping the redundant text layers roughly **halved** IR tokens vs the first cut
(e.g. HN 3,242 → 1,544). tokens/node stays ~20 on real pages, under the ≤25 gate.
NOTE: "×N lighter" is vs the *raw AXTree* (a strawman). The real bar — vs
Playwright's ARIA snapshot — is measured in Phase 4 (`@ui-reflect/bench`).

## Known MVP limits (documented, not overclaimed)

- **Cross-origin iframes** need `Target.setAutoAttach {flatten:true}`; that OOPIF
  session wiring is not yet in `reflect-page.ts` (single-frame for now). Same-origin
  content already in the main AX tree is reflected.
- **Closed shadow roots** are invisible to the AX tree (open ones are pierced
  natively).
- **IDs follow the DOM node.** Pass one `StableIds` to every capture of a session
  (call `navigated()` when the main frame navigates) and an id never names a
  different element. An element the page re-creates gets a new id. Without a
  `StableIds`, ids are numbered afresh on each capture.
