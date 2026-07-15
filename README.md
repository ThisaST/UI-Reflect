# UI-Reflect

**A token-optimized UI reflection layer for AI agents.**

UI-Reflect maps live web UIs into a compact intermediate representation (IR) so
that AI agents perceive screens in far fewer tokens — **~62% fewer than
Playwright's real ARIA snapshot** on live pages (measured) — while still being
able to click, type, and submit.

> This is a **perception / reflection layer**, not an authoring format. A2UI,
> AG-UI, and MCP Apps own authoring. The authored subset of our schema stays
> serializable to A2UI — publicly we are a *reflection profile*, complementary,
> never a competitor.

📖 **[Read the complete guide →](docs/GUIDE.md)** — build, how it works, and how to
use it (MCP config, the four tools, the perceive→act→verify loop, the library API,
and the audit workflow).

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
| [`@ui-reflect/schema`](packages/schema) | ✅ | Node types, compact JSON + text serializers, diff, token accounting, A2UI export |
| [`@ui-reflect/reflect-web`](packages/reflect-web) | ✅ | CDP reflector + pruning pipeline; verified on live pages |
| [`@ui-reflect/mcp-server`](packages/mcp-server) | ✅ | MCP tools wrapping the reflector; self-launches a managed browser |
| [`@ui-reflect/bench`](packages/bench) | 🟡 | Token comparison **passes** (+62% median vs real ARIA); task-success sweep needs an API budget |

**145 tests** across the workspace. The **token half of the go/no-go passes**:
against Playwright's real ARIA snapshot the compact text format is ~62% lighter
(median, live pages). The task-success half still needs a graded run with an API
budget (see [`packages/bench`](packages/bench)).

## Using it — check and drive a UI

The MCP server exposes four tools to any MCP client (Claude Code/Desktop, MCP
Inspector). It **launches its own headless browser** — no manual browser step.

1. Build once: `pnpm install && pnpm build`
2. Register it (already committed here as [`.mcp.json`](.mcp.json)):
   ```json
   {
     "mcpServers": {
       "ui-reflect": {
         "command": "node",
         "args": ["--experimental-strip-types",
                  "<repo>/packages/mcp-server/bin/server.ts"]
       }
     }
   }
   ```
   (Set `UIR_HEADLESS=0` to watch the browser; `UIR_CHROME_PORT` to attach to your
   own running browser instead of launching one.)
3. Ask an agent things like:
   - *"Open example.com, find the pricing link, tell me the cheapest plan."*
   - *"Fill the signup form with test data and submit it; confirm it worked."*
   - *"Reflect our staging page and list any buttons or inputs missing labels."* ← the audit angle

Under the hood every task is a loop: **`get_ui_snapshot`** (read the UI as a
compact text tree, each actionable line ending in a ` #id`) → **`act`** (click /
type / scroll by id) → **`get_ui_diff`** (see only what changed). `describe_element`
is the escape hatch for full detail on one node.

It **inspects and drives** live UIs (and surfaces a11y/structure issues to fix in
your own code); it does not rewrite an arbitrary site's source.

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

- ✅ **P1** — schema expresses diverse pages at ≤25 tokens/node (fixtures avg ~22)
- ✅ **P2** — reflector runs on live pages (example.com, HN, Wikipedia) without crashing
- ✅ **P3** — an MCP client drives a live page using only the IR tools (snapshot → act → diff)
- 🟡 **P4 (GO/NO-GO)** — token half **PASS** (+62% median vs real ARIA); task-success half pending an API budget
- ⚪ **P5** — open-source publish (after the full P4 passes; negative results published too)

Caveat kept honest: the token result is on a small page set (N≈3); a headline
number needs 15–20 pages, and the task-success sweep is still unrun.

## License

MIT — see [LICENSE](LICENSE).
