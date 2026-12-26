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
  id: string;              // "e1", "e21"; persists while the element does. Root is "root".
  role: Role;              // short ARIA-aligned code, see table
  name?: string;           // accessible name, trimmed, max 200 chars (truncate with …)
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
2. Drop nodes with role `generic`/`none`, or nameless `grp`/`txt`, that have no name, no affordances, no state, and exactly ≤1 child — reparent the child (wrapper collapse). Apply recursively. (Nameless `txt` = empty paragraph/inline wrappers that real pages emit, e.g. example.com.)
   A pressable `generic`/`grp`/`txt` without a name whose only child is a text takes that text as its name.
3. Drop invisible nodes (zero-area bbox or `aria-hidden`) EXCEPT when they hold form state.
4. Deduplicate repeated siblings: for lists >10 visually-identical items, emit the first 3 fully plus `{id, role:"itm", name:"…×47 more"}` sentinel. The full list stays fetchable via `describe_element`.
5. `name` truncation at 200 chars; `val` at 40. Full text via `describe_element`.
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
7. **Label-echo drop (schema pruner).** Drop a `txt` leaf whose name exactly
   equals a sibling actionable control's name — it's the control's visible label
   rendered as standalone static text (`<label>Email <input></label>` yields both
   a StaticText "Email" and a textbox named "Email"). The control already carries
   the name; ARIA snapshots fold the label into the control's accessible name
   rather than emitting it twice. Runs before wrapper collapse so the emptied
   label wrapper collapses away too. (The reflector also maps the `LabelText`
   AX role to `txt`.)

## Serialization

Two serializations exist:

**1. JSON (`serialize`/`parse`) — canonical, round-trippable.** Minified JSON with
the short keys above (no whitespace). Used for diffing, the authored/A2UI path,
and anywhere the tree must be reconstructed.

**2. Text (`serializeText`) — the compact PERCEPTION wire format (default on the
wire).** An indentation-based, ARIA-YAML-style format that is **one-way** (no
`parseText`). This is what the reflector/MCP send to an agent.

> **Why text is the default wire format (Phase 4 result).** The JSON format
> repeats `"id"/"role"/"name"/"aff"/"ch"` + braces on every node and LOST to
> Playwright's real ARIA snapshot on tokens (example.com 123 vs 53; median −3%
> across pages → gate FAIL). The text format removes exactly that per-node
> structural repetition: **median +62% reduction vs real ARIA on live pages
> (example.com +24%, HN +95%, Wikipedia +62%) → gate PASS**, and ~66% smaller
> than JSON on the fixtures. JSON stays for round-trip/diff; text is the wire.

Text format grammar (per line): `INDENT ROLE ["NAME"][: value][state flags][aff][off]`

- **Indent**: 2 spaces per tree depth (root at depth 0). Hierarchy replaces `ch`.
- **ROLE**: the short code. **NAME**: double-quoted (escape `"`), 200-char truncation.
- **value**: `: <val>` after the name (40-char truncation), e.g. `inp "Email": ada@example.com`.
- **state flags**: `[x]` checked / `[-]` mixed / `[disabled]` / `[+]` expanded / `[selected]`.
- **aff**: emitted `[<letters>]` ONLY for affordances the role does NOT imply
  (`impliedAff(role)`: btn/lnk/inp/chk/rad/sel/tab imply `c`/`f`, `inp` also `t`,
  `itm` implies `c`). Mirrors ARIA, which omits obvious affordances.
- **off-viewport**: `[off]`. **bbox**: omitted (default snapshots carry none).
- **Refs**: with `refs: true`, ` #id` at the end of a line that can be acted on.
  Without, the ref is the 0-based line index and `textLineIds(tree)` bridges it to
  the node id (`text: "full"` only, which has one line per node).

`text: "full"` (the library default) writes every node. **`text: "bare"` is what the
MCP server sends**, and says each thing once (`src/layout.ts`):

- A line without a role is page text. The texts of one sentence
  are joined (bold or code in it, or punctuation at the seam); texts that
  only stand side by side keep their own lines. Nameless inline wrappers (`strong`, `code`, `generic`, …) are not shown.
- `- ` opens a list item, whose other parts line up under the first. An item with a
  single childless element is that element's line. `itm` has a handle only with an
  explicit affordance or as a `…×N more` fold.
- A row's plain cells are one line, `row a | b`; an empty cell between two keeps its `|`.
- Contents are left out when the name has the same words and signs and nothing in them
  can be acted on or has a state. A structural name that only repeats its contents is
  left out instead. `hdg lnk "X" #id` is a heading that is one link.
- Lone punctuation between elements and empty, inert nodes are left out. `[s]` is not
  shown on `lst`, `tbl`, `region`, `main` and `tree`, where it is a guess from the role.
- Page text that reads like one of these lines, also after joining, is quoted as
  `txt "…"`, so a page cannot forge a control or a handle.

`text: "outline"` is `bare` with long text held back behind ` +<n>c #id`.

Provide `serialize(tree)`, `parse(str)`, `serializeText(tree)`, `textLineIds(tree)`,
and `measureTokens(str, tokenizer)` (wraps `tiktoken`, cl100k_base + o200k_base).
Every PR that touches serialization must include a token regression test against
the fixtures in `fixtures/pages/*.json`.

## Diff format (get_ui_diff)

```typescript
interface UIDiff {
  v: number;          // snapshot version this diff moves TO
  root?: string;      // only when the root itself was replaced
  add?: UINode[];     // new nodes (parents referenced in ch updates)
  rm?: string[];      // removed node ids; also drop them from child lists
  ch?: UINodeDelta[]; // { id, ...changed fields }; null = field cleared
}
```

Diffing rule: match **by id only**. Ids persist across snapshots of a page: the
reflector keys each to Chrome's `backendDOMNodeId` (or the AX node id for text
with no DOM node) and never reuses one: each page numbers from 1 under its own
letters (`e1`, then `f1`, …), which costs no tokens. So the same id is the same element, and an element the page re-creates is rm+add. Never
pair two different ids on resemblance: the client would keep an id that `act`
refuses. `ch` inside a `ch` entry is the parent's complete new child list, omitted
when the only change is children listed in `rm`. `applyDiff(prev, diff)` must
reproduce the next tree, in document order, after a trip through JSON.

## A2UI compatibility (authored subset)

Nodes with a `catalogRef` field (authored, not reflected) must export losslessly to A2UI's flat adjacency-list format: our `id`→A2UI id, `ch`→children refs, `name`→accessibility.label, role→catalog component. Keep an `toA2UI(tree)` function with round-trip tests. Reflected-only fields (bbox, src, aff) are dropped on export — that's expected and documented.

## Untrusted-content marking

The MCP server wraps every snapshot in an envelope: `{trust:"untrusted-page-content", ir: ...}`. Docs must state: agents should treat `name`/`val` strings as data. Never concatenate reflected strings into system-level instructions in any example code we publish.
