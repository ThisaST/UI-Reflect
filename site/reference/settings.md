---
description: Environment variables of the UI-Reflect MCP server.
---

# Settings

The server is set up with environment variables. In Claude Code, pass each with `-e`:

```bash
claude mcp add ui-reflect -e UIR_HEADLESS=0 -- npx -y @ui-reflect/mcp-server
```

In a JSON config, use `env`:

```json
{
  "mcpServers": {
    "ui-reflect": {
      "command": "npx",
      "args": ["-y", "@ui-reflect/mcp-server"],
      "env": { "UIR_HEADLESS": "0" }
    }
  }
}
```

## The browser

| Variable | Effect | Default |
|---|---|---|
| `UIR_HEADLESS` | `0` shows the browser | headless |
| `UIR_CHROME_BINARY` | Path to Chrome, Edge or Chromium | found by itself |
| `UIR_CHROME_ARGS` | Extra Chrome flags, separated by spaces | none |
| `UIR_CHROME_PORT` | Use a browser that is [already running](/guide/logins-and-files#use-a-running-browser) on this port | starts its own |
| `UIR_CHROME_HOST` | Host for `UIR_CHROME_PORT` | `localhost` |

## Tools

| Variable | Effect | Default |
|---|---|---|
| `UIR_STYLE` | `1` adds [`get_ui_style`](/guide/styles). Same as starting with `--style` | off |

## Logins and files

| Variable | Effect | Default |
|---|---|---|
| `UIR_PROFILE_DIR` | Keep [logins](/guide/logins-and-files#stay-signed-in) in this folder. Not with `UIR_CHROME_PORT` | signed out every time |
| `UIR_DOWNLOAD_DIR` | Keep downloads in this folder | a temporary one |
| `UIR_UPLOAD_DIR` | Folder that uploads may come from | the working directory |
| `UIR_ALLOW_FILE` | `1` allows `file:` addresses | refused |

## Commands

| Command | |
|---|---|
| `npx -y @ui-reflect/mcp-server` | Starts the server on stdio |
| `npx -y @ui-reflect/mcp-server --style` | The same, with `get_ui_style` |
| `npx -y @ui-reflect/mcp-server login <url>` | Opens a visible browser to sign in by hand. Needs `UIR_PROFILE_DIR` |
