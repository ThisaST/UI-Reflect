---
description: Stay signed in, attach to your own browser, and handle downloads and uploads.
---

# Logins and files

## Stay signed in

The browser starts signed out every time. To keep a login, sign in once by hand in a visible browser,
so that no agent handles the password:

```bash
UIR_PROFILE_DIR=~/.ui-reflect/work npx -y @ui-reflect/mcp-server login https://app.example.com
```

Then give the server the same folder:

```bash
claude mcp add ui-reflect -e UIR_PROFILE_DIR=$HOME/.ui-reflect/work -- npx -y @ui-reflect/mcp-server
```

::: warning
An agent can do whatever the saved account can do, and a page it reads may try to talk it into
something. Use a test account, or one with few rights, and one folder per project.
:::

- The folder holds live logins, some of them not encrypted. Only you can read it. Do not share it or
  back it up. Delete it to sign out everywhere.
- Cookies that a site means to end with the browser are kept for 30 days after the last use.
- One server at a time can use a folder. A second one starts signed out and says so. Close your MCP
  client before you run `login`.
- Some sites, Google among them, may refuse to sign in here.

## Use a running browser

Start Chrome with a debugging port and a profile folder of its own:

```bash
google-chrome --remote-debugging-port=9222 --user-data-dir=/tmp/agent-chrome
```

Then set `UIR_CHROME_PORT=9222`. The server reads the tab in front, opens addresses in a tab of its
own, and never closes a tab you had. This cannot be combined with `UIR_PROFILE_DIR`.

## Downloads

A file the page downloads is saved, and `events` says where:

```
downloaded 1.2 kB to /tmp/uir-downloads-…/report.csv
```

That folder is removed when the server stops. Set `UIR_DOWNLOAD_DIR` to keep the files. The limit is
500 MB a file. With a browser that was already running, files go where that browser puts them.

## Uploads

`act` with `action: "upload"` takes file paths, from the working directory only. Set
`UIR_UPLOAD_DIR` to use another folder. Hidden files such as `.env`, whole folders and links that lead
out of the folder are always refused.
