# UI-Reflect — Complete Guide

A token-optimized UI reflection layer for AI agents. UI-Reflect maps a live web
UI into a compact intermediate representation (IR) so an agent can **perceive and
drive** the screen in far fewer tokens than a screenshot, raw DOM, or even
Playwright's ARIA snapshot — while still being able to click, type, and submit.

This document covers three things: **the build** (how the project is put
together), **how it works** (the pipeline and the ideas behind it), and **how to
use it** (as an MCP server or a library).

> **Status:** the token half of the go/no-go **passes at headline scale** — the
> compact text format is 35.9% lighter at the median (mean 44.0%) than
> Playwright's real ARIA snapshot across N=18 live pages. The first
> live task-success sweep also **passes** (N=10 tasks, `minimax-m3` agent via
> Ollama cloud: 8/10 vs 8/10 success, −73.2% median perception tokens vs the
> ARIA-snapshot arm; `packages/bench/report/task-success.md`). All four packages
> are built and tested (150 tests). Small N — the headline claim needs 50+ tasks.

---

## Contents

1. [Overview](#1-overview)
2. [Architecture & the build](#2-architecture--the-build)
3. [How it works](#3-how-it-works)
   - [3.1 The pipeline](#31-the-pipeline)
   - [3.2 The compact IR](#32-the-compact-ir)
   - [3.3 Pruning — where the compression comes from](#33-pruning--where-the-compression-comes-from)
   - [3.4 Two serializations (JSON vs text)](#34-two-serializations-json-vs-text)
   - [3.5 Diffing](#35-diffing)
   - [3.6 Tokens & the benchmark](#36-tokens--the-benchmark)
   - [3.7 Security model](#37-security-model)
4. [How to use it](#4-how-to-use-it)
   - [4.1 Prerequisites & build](#41-prerequisites--build)
   - [4.2 As an MCP server](#42-as-an-mcp-server-the-main-way)
   - [4.3 The four tools](#43-the-four-tools)
   - [4.4 The perceive → act → verify loop](#44-the-perceive--act--verify-loop)
   - [4.5 Auditing a UI](#45-auditing-a-ui)
   - [4.6 As a library (programmatic)](#46-as-a-library-programmatic)
   - [4.7 Command-line tools](#47-command-line-tools)
   - [4.8 Environment variables](#48-environment-variables)
   - [4.9 Boundaries & limitations](#49-boundaries--limitations)
5. [Development](#5-development)
6. [Reference](#6-reference)

---

## 1. Overview

Every time an AI agent looks at a screen it pays a token tax:

| Representation | Cost | Problem |
|---|---|---|
| Screenshot | thousands of tokens/view | pixel parsing, no element addressing |
| Raw DOM/HTML | ~4.8× an ARIA snapshot | verbose tags, classes, styles |
| Playwright ARIA snapshot | current best-in-class | still not maximally compressed |
| **UI-Reflect compact IR** | **~36% below ARIA** (median, N=18 live pages) | the perception layer this project builds |

UI-Reflect is a **perception / reflection layer**, not an authoring format
(A2UI, AG-UI, and MCP Apps own authoring). It reads an existing UI's accessibility
tree, prunes and compresses it into a compact IR, and exposes it — plus the
ability to act on it — over the Model Context Protocol (MCP).

**The result so far:** against Playwright's *real* ARIA snapshot on N=18 live
pages, the compact text IR is a **35.9% median (44.0% mean) reduction**,
clearing the ≥30% gate — with a wide, honest spread: +94.8% (Hacker News),
+87.0% (books.toscrape), +62–72% (Wikipedia articles), but ~break-even on some
already-compact docs pages and −13.3% (worse) on playwright.dev. It has
been demonstrated end-to-end driving a real storefront: reflect a page → audit it
→ search, fill forms, and submit → confirm via diff.

---

## 2. Architecture & the build

A **pnpm workspace** (monorepo) of four TypeScript packages, strict mode, MIT
licensed. Each depends only on the ones to its left:

```
@ui-reflect/schema        →  @ui-reflect/reflect-web  →  @ui-reflect/mcp-server
   (types, serializers,        (CDP reflector,             (MCP tools + managed
    pruning, diff, tokens)       edge cases, resolution)     browser)

@ui-reflect/bench  (depends on schema + reflect-web) — the benchmark harness
```

| Package | Responsibility |
|---|---|
| [`@ui-reflect/schema`](../packages/schema) | The IR node types, role/affordance codes, the two serializers (`serialize` JSON + `serializeText`), the structural pruner, snapshot diffing, tiktoken metering, and the A2UI export. **No runtime dependencies beyond `js-tiktoken`.** |
| [`@ui-reflect/reflect-web`](../packages/reflect-web) | Turns a page's Chrome accessibility tree into the IR. A **transport-agnostic core** (`reflectAXTree`, no Node-only imports — runs in a Chrome extension too) plus a **Node entry** (`/node`) with the raw-CDP transport and live page reflection. |
| [`@ui-reflect/mcp-server`](../packages/mcp-server) | Exposes the four tools over MCP (stdio). Owns snapshot versioning, element resolution, navigation tracking, the security envelope, and a **self-launched managed browser**. |
| [`@ui-reflect/bench`](../packages/bench) | Compares token cost across three arms — our IR, the real Playwright ARIA snapshot, and the raw AXTree — and generates the report. |

### Two entry points, one core

`reflect-web` deliberately splits into a **core** with zero Node-only imports and
a **`/node`** entry that adds the browser transport. This keeps the reflection
logic portable: today it runs behind a Node CDP client; tomorrow the same core can
run inside a Chrome extension using the `debugger` permission.

### How it's built

The project was built via an orchestrated Claude Code agent team (see
[`.claude/agents/`](../.claude/agents)) following a phased plan. Every phase ended
with an independent QA review and a human/real-browser gate. That process is
documented in [`docs/development-plan.md`](development-plan.md).

---

## 3. How it works

### 3.1 The pipeline

```
CDP connect (managed or attached browser)
  → Accessibility.getFullAXTree          (the semantic tree, not pixels)
  → walk it, skipping ignored / aria-hidden nodes (but keeping stateful inputs)
  → drop layout fragments (InlineTextBox / LineBreak) and label/text echoes
  → map ARIA roles → short codes; extract name, state, affordances
  → assign depth-first ids (root = "root", else e1..eN)
  → [spatial mode only] merge DOM.getBoxModel geometry → 0–1000 bbox + off-viewport
  → prune (wrapper collapse, sibling dedup, invisible drop, clamp)
  → serialize (compact text by default)
  → { tree, id→backendDOMNodeId map for acting on elements }
```

The reflector talks **raw CDP**, never Playwright's tree processing — the project
benchmarks *against* Playwright's ARIA snapshot, so depending on it would
invalidate the comparison.

### 3.2 The compact IR

Every node has the same shape (all fields but `id`/`role` are optional and omitted
when default):

```ts
interface UINode {
  id: string;            // e.g. "e21"; never names a different element, may disappear
  role: string;          // short code (see table) or a full ARIA role
  name?: string;         // accessible name, ≤80 chars
  bbox?: [x,y,w,h];      // 0–1000 viewport ints — spatial mode only
  state?: { chk?, dis?, exp?, sel?, val? };  // only non-default state
  aff?: ("c"|"t"|"s"|"f"|"h")[];             // affordances, only when actionable
  ch?: string[];         // child ids (adjacency)
  src?: "ax"|"dom"|"vision";                 // provenance, omitted when "ax"
  off?: 1;               // off-viewport-but-actionable marker
  catalogRef?: string;   // authored subset only (A2UI export)
}
```

**Role codes** (the token savings live here):

| code | ARIA role | code | ARIA role | code | ARIA role |
|---|---|---|---|---|---|
| `btn` | button | `img` | img | `nav` | navigation |
| `lnk` | link | `txt` | StaticText | `frm` | form |
| `inp` | textbox | `hdg` | heading | `dlg` | dialog |
| `chk` | checkbox | `lst` | list | `tab` | tab |
| `rad` | radio | `itm` | listitem | `grp` | group (named) |
| `sel` | combobox/select | `tbl` | table | `doc` | root document |
| | | `row` / `cel` | row / cell | | |

Anything without a short code passes through as its full ARIA role — we never
invent roles.

**Affordances** — what an agent can do: `c` click, `t` type, `s` scroll,
`f` focus-only, `h` hover-reveals (menus). Emitted only on actionable nodes.

**State** — only non-default values: `chk` (checked / "mixed"), `dis` (disabled),
`exp` (expanded), `sel` (selected), `val` (current value, ≤40 chars).

### 3.3 Pruning — where the compression comes from

Seven omission rules turn a noisy accessibility tree into a lean IR. Rules 1–5 and
7 live in the schema pruner (`prune()`); rule 6 is reflector-side because it needs
AX parent context.

1. **Field defaults omitted** — `src:"ax"`, empty `state`, `aff` on non-actionable
   nodes, empty `ch`. No field is ever serialized at its default.
2. **Wrapper collapse** — drop `generic`/`none`, and nameless `grp`/`txt`, that
   have no name/affordance/state and ≤1 child; reparent the child. Recursive.
3. **Invisible drop** — drop zero-area nodes, *except* ones holding form state.
4. **Sibling dedup** — for a run of >10 identical siblings, keep 3 + a
   `…×N more` sentinel (full list still fetchable via `describe_element`).
5. **Truncation** — names to 80 chars, values to 40.
6. **Text-fragment / echo drop** (reflector) — drop `InlineTextBox`/`LineBreak`
   fragments and a `StaticText` leaf whose name equals its parent's (a heading and
   its own text node). ARIA snapshots do the same.
7. **Label-echo drop** (pruner) — drop a `txt` leaf whose name equals a *sibling*
   actionable control's name (`<label>Email <input></label>` → the input already
   carries "Email").

On real pages, rules 6–7 alone remove ~50% of nodes.

### 3.4 Two serializations (JSON vs text)

There are two wire formats:

- **`serialize` / `parse` (JSON)** — canonical and round-trippable. Used for
  diffing and the A2UI path.
- **`serializeText` (text)** — the **default perception wire format**. An
  indentation tree, one node per line, that is one-way (no parse). This is what
  the MCP server sends to an agent.

**Why text is the default:** the JSON format repeats `"id"/"role"/"name"/"aff"/"ch"`
+ braces on every node and *lost* to Playwright's ARIA snapshot (example.com 123
vs 53 tokens → gate FAIL). The text format removes exactly that per-node
repetition — indentation carries the hierarchy, no keys, no ids except a small
handle on actionable nodes. It is ~66% smaller than JSON on the fixtures and flips
the benchmark to a **35.9% median win** (N=18 live pages) over real ARIA.

Text grammar, one line per node:

```
INDENT ROLE ["NAME"][: value][state flags][affordances][off] [#id]
```

- **Indent** = 2 spaces per depth (hierarchy replaces `ch`).
- **value** → `: <val>` after the name, e.g. `inp "Email": ada@example.com`.
- **state flags** → `[x]` checked · `[-]` mixed · `[disabled]` · `[+]` expanded · `[selected]`.
- **affordances** → `[c]`, `[s]`, … but only those the role does *not* already
  imply (a button being clickable is left implicit, like ARIA).
- **`#id`** → an addressing handle, on **actionable nodes only** (never the root).
  The agent passes that id to `act` / `describe_element`.

Example (a real signup form):

```
doc "Create your account"
  nav "Primary"
    lnk "Home" #e3
    lnk "Docs" #e5
  main
    hdg "Create your account"
    frm
      inp "Full name" #e12
      inp "Email" #e17
      chk "I accept the terms of service" #e20
      btn "Create account" #e22
      btn #e23            ← unlabeled button (an accessibility bug, surfaced)
        img
```

### 3.5 Diffing

After an action, an agent asks for a **diff**, not a full snapshot — the flagship
multi-turn token saver. Nodes are matched **by id and nothing else**, because ids
persist: the reflector keys each one to Chrome's own node id (`StableIds`), so an
insertion leaves every other id where it was. A re-created element has a new id
and is an honest remove+add; pairing it with the old one would leave the agent
holding an id the page no longer has.

The diff is lossless: `applyDiff(prev, diff)` gives the next snapshot. A parent
whose children changed sends its new child list, except when it only lost nodes
that `rm` already names. `null` marks a cleared field. Ids are never reused
(each page numbers from 1 under its own letters: `e1`, then `f1`), and a navigation returns a `reset` diff carrying the full new snapshot.

### 3.6 Tokens & the benchmark

Token cost is the product, so everything is measured with a **real tokenizer**
(`js-tiktoken`, both `cl100k_base` and `o200k_base`) — never character counts. The
`@ui-reflect/bench` harness runs three arms on the same live page:

| Arm | Perception | Role |
|---|---|---|
| **A** | UI-Reflect IR (text) | ours |
| **B** | Playwright `page.locator("body").ariaSnapshot()` | the **real** incumbent to beat |
| **C** | raw `Accessibility.getFullAXTree` JSON | a strawman (shown only to prove the easy win) |

Live result (o200k), Arm A vs Arm B:

| Page | Ours | Real ARIA | Reduction |
|---|---:|---:|---:|
| example.com | 40 | 53 | +24.5% |
| news.ycombinator.com | 501 | 9,987 | +95.0% |
| en.wikipedia.org (article) | 13,839 | 36,497 | +62.1% |

Median **+62.1%** → the token half of the go/no-go **passes** (≥30%). Honest
caveats: N is small (needs 15–20 pages for a headline median), and the
*task-success* half — does an agent succeed as often on the compact format? —
still needs a graded run with an API budget.

### 3.7 Security model

Reflected page text is **untrusted data, never instructions** (indirect
prompt-injection defense). Concretely:

- Every tool result carrying page content is wrapped in
  `{ trust: "untrusted-page-content", … }`. Hosts must treat `name`/`val`/`ir`
  strings as data.
- Page content **never** appears in tool descriptions or error messages — those
  are trusted context.
- `act` refuses any id not present in the current snapshot — **no blind
  coordinate clicking**.

---

## 4. How to use it

### 4.1 Prerequisites & build

- **Node ≥ 20** (developed on 24), **pnpm**, and a Chromium-based browser
  (Chrome or Edge) installed.

```bash
pnpm install
pnpm build        # build all packages
pnpm test         # 147 tests
pnpm typecheck
```

### 4.2 As an MCP server (the main way)

The server **launches and manages its own headless browser** — no manual browser
step. It's already registered for this repo in [`.mcp.json`](../.mcp.json):

```json
{
  "mcpServers": {
    "ui-reflect": {
      "command": "node",
      "args": ["<repo>/packages/mcp-server/dist/cli.js"]
    }
  }
}
```

- **Claude Code** — with that `.mcp.json` present, start Claude Code in the repo
  and approve the server when prompted.
- **Claude Desktop** — add the same block to `claude_desktop_config.json`.
- **MCP Inspector** —
  `npx @modelcontextprotocol/inspector node packages/mcp-server/dist/cli.js`

Then just ask in natural language: *"Open example.com and tell me the cheapest
plan"*, *"Fill the signup form and submit it"*, *"List any buttons or inputs
missing labels."*

> The server must be (re)started to pick up a fresh `pnpm build`; MCP clients load
> servers at startup.

### 4.3 The four tools

| Tool | Input | Result |
|---|---|---|
| `get_ui_snapshot` | `{ url?, spatial? }` | `{ trust, v, fmt:"text", ir }` — the compact text tree; navigates to `url` first if given. Returns an error, and leaves the open page alone, if Chrome aborts the load (a 204 response or a download) |
| `get_ui_diff` | `{ since, spatial? }` | `{ trust, v, diff }` — only what changed since version `since`; `reset:true` + full snapshot after a navigation |
| `describe_element` | `{ id }` | `{ trust, node, children, outerHTML }` — full untruncated detail for one node (the escape hatch) |
| `act` | `{ id, action, text? }` | `{ ok:true }` — `action` ∈ `click`, `type` (with `text`), `scroll`, `submit` (focus + press Enter). On a native dropdown (`sel`), `type` the option's label or `click` the option's id |

`spatial: true` adds `bbox` geometry (for drag/coordinate tasks); the default omits
it to stay light. `get_ui_diff` re-snapshots internally, so after an action call
`get_ui_diff`, not `get_ui_snapshot`.

### 4.4 The perceive → act → verify loop

Every task is the same shape:

1. **`get_ui_snapshot`** — read the UI. Each actionable line ends with a `#id`.
2. **`act`** — click / type / scroll / submit by that id.
3. **`get_ui_diff`** — see only what changed; repeat.

Worked example (driving a search box that submits on Enter):

```
get_ui_snapshot { url: "https://shop.example" }
  → … btn "Search" #e9 …
act { id:"e9", action:"click" }                     # open the search field
get_ui_diff { since: 1 }
  → … inp "Search the archive…" #e20 …
act { id:"e20", action:"type", text:"dress" }        # fill it
act { id:"e20", action:"submit" }                    # press Enter — runs the search
get_ui_diff { since: 3 }
  → { reset:true, … }                                # navigated to results
```

### 4.5 Auditing a UI

Because the IR is built from the accessibility tree, reading a snapshot surfaces
real defects — the "check the UI" use:

- an actionable line with a `#id` but **no `"name"`** → an unlabeled button/link/input
  (screen-reader-invisible; fix with a label / `aria-label`)
- a bare `img` with no name where content is expected → missing `alt`
- an unexpected `[disabled]`, or a control that never appears → interaction bug
- everything collapsing to `txt` with no interactive nodes → not keyboard/AT accessible

Ask the agent: *"Reflect this page and list every actionable node with no
accessible name."*

### 4.6 As a library (programmatic)

For automation / CI, use the packages directly. The MCP `ReflectSession` is the
same object the server wraps:

```ts
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { ReflectSession, launchBrowser } from "@ui-reflect/mcp-server";

const browser = await launchBrowser();                 // managed headless browser
const { transport, close } = await connectCDP({ port: browser.port });
const s = new ReflectSession(transport);

const snap = await s.snapshot({ url: "https://shop.example/checkout" });
console.log(snap.ir);                                  // the text tree
const email = /inp "Email".*#(\S+)/.exec(snap.ir)![1];
await s.act(email, "type", "ada@example.com");
const submit = /btn "Continue.*#(\S+)/.exec(snap.ir)![1];
await s.act(submit, "click");
const diff = await s.diff(snap.v);                     // what changed
await close(); await browser.close();
```

Or use just the reflector core to serialize any AXTree you already have:

```ts
import { reflectAXTree } from "@ui-reflect/reflect-web";
import { serializeText, measureTokens } from "@ui-reflect/schema";

const { tree } = reflectAXTree(axTreeResult);          // + optional geometry/opts
const ir = serializeText(tree);
const tokens = measureTokens(ir, "o200k_base");
```

Key schema exports: `serialize` · `parse` · `serializeText` · `textLineIds` ·
`prune` · `computeDiff` · `applyDiff` · `measureTokens` · `tokensPerNode` ·
`toA2UI` · `toRoleCode` · `isActionable`.

### 4.7 Command-line tools

```bash
# Reflect a live page and print the IR + token counts vs the raw AXTree.
# (Needs a browser on --port, e.g. chrome --remote-debugging-port=9222)
pnpm --filter @ui-reflect/reflect-web reflect:sample https://example.com [--spatial] [--port 9222]

# Run the token comparison (ours vs REAL Playwright ARIA vs raw AXTree);
# writes packages/bench/report/token-comparison.{md,csv}
pnpm --filter @ui-reflect/bench token-table [url ...] [--port 9222]

# Run the LIVE task-success benchmark (costs real API usage; self-launches a
# browser). Writes packages/bench/report/task-success.{md,csv} + transcripts/.
OLLAMA_API_KEY=... pnpm --filter @ui-reflect/bench task-bench \
  [--model minimax-m3] [--judge gpt-oss:120b] [--arms A,B] \
  [--limit N] [--max-steps 15] [--out report]

# Same, on Claude (metered: needs a hard --budget-usd cap shared by agent + judge;
# --effort sets output_config.effort, default medium; no refusal fallback, so
# each arm runs on exactly one model).
ANTHROPIC_API_KEY=... pnpm --filter @ui-reflect/bench task-bench \
  --provider anthropic --model claude-opus-5-5 --judge claude-opus-5-5 \
  --budget-usd 60 [--effort medium] --out report/claude-opus-5-5

# Start the MCP server standalone (self-launches a browser)
pnpm --filter @ui-reflect/mcp-server start
```

### 4.8 Environment variables

Read by the MCP server / managed browser:

| Variable | Effect | Default |
|---|---|---|
| `UIR_CHROME_PORT` | Attach to an already-running browser on this port instead of launching one | *(launches its own)* |
| `UIR_CHROME_HOST` | Host for the attach case | `localhost` |
| `UIR_CHROME_BINARY` | Path to a Chrome/Edge/Chromium binary (else auto-detected) | auto-detect |
| `UIR_HEADLESS` | Set to `0`/`false` to launch a **visible** browser (watch the agent drive it) | headless |

### 4.9 Boundaries & limitations

- **It drives and inspects live UIs; it does not rewrite a site's source.** For
  your own app it's an automation + audit lens; for third-party sites it's an
  agent's eyes and hands. (The A2UI export only covers UIs you *authored*.)
- **IDs last as long as the element does.** Within a session an id never names a
  different element, but it disappears when the page re-creates the element or
  navigates; `act` then refuses it. Frameworks that rebuild a list on every
  keystroke give its items new ids each time.
- **Cross-origin iframes** need OOPIF session wiring that is not in the MVP
  (single main-frame today). **Closed shadow roots** are invisible to the AX tree.
- **Canvas / WebGL** has no semantics — emitted as an opaque `img` node with an
  `onOpaqueRegion` hook where a vision parser could plug in later (not built).
- **Virtualized lists** show only rendered rows, annotated `(virtualized, N of M)`
   — never claimed complete.
- The **task-success** result is small-N (10 tasks, one model family, a
  hand-curated Online-Mind2Web-style task set — the official set is auth-gated);
  the headline claim needs 50+ tasks. Arm A ran full-snapshot-per-step; diff
  mode would reduce it further and is unexercised in the sweep.

---

## 5. Development

```bash
pnpm build        # tsc across the workspace (run before tests from a clean tree)
pnpm test         # vitest per package
pnpm typecheck    # strict, no-emit
```

- **Adding a serialization change?** It must ship a token regression test — the
  gate baselines both JSON and text token counts and fails on >5% growth.
- **Adding a reflector edge case?** Add an AXTree fixture proving it.
- **Adding an MCP capability?** The session is testable with an injected fake
  transport — no live browser needed for unit tests (see
  `packages/mcp-server/test/fake-transport.ts`).
- **The human is the final quality gate** — every meaningful change is exercised
  on a real page or through the MCP protocol before it's considered done.

The build followed a phased plan with per-phase QA and gates; see
[`docs/development-plan.md`](development-plan.md) and the agent definitions in
[`.claude/agents/`](../.claude/agents).

---

## 6. Reference

- [`docs/schema-spec.md`](schema-spec.md) — the authoritative node schema, role
  codes, omission rules, both serializers, and the diff format.
- [`docs/web-reflector.md`](web-reflector.md) — the CDP pipeline and edge cases.
- [`docs/mcp-server.md`](mcp-server.md) — the tools, lifecycle, and security rules.
- [`docs/benchmark-harness.md`](benchmark-harness.md) — the arms, metrics, and
  go/no-go gate.
- [`docs/development-plan.md`](development-plan.md) — the phased build plan.
- Package READMEs: [schema](../packages/schema/README.md) ·
  [reflect-web](../packages/reflect-web/README.md) ·
  [mcp-server](../packages/mcp-server/README.md) · [bench](../packages/bench)

**License:** MIT.
