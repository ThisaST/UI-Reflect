# @ui-reflect/schema

Documentation: [reflector.thisara.me](https://reflector.thisara.me/reference/library).

The canonical node schema, compact serializer, structural pruner, snapshot
diffing, token metering, and A2UI export for the UI-Reflect compact IR.

This package is the foundation every other package depends on. The
authoritative specification is [`docs/schema-spec.md`](../../docs/schema-spec.md).

## Install / build

```bash
pnpm --filter @ui-reflect/schema build
pnpm --filter @ui-reflect/schema test
pnpm --filter @ui-reflect/schema typecheck
```

## API

```ts
import {
  serialize, parse, prettyPrint,   // compact wire format (minified JSON)
  prune,                           // canonical structural omission rules
  computeDiff, applyDiff,          // multi-turn incremental updates
  measureTokens, tokensPerNode,    // real tokenizer (cl100k_base + o200k_base)
  toA2UI,                          // authored-subset export (perception ≠ authoring)
  toRoleCode, fromRoleCode,        // ARIA role ↔ short code
} from "@ui-reflect/schema";
```

- **`serialize(tree)`** → minified JSON array of nodes, every default-valued
  field omitted. This is the wire format; the token savings only exist here.
- **`prune(tree)`** → applies wrapper collapse, invisible-node drop (keeping
  stateful inputs), sibling dedup with a `…×N more` sentinel, and name/val
  truncation. Reused by `@ui-reflect/reflect-web` so pruning happens once.
- **`computeDiff(prev, next)` / `applyDiff(prev, diff)`** → the flagship
  multi-turn saver. Matches nodes by id, so both trees must come from captures that
  share ids (`StableIds` in `@ui-reflect/reflect-web`). Lossless: applying the
  diff gives the next tree. `null` in a `ch` entry means the field was cleared.
- **`measureTokens(str, enc)`** → wraps `js-tiktoken`; supports `cl100k_base`
  and `o200k_base`. Never estimate tokens by character count.
- **`toA2UI(tree)`** → exports only authored nodes (those with `catalogRef`)
  to A2UI's flat adjacency list. Reflected-only fields are dropped by design.

## Token budget

The Phase 1 gate is **≤25 tokens/node averaged across 10 diverse real pages**.
Current fixtures (`fixtures/pages/`) average ~22 tokens/node (o200k). The token
regression test (`test/tokens.test.ts`) fails if any fixture grows >5% versus
the committed `fixtures/token-baseline.json`. To intentionally accept growth,
delete the affected baseline entry in the same PR and explain why
(`TOKEN_BUDGET_EXCEPTION`).

## Proposed spec refinement: `bbox` is NOT in the default snapshot

While building the fixtures we measured that a 4-integer `bbox` costs ~10–13
tokens — roughly **half of a typical node**. Crucially, the incumbent we must
beat, **Playwright's ARIA snapshot, carries no coordinates at all**. Emitting a
`bbox` on every node would make UI-Reflect *heavier* than ARIA on that
dimension, undermining the ≥30% reduction goal.

**Decision (implemented here, proposed as a `docs/schema-spec.md` amendment):**

- The **default snapshot omits `bbox`.** The compression vs ARIA comes from short
  role codes, default-field omission, wrapper collapse, and sibling dedup — not
  from adding coordinates.
- `bbox` remains a first-class, fully-supported field for:
  1. an **opt-in "spatial" snapshot mode** (tasks that need geometry / drag),
  2. **canvas / opaque regions** where there is no accessible name and
     coordinates are the only way to act, and
  3. the `describe_element` escape hatch.

The schema, serializer, and pruner fully support `bbox`; the fixtures simply
represent the lean default. This keeps the token comparison against ARIA
apples-to-apples and honest. **Flagged for orchestrator / human sign-off before
amending the spec text.**

## Files

| Path | Purpose |
|---|---|
| `src/types.ts` | `UINode`, `UITree`, `UIDiff`, `UIEnvelope`, state/role/aff types |
| `src/roles.ts` | ARIA role ↔ short code, bidirectional |
| `src/serialize.ts` | compact serializer/parser + field omission |
| `src/prune.ts` | canonical structural omission rules |
| `src/diff.ts` | snapshot diffing |
| `src/tokens.ts` | tiktoken-based token metering |
| `src/a2ui.ts` | authored-subset A2UI export |
| `fixtures/pages/*.json` | five hand-authored realistic IR page trees |
| `fixtures/token-baseline.json` | committed token regression baseline |
