---
description: Add UI-Reflect to Claude Code, Claude Desktop, Cursor or VS Code and try it on a demo page.
---

# Getting started

You need **Node 24 or later** and **Chrome, Edge or Chromium**. The server starts its own headless
browser, so there is nothing else to run.

## Add it to your client

::: code-group

```bash [Claude Code]
claude mcp add ui-reflect -- npx -y @ui-reflect/mcp-server
```

```json [Claude Desktop]
// claude_desktop_config.json
{
  "mcpServers": {
    "ui-reflect": {
      "command": "npx",
      "args": ["-y", "@ui-reflect/mcp-server"]
    }
  }
}
```

```json [Cursor]
// .cursor/mcp.json
{
  "mcpServers": {
    "ui-reflect": {
      "command": "npx",
      "args": ["-y", "@ui-reflect/mcp-server"]
    }
  }
}
```

```json [VS Code]
// .vscode/mcp.json
{
  "servers": {
    "ui-reflect": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@ui-reflect/mcp-server"]
    }
  }
}
```

:::

Any other MCP client that can start a local (stdio) server works too. Restart the client, or start
a new session, so that it loads the server.

## Try it

This site has a small form to practise on. Ask your agent:

```text
Open https://reflector.thisara.me/demo.html, invite ada@example.com as an Admin, and check that
the invite was sent.
```

It should end with "1 invite sent." Nothing is really sent.

Then the same with your own app:

```text
Open http://localhost:3000, fill in the signup form with test data, submit it, and tell me what
happened.
```

```text
Check the pricing page at 375, 768 and 1280 pixels wide and fix the layout bugs you find.
```

## Watch it work

Set `UIR_HEADLESS=0` to see the browser while the agent uses it:

```bash
claude mcp add ui-reflect -e UIR_HEADLESS=0 -- npx -y @ui-reflect/mcp-server
```

All settings are in the [settings reference](/reference/settings).

## If it does not start

| What you see | What to do |
|---|---|
| The server fails at once | Check `node --version`: it must be 24 or later |
| No browser is found | Set `UIR_CHROME_BINARY` to the path of Chrome, Edge or Chromium |
| Chrome stops at once in a container | As root, Chrome needs `UIR_CHROME_ARGS=--no-sandbox` |
| `file:` pages are refused | Set `UIR_ALLOW_FILE=1` |

Still stuck? [Open an issue](https://github.com/ThisaST/UI-Reflect/issues).

::: info Early release
UI-Reflect is still before 1.0, so details may change. It is tested on macOS and Linux; nobody has tried it on Windows yet.
:::
