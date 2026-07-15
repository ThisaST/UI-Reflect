# MCP Server — @ui-reflect/mcp-server

## Tools to expose

Use `@modelcontextprotocol/sdk` (TypeScript). Three tools, stdio transport for MVP:

### get_ui_snapshot
- Input: `{ url?: string }` (navigate first if provided; otherwise current page)
- Output: `{ trust: "untrusted-page-content", v: number, ir: <compact JSON string> }`
- Return the SERIALIZED string, not a parsed object — the token savings only exist if the agent receives the minified form.

### get_ui_diff
- Input: `{ since: number }` (snapshot version)
- Output: `{ trust: "untrusted-page-content", diff: <UIDiff> }` or full snapshot if `since` is stale/unknown.
- This is the flagship multi-turn feature: after an action, agents call diff, not snapshot.

### describe_element
- Input: `{ id: string }`
- Output: full untruncated node — complete name/value text, all states, raw ARIA role, outerHTML excerpt (max 500 chars), and children expanded one level. Escape hatch for the compression's lossiness.

### act
- Input: `{ id: string, action: "click" | "type" | "scroll" | "submit", text?: string }`
- Resolves the id to a live DOM node (`DOM.resolveNode`) and drives it:
  click/scroll via `Runtime.callFunctionOn`, type via `Input.insertText`, and
  **submit** by focusing the node and dispatching a real Enter key
  (`Input.dispatchKeyEvent` keyDown+keyUp) — needed for search boxes / forms that
  submit on Enter, which a click can't trigger. Added after driving a live site
  exposed the gap.
- Refuses ids absent from the current snapshot (no blind coordinate clicking).

## Server lifecycle

- One managed Chromium instance (launch via playwright's chromium binary but talk raw CDP) per server process. `--remote-debugging-port` on an ephemeral port.
- Snapshot versions increment per `get_ui_snapshot`; keep only the last 3 in memory for diffing.
- Navigation events (frameNavigated on the main frame) invalidate diffs — next `get_ui_diff` returns full snapshot with a `reset: true` flag.

## Security requirements (non-negotiable)

1. Every tool result carrying page content includes `trust: "untrusted-page-content"` at the top level.
2. Never include page content in tool DESCRIPTIONS or error messages (descriptions are trusted context).
3. `act` refuses ids not present in the current snapshot version (no blind coordinate clicking from the agent).
4. README security section: state plainly that reflected UIs can contain injection attempts (invisible text, aria-hidden content) and that hosts should treat IR strings as data.

## End-to-end acceptance test (Phase 3 gate)

From Claude Desktop (or any MCP client): agent is asked to "find the pricing page link and tell me the cheapest plan" on a real marketing site, using ONLY get_ui_snapshot/get_ui_diff/describe_element (+act or Playwright MCP for clicks). It must succeed without ever receiving a screenshot or raw DOM. Record total tokens; keep the transcript as a fixture for the benchmark harness.
