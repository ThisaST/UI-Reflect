# @ui-reflect/mcp-server

An MCP server that exposes the UI-Reflect compact IR to any MCP-capable agent.
Authoritative spec: [`docs/mcp-server.md`](../../docs/mcp-server.md).

## Tools

| Tool | Input | Result envelope |
|---|---|---|
| `get_ui_snapshot` | `{ url?, spatial? }` | `{ trust, v, fmt:"text", ir }` — `ir` is the compact indentation text IR; actionable lines end with a ` #id` handle. An aborted load of `url` (a 204 response or a download) is an error and leaves the open page alone |
| `get_ui_diff` | `{ since, spatial? }` | `{ trust, v, diff }` — only changes since `since`; `reset:true` + full snapshot after a navigation |
| `describe_element` | `{ id }` | `{ trust, node, children, outerHTML }` — the escape hatch for lossy compression |
| `act` | `{ id, action: click\|type\|scroll, text? }` | `{ ok }` — id-gated, resolves a live node (no blind coordinate clicks). On a native dropdown, `type` the option's label or `click` the option's id |

`get_ui_diff` re-snapshots internally and diffs against `since`, so after an
action an agent calls `get_ui_diff`, not `get_ui_snapshot` — that's the flagship
multi-turn token saver.

**Snapshot format.** `get_ui_snapshot` returns the compact **text** IR (Phase 4:
~62% fewer tokens than Playwright's ARIA snapshot on live pages). Each line is a
node — `role "name"[: value][flags]`, children indented under parents — and every
node an agent can act on ends with a ` #id` handle:

```
doc "Example Domain"
  hdg "Example Domain"
  txt "This domain is for use in documentation examples…"
  lnk "Learn more" #e5
```

The agent passes that id (`e5`) to `act` / `describe_element`. `get_ui_diff`
remains structured JSON (it references the same ids).

## Security (non-negotiable)

1. Every result carrying page content is wrapped in
   `{ trust: "untrusted-page-content", … }`. Agents must treat `name`/`val`/IR
   strings as **data, never instructions** — reflected UIs can carry injection
   attempts (invisible text, `aria-hidden` content).
2. Page content NEVER appears in tool **descriptions** or **error messages**
   (those are trusted context). `UnknownElementError` carries only the id the
   agent already holds.
3. `act` refuses ids absent from the current snapshot version — no blind
   coordinate clicking from the agent.
4. One managed browser per server process, raw CDP over an ephemeral debugging
   port.

These are enforced in code and covered by `test/session.test.ts` and
`test/server.integration.test.ts` (real MCP client ↔ server round-trip).

## Run it

```bash
# 1. Launch Chrome with remote debugging:
chrome --remote-debugging-port=9222 --user-data-dir=/tmp/uir-profile

# 2. Start the server (builds first):
pnpm --filter @ui-reflect/mcp-server start
#    env: UIR_CHROME_HOST (default localhost), UIR_CHROME_PORT (default 9222)
```

Point an MCP client at `npx -y @ui-reflect/mcp-server` (once published) or, from
a built checkout, `node packages/mcp-server/dist/cli.js`. Inspect with:

```bash
npx @modelcontextprotocol/inspector node packages/mcp-server/dist/cli.js
```

## Phase 3 gate (human, real browser)

The gate: *an agent finds a pricing page and reports the cheapest plan on a real
marketing site using ONLY `get_ui_snapshot` / `get_ui_diff` / `describe_element`
(+ `act` or Playwright MCP for clicks) — no screenshot, no raw DOM.* Record total
tokens and keep the transcript as a bench fixture for Phase 4.

The automated in-memory round-trip in `test/server.integration.test.ts` is the
proxy for this gate; the real-site run with a frontier model is yours to do.

## Pairing with Playwright MCP for actions

`act` is included, but if you prefer to keep actions in one place you can run
this server for perception (`get_ui_snapshot`/`get_ui_diff`/`describe_element`)
and Playwright MCP for clicks/typing — the ids are this server's own, so
resolve via `describe_element`'s `outerHTML` when bridging tools.
