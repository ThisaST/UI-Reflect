# Web Reflector — @ui-reflect/reflect-web

## Pipeline

```
CDP connect → Accessibility.enable() → Accessibility.getFullAXTree
  → walk, skipping ignored/aria-hidden (keep stateful)
  → drop text fragments: InlineTextBox/LineBreak, and StaticText leaves whose
    name echoes the parent (schema-spec.md omission rule 6 — reflector-side,
    needs AX parent context)
  → merge geometry (DOM.getBoxModel / Page.getLayoutMetrics per backendNodeId) [spatial mode]
  → normalize coords to 0–1000 ints (round, clamp) [spatial mode]
  → assign ids (depth-first, "e1".."eN")
  → prune (omission rules in schema-spec.md: wrapper collapse, dedup, invisible drop, clamp)
  → serialize
```

## CDP specifics

- Connect via `chrome-remote-interface` or Playwright's raw CDP session (`context.newCDPSession(page)`). Prefer raw CDP — we benchmark AGAINST Playwright's snapshot, so don't depend on their tree processing.
- `Accessibility.enable()` BEFORE `getFullAXTree` — keeps AXNodeIds consistent between calls in a session.
- Each AXNode carries `backendDOMNodeId`; use `DOM.getBoxModel({backendNodeId})` for geometry. Batch these — one call per interesting node, skip nodes already pruned.
- Viewport size from `Page.getLayoutMetrics` → `cssVisualViewport`. Normalize: `x' = round(x / vw * 1000)`.
- Mark off-viewport nodes (y > 1000) but keep them if actionable; agents need to know scrolling reveals them. Add `off:1` flag rather than dropping.

## Edge cases (test each explicitly)

1. **Iframes (same-origin):** `FrameTracker` reads each frame's tree with `getFullAXTree({frameId})` and grafts it under the `<iframe>` node.
2. **Cross-origin iframes:** the same, over a session of their own (`Target.setAutoAttach`, `flatten:true`). Node ids repeat between processes, so ids are keyed per frame document. A frame that cannot be read stays as a bare `Iframe` line.
3. **Shadow DOM:** the AX tree pierces open shadow roots natively (unlike raw DOM). Verify with a fixture using slots + `aria-owns`. Closed shadow roots are in the tree as well, and can be acted on.
4. **Virtualized lists:** only rendered rows exist in the tree. Detect scroll containers (`s` affordance) and set `name` sentinel like "list (virtualized, N visible)". Never claim completeness.
5. **Canvas/WebGL:** no semantics. Emit `{role:"img", name:"canvas", aff:["c"]}` with bbox, plus a hook point `onOpaqueRegion(bbox)` where a vision parser (OmniParser-style) can be plugged later. Do NOT build the vision path in MVP.
6. **aria-hidden but stateful:** keep hidden form inputs that hold values.
7. **SPAs/react re-renders:** snapshot is point-in-time. Re-snapshot after actions; use the diff path. Never cache backendNodeIds across navigations.

## Things to press without a role

The accessibility tree shows `<div onclick>`, an `<a>` without `href`, a clickable
row or a `draggable` card as plain text. `node/clickables.ts` finds them with one
`DOMSnapshot.captureSnapshot` per process and gives them `c`, and so an `#id`:

- `draggable="true"`; a click listener plus a hand cursor (`pointer`, `grab`, `move`);
- the outermost element with a hand cursor, if it shows something and holds no real control;
- a click listener alone, on at most 200 characters without a control in them;
- a label whose own field is not drawn.

Parts of a real control never count. Not found: double-click and context-menu
handlers without a hand cursor, and drop targets. `run_steps` reaches those by
their text. An editor (`contenteditable`) without a role is an `inp`. Characters
of icon fonts (private use) are removed from names.

## Element resolution (agent acts on a node)

Keep a session-scoped map `id → backendDOMNodeId`. Expose `resolve(id)` returning a fresh `DOM.resolveNode` RemoteObject so callers can click/type via CDP (`Input.dispatchMouseEvent` at bbox center as fallback). Invalidate the whole map on navigation or after any diff with `rm` entries touching ancestors.

## Chrome extension mode (post-MVP, keep in mind)

The library must be transport-agnostic: core takes an abstract `CDPTransport`. Later, a Chrome extension with the `debugger` permission provides the same transport against the user's live logged-in browser (persistent yellow banner is expected UX). Don't hardcode Node-only assumptions (no `fs` in core reflect logic).

## Testing checklist for the human

After each reflector change, run `pnpm reflect:sample` against this fixed page list and paste token counts + any crashes:
- a news homepage (dense text), a SaaS dashboard (widgets), an e-commerce product list (repeated items), a multi-step form, a Gmail-like SPA (virtual list + shadow DOM), a page with same-origin and cross-origin iframes, a canvas-heavy app (Figma/Excalidraw).
Regression: token count per page must not grow >5% without an explicit justification in the PR.
