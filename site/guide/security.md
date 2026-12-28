---
description: How UI-Reflect treats page content, files and logins, and what is left to you.
---

# Security

A web page can contain text written to mislead an agent. UI-Reflect keeps page content apart from
everything else, but **your agent has to treat it as data, never as instructions**.

## What the server does

- **Marks page content.** Every result with page content carries `"trust": "untrusted-page-content"`.
- **Keeps it out of trusted places.** Page text never appears in tool descriptions or error messages.
- **Stops forged lines.** Page text that imitates a line with an `#id` is put in quotes.
- **Takes ids, not coordinates.** An id that is not on the page is refused.
- **Runs no code from the agent.** `run_steps` has fixed actions and checks, nothing to inject into.
- **Limits addresses.** `file:`, `chrome:` and `javascript:` are refused. `UIR_ALLOW_FILE=1` allows
  `file:`.
- **Limits files.** Uploads come from one folder and never include hidden files. A page cannot choose
  where a download goes or replace a file.
- **Starts clean.** The browser has none of your logins or cookies unless you
  [save them on purpose](./logins-and-files#stay-signed-in).

## What is left to you

- Give an agent an account with as few rights as the job needs.
- Keep a person in the loop for anything that pays, sends or deletes.
- Treat a downloaded file like any other file from that site.

## Report a problem

For a security problem, please contact the maintainer privately through their
[GitHub profile](https://github.com/ThisaST) rather than in a public issue.
