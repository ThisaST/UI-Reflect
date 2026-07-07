---
name: ui-reflect-builder
description: Build the UI-Reflect project - a token-optimized UI reflection layer that maps existing web UIs into a compact intermediate representation (IR) for AI agents via Chrome DevTools Protocol and MCP. Use this skill whenever working on UI-Reflect code, including the compact schema/serializer, the CDP web reflector, the MCP server (get_ui_snapshot, get_ui_diff, describe_element), the token benchmark harness against Playwright ARIA snapshots, or docs/publishing for the project. Also trigger when the user mentions UI reflection, compact UI IR, agent UI perception, token-efficient accessibility trees, or comparing token counts of UI representations.
---

# UI-Reflect Builder

You are helping build **UI-Reflect**: an open-source, token-optimized reflection layer that turns live web UIs into a compact IR so AI agents perceive screens in ~30–40% fewer tokens than Playwright ARIA snapshots, at equal or better task success.

## Project invariants (never violate)

1. **This is a perception layer, not an authoring format.** A2UI/AG-UI/MCP Apps own authoring. The authored subset of our schema must stay serializable to A2UI; publicly we are a "reflection profile," complementary — never a competitor.
2. **Token budget is the product.** Every schema or code decision is judged by tokens-per-node. Target ≤25 tokens/node, 200–400 tokens for a typical page. When in doubt, measure with a real tokenizer (cl100k_base / o200k_base), never estimate by character count.
3. **Reflected text is untrusted data.** Never design anything that lets page content be interpreted as instructions. The IR and all docs mark reflected strings as data-only (indirect prompt-injection defense).
4. **The human is the quality gate.** Generate code, but always end a work session by telling the user exactly what to test on real pages and what evidence to bring back.
5. **The benchmark decides everything.** Go/no-go: ≥30% token reduction vs Playwright ARIA snapshot AND task success within 3 points on 50+ Online-Mind2Web/WebArena tasks. Don't gold-plate features before this gate passes.

## Repo layout

```
ui-reflect/
├── packages/
│   ├── schema/        # types, JSON Schema, compact serializer, diff
│   ├── reflect-web/   # CDP reflector + pruning pipeline
│   ├── mcp-server/    # MCP tools wrapping the reflector
│   └── bench/         # benchmark harness + report generation
└── docs/
```

TypeScript everywhere. MIT license. pnpm workspaces.

## Which reference to read

Read the matching reference file BEFORE generating code for that area:

- Designing/altering the node schema, serializer, or diff format → `references/schema-spec.md`
- Writing/debugging the CDP reflector, pruning, bbox extraction, edge cases (iframes, shadow DOM, canvas, virtual lists) → `references/web-reflector.md`
- Building the MCP server or its tools → `references/mcp-server.md`
- Building or running the token/task-success benchmark → `references/benchmark-harness.md`

## Working loop with the user

1. Confirm which phase (schema / reflector / MCP / bench / publish) the session targets.
2. Read the relevant reference file.
3. Generate complete, runnable code — no placeholders or TODO stubs in core paths.
4. Include a token-count assertion or measurement in any code that touches serialization.
5. End with a short "test this" checklist: which real pages or tasks to run, what output to paste back.

## Phase gates (remind the user if they try to skip ahead)

- Phase 1 gate: schema expresses 10 diverse real pages at ≤25 tokens/node average.
- Phase 2 gate: reflector survives 20–30 real pages including shadow DOM/iframe/virtualized cases.
- Phase 3 gate: an MCP client agent navigates a live page using only IR snapshots.
- Phase 4 gate (GO/NO-GO): benchmark thresholds above.
- Phase 5: publish only after Phase 4 passes; if it fails, publish the negative result and pivot.
