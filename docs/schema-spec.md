# Schema Spec — @ui-reflect/schema

> **OPEN DECISION carried into Phase 2 — `bbox` default omission.**
> As implemented in Phase 1, the **default snapshot omits `bbox`**. Measured
> reason: a 4-integer bbox costs ~half a node's tokens, and Playwright's ARIA
> snapshot (the incumbent we must beat by ≥30%) carries no coordinates — so
> emitting bbox by default would make UI-Reflect *heavier* than the baseline.
> `bbox` stays a first-class, fully-supported field for (1) an opt-in "spatial"
> snapshot mode, (2) canvas / opaque nodes with no accessible name, and (3)
> `describe_element`. The reflector (Phase 2) must therefore support **two
> modes**: default (no bbox) and spatial (with bbox). Final ratification of this
> as the permanent default is a Phase 2 decision point — revisit once the
> reflector produces real numbers on live pages.

## Node shape (canonical)

```typescript
interface UINode {
  id: string;              // within-snapshot ref: "e1", "e21". Root is "root".
  role: Role;              // short ARIA-aligned code, see table
  name?: string;           // accessible name, trimmed, max 80 chars (truncate with …)
  bbox?: [number, number, number, number]; // x,y,w,h — integers 0–1000, viewport-normalized
  state?: Partial<{
    chk: boolean | "mixed"; // checked
    dis: true;              // disabled (only emit when true)
    exp: boolean;           // expanded
    sel: true;              // selected (only emit when true)
    val: string;            // current value, max 40 chars
  }>;
  aff?: Aff[];             // affordances, only when actionable
  ch?: string[];           // child ids
  src?: "ax" | "dom" | "vision"; // omit when "ax" (the default)
}
```

## Role codes (short forms — token savings live here)

| code | ARIA role | code | ARIA role |
|---|---|---|---|
| btn | button | lnk | link |
| inp | textbox | chk | checkbox |
| rad | radio | sel | combobox/select |
| img | img | txt | statictext/paragraph |
| hdg | heading | lst | list |
| itm | listitem | tbl | table |
| row | row | cel | cell |
| nav | navigation | frm | form |
| dlg | dialog | tab | tab |
| grp | group (only when it has a name) | doc | root document |

Anything else: use the full ARIA role string. Never invent roles.

## Affordance codes

`c` = clickable, `t` = typeable/editable, `s` = scrollable, `f` = focusable-only, `h` = hoverable-reveals (menus).
Only emit `aff` when the node is actionable — pure text/images omit it.

## Omission rules (this is where compression comes from)

1. Omit any field at its default: `src:"ax"`, `state` when all defaults, `aff` on non-actionable nodes, `ch` when empty.
2. Drop nodes with role `generic`/`none` that have no name, no affordances, and exactly ≤1 child — reparent the child (wrapper collapse). Apply recursively.
3. Drop invisible nodes (zero-area bbox or `aria-hidden`) EXCEPT when they hold form state.
4. Deduplicate repeated siblings: for lists >10 visually-identical items, emit the first 3 fully plus `{id, role:"itm", name:"…×47 more"}` sentinel. The full list stays fetchable via `describe_element`.
5. `name` truncation at 80 chars; `val` at 40. Full text via `describe_element`.
6. **Text-fragment / echo drop (reflector-side).** Drop pure layout fragments
   (`InlineTextBox`, `LineBreak`) outright, and drop a `StaticText`/`text` **leaf**
   whose accessible name exactly equals its parent's name (e.g. heading "Docs" →
   StaticText "Docs") — the surviving parent already carries the name, so the
   child is pure redundancy. Never drop a stateful node this way, and keep any
   StaticText that adds text the parent lacks (e.g. an `aria-label` override
   differing from the visible text). This rule lives in the reflector, not the
   schema pruner, because it needs the AX parent's name as context; it is
   ARIA-snapshot-aligned (Playwright's snapshot also omits `InlineTextBox`).
   Added after Phase 2 live-page testing showed ~50%+ of nodes on real pages
   were such redundant text layers.

## Serialization

Primary wire format: **minified JSON with the short keys above** (no whitespace). Rationale: JSON-compact beats TOON/YAML on nested non-uniform trees; UI trees are exactly that. Keep a pretty-printer for debugging only.

Provide `serialize(tree)`, `parse(str)`, and `measureTokens(str, tokenizer)` — the last one wraps `tiktoken` (cl100k_base and o200k_base). Every PR that touches serialization must include a token regression test against the fixtures in `fixtures/pages/*.json`.

## Diff format (get_ui_diff)

```typescript
interface UIDiff {
  v: number;          // snapshot version this diff moves TO
  add?: UINode[];     // new nodes (parents referenced in ch updates)
  rm?: string[];      // removed node ids
  ch?: Array<{ id: string } & Partial<UINode>>; // changed fields only
}
```

Diffing rule: match nodes by (role, name, structural path) heuristic across snapshots; when ambiguous, prefer emitting rm+add over a wrong match. IDs are NOT guaranteed stable across snapshots — document this loudly.

## A2UI compatibility (authored subset)

Nodes with a `catalogRef` field (authored, not reflected) must export losslessly to A2UI's flat adjacency-list format: our `id`→A2UI id, `ch`→children refs, `name`→accessibility.label, role→catalog component. Keep an `toA2UI(tree)` function with round-trip tests. Reflected-only fields (bbox, src, aff) are dropped on export — that's expected and documented.

## Untrusted-content marking

The MCP server wraps every snapshot in an envelope: `{trust:"untrusted-page-content", ir: ...}`. Docs must state: agents should treat `name`/`val` strings as data. Never concatenate reflected strings into system-level instructions in any example code we publish.
