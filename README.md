# UI-Reflect

**A token-optimized UI reflection layer for AI agents.**

UI-Reflect maps live web UIs into a compact intermediate representation (IR) so
that AI agents perceive screens in **~30–40% fewer tokens than Playwright ARIA
snapshots**, at equal or better task success.

> This is a **perception / reflection layer**, not an authoring format. A2UI,
> AG-UI, and MCP Apps own authoring. The authored subset of our schema stays
> serializable to A2UI — publicly we are a *reflection profile*, complementary,
> never a competitor.

## Why

Every time an agent looks at a screen it pays a token tax. Screenshots cost
thousands of tokens per view; raw DOM is ~4.8× heavier than an ARIA snapshot;
Playwright's ARIA snapshot is the current best-in-class but still not maximally
compressed. UI-Reflect targets **≤25 tokens/node** and 200–400 tokens for a
typical page tree.

The bet: `tokens saved × cost-per-token × number of agents = real value`. If the
benchmark doesn't show ≥30% savings vs Playwright's ARIA snapshot at equal task
success, we publish the negative result and pivot.

## Packages

| Package | Status | Purpose |
|---|---|---|
| [`@ui-reflect/schema`](packages/schema) | ✅ Phase 1 | Node types, compact serializer, diff format, token accounting, A2UI export |
| [`@ui-reflect/reflect-web`](packages/reflect-web) | 🟡 Phase 2 | CDP reflector + pruning pipeline (core done; live-page validation pending) |
| [`@ui-reflect/mcp-server`](packages/mcp-server) | 🟡 Phase 3 | MCP tools wrapping the reflector (built + protocol-tested; live acceptance run pending) |
| [`@ui-reflect/bench`](packages/bench) | ⚪ Phase 4 | Benchmark harness + go/no-go report |

## Security & prompt injection

Reflected page text is **untrusted data, never instructions**. The MCP server
wraps every snapshot in an envelope: `{ trust: "untrusted-page-content", ir: … }`.
Hosts must treat reflected `name`/`val` strings as data — reflected UIs can carry
injection attempts (invisible text, `aria-hidden` content). See
[`docs/schema-spec.md`](docs/schema-spec.md) and
[`docs/mcp-server.md`](docs/mcp-server.md).

## Development

```bash
pnpm install
pnpm build       # build all packages
pnpm test        # run all package tests
pnpm typecheck   # strict typecheck across the workspace
```

TypeScript everywhere, strict mode, pnpm workspaces, MIT licensed.

The project is built via an orchestrated Claude Code agent team (see
[`.claude/agents/`](.claude/agents)) following the phased plan in
[`docs/development-plan.md`](docs/development-plan.md). **The human is the final
quality gate** — every phase ends with a checklist to run against real pages and
real API budgets.

## Roadmap (phase gates)

- **P1** — schema expresses 10 diverse real pages at ≤25 tokens/node average
- **P2** — reflector survives 20–30 real pages incl. shadow DOM / iframes / virtual lists
- **P3** — an MCP client agent navigates a live page using only IR snapshots
- **P4 (GO/NO-GO)** — ≥30% token reduction vs Playwright ARIA snapshot AND task success within 3 points on 50+ tasks
- **P5** — open-source publish (only after P4 passes; negative results published too)

## License

MIT — see [LICENSE](LICENSE).
