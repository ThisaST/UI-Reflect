# UI-Reflect: AI-Agent Development Plan

**Project:** A token-optimized UI reflection layer for AI agents
**Goal:** Cut the tokens agents burn perceiving UIs by 30–40%+ vs Playwright ARIA snapshots, at equal or better task success
**Model:** Solo developer + AI agents (Claude) co-authoring the code
**Timeline:** ~6–8 weeks part-time to a benchmarked, open-sourced MVP

---

## 1. The Thesis

Every time an AI agent looks at a screen it pays a token tax:

| Representation | Approx. cost | Problem |
|---|---|---|
| Screenshot | Thousands of tokens per view | Pixel parsing is wasteful; no element addressing |
| Raw DOM/HTML | ~4.8× heavier than an ARIA snapshot | Verbose tags, classes, styles |
| Playwright ARIA snapshot (YAML) | Current best-in-class (~4× lighter than raw HTML flows) | Still not maximally compressed |
| **UI-Reflect compact IR (this project)** | Target: 30–40% below ARIA snapshot | Must prove equal task success |

Evidence the headroom exists: UIFormer (arXiv 2512.13438) achieved **48.7–55.8% UI-representation token reduction** while maintaining or improving agent performance. Playwright's own numbers show ~4× savings from snapshot-on-disk vs streaming everything through context.

**Positioning:** This is NOT another authoring format (A2UI, AG-UI, and MCP Apps own that space). This is the **perception/reflection layer** — mapping existing UIs into a minimal IR — which no shipping standard covers. The authored subset stays A2UI-compatible so the write side is free.

**The bet:** tokens saved × cost-per-token × number of agents = real value. If the benchmark doesn't show ≥30% savings vs Playwright's ARIA snapshot at equal task success, stop or pivot early.

---

## 2. What Gets Built

### 2.1 Compact schema (`@ui-reflect/schema`)
One node type serves reflected and authored UIs:

```
Node {
  id: string            // e.g. "e21"; persists while the element does
  role: string          // ARIA-aligned role (btn, txt, inp, lnk, img, ...)
  name?: string         // accessible name / label
  bbox?: [x,y,w,h]      // integers, 0–1000 normalized viewport coords
  state?: {}            // only non-default: chk, dis, exp, sel, val
  aff?: string[]        // affordances: c=click, t=type, s=scroll
  ch?: string[]         // child ids (adjacency list)
  src: string           // "ax" | "dom" | "vision"
}
```

Budget: **15–25 tokens per node**, 200–400 tokens for a typical page tree.
All reflected text is tagged untrusted data, never instructions (prompt-injection defense).

### 2.2 Web reflector (`@ui-reflect/reflect-web`)
- Chrome DevTools Protocol: `Accessibility.enable()` + `Accessibility.getFullAXTree`
- Merge with `DOM.getBoxModel` / layout metrics for bounding boxes
- Normalize coordinates to 0–1000 integers
- Prune: drop generic/empty containers, collapse single-child wrappers, omit default states
- Edge-case handling: iframes, shadow DOM, virtualized lists; vision fallback hook for canvas
- ~500–800 lines of TypeScript

### 2.3 MCP server (`@ui-reflect/mcp-server`)
Tools exposed to any MCP-capable agent:
- `get_ui_snapshot` → full compact IR of the current page
- `get_ui_diff` → only changed nodes since last snapshot (biggest multi-turn saver)
- `describe_element(id)` → expanded detail for one node

### 2.4 Benchmark harness (`@ui-reflect/bench`)
- 50–100 tasks from Online-Mind2Web / WebArena subsets
- Arms: (a) UI-Reflect IR, (b) Playwright ARIA snapshot, (c) raw AXTree
- Metrics: tokens-per-task, task success rate, latency
- Output: reproducible report table

---

## 3. Phased Plan — Developing via AI Agents

Each phase runs the same loop:
1. You describe the step to Claude (using the project skill files)
2. Claude generates working code
3. You test on real pages / real tasks — **you are the quality gate**
4. Claude iterates on failures
5. Commit, next step

### Phase 1 — Scaffold & schema (Week 1–2) [AI-authored]
- Claude generates TypeScript types, JSON Schema, compact serializer, example payloads
- You validate token counts on 10 hand-picked real pages (news site, SaaS dashboard, e-commerce, form-heavy app, SPA)
- **Gate:** schema expresses all 10 pages; average node cost ≤25 tokens

### Phase 2 — Reflector (Week 3–4) [AI-authored, human-tested]
- Claude writes the CDP reflector + pruning pipeline
- You test against the same 10 pages plus adversarial ones (shadow DOM, iframes, virtual lists)
- Claude debugs edge cases from your reports
- **Gate:** reflector runs on 20–30 real pages without crashes; elements an agent needs are present

### Phase 3 — MCP server (Week 4–5) [AI-authored]
- Claude scaffolds the MCP server, wires the reflector, implements diffing
- Test from Claude Desktop / any MCP client end-to-end
- **Gate:** agent can navigate a live page using only IR snapshots

### Phase 4 — Benchmark (Week 5–6) [AI-authored harness, human-run]
- Claude writes the harness; you run 50–100 tasks with a cheap model for volume + one frontier-model headline run
- Budget: $300–1,500 in API costs depending on sweep size
- **Go/no-go gate:** ≥30% token reduction vs Playwright ARIA snapshot AND task success within 3 points (or better)

### Phase 5 — Open-source & publish (Week 7–8) [AI-authored docs]
- Claude writes README, docs site, npm CI/CD, announcement post
- Repo structure: `schema/`, `reflect-web/`, `mcp-server/`, `bench/`, `docs/`
- License: MIT or Apache-2.0
- Publish results: blog post + HN + MCP community Discord + agent-framework Discords
- Integration targets in order: **browser-use** (largest community, CDP-native), **Stagehand** (TS, a11y-tree based), then an A2UI export path
- Position publicly as a "reflection profile" complementary to A2UI/WebMCP — never a competitor

---

## 4. Division of Labor

| Claude (AI agent) | You (human) |
|---|---|
| Types, schemas, serializers | Schema design judgment |
| CDP plumbing, boilerplate | Testing on real pages |
| MCP server scaffolding | Edge-case triage |
| Benchmark scripts, report generation | Running benchmarks, spot-checking numbers |
| Docs, README, CI/CD, announcement copy | Final review, community engagement |

Rule: never ship Claude's code untested. Test the reflector on 10 real pages minimum before each phase gate.

---

## 5. Risks & Honest Limits

- **Playwright is the incumbent to beat**, not raw AXTree. Beating raw DOM is trivial; beating ARIA-snapshot YAML is the real test.
- **Stable IDs across renders are unsolved in general** — ids follow the DOM node, so they survive insertions and edits but not a framework re-creating the element; don't over-promise.
- **WebMCP / OS-level agent perception** could erode the niche in 18–24 months. Durable value is the long tail: legacy apps, canvas UIs, sites that never adopt WebMCP.
- **Round-trip (read→modify→re-render)** only works for UIs in your own catalog. Arbitrary reflected apps are lossy. Defer.
- **Native platforms (Windows/macOS/Android/Linux)** are each a separate painful integration. Defer all of them.
- **Prompt injection:** reflected page text is untrusted. The IR marks it as data; document this as a first-class property.

---

## 6. Success Criteria

MVP is a success if, published and reproducible:
1. ≥30% token reduction vs Playwright ARIA snapshot on 50+ real tasks
2. Task success within 3 points of (or better than) the ARIA-snapshot arm
3. One agent framework (browser-use or Stagehand) accepts the MCP server as an optional perception backend, or ≥500 GitHub stars / meaningful community pull

If gate 1 or 2 fails: publish the negative result anyway (still useful), then either contribute the learnings to Playwright upstream or pivot to the diff/incremental-update angle alone.
