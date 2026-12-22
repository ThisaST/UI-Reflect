# Two coding tasks with a real agent, three browser tools

Claude Code (Sonnet 5.5) works on a small React admin app with a running dev
server and only file tools plus one browser tool. 2026-12-22, macOS. Each result
was graded in the running app by a script; every run of every tool passed.

- **Feature:** add search, a status filter, a count and an empty state to a table.
- **Bug fix:** two bugs from a support report: a button that stays greyed out, and
  the wrong person removed from a list. Reproduce, fix, confirm.

Medians:

| Task | Tool | Runs | Tokens read from the browser | Browser calls | Cost | Time |
|---|---|---:|---:|---:|---:|---:|
| Feature | UI-Reflect | 5 | **987** | 3 | **$0.060** | 26 s |
| Feature | Playwright MCP 0.0.88 | 5 | 3,969 | 9 | $0.091 | 23 s |
| Feature | agent-browser 0.45.1 | 3 | 6,200 | 7 | $0.107 | **22 s** |
| Bug fix | UI-Reflect | 5 | 872 | 3 | **$0.050** | **16 s** |
| Bug fix | Playwright MCP 0.0.88 | 5 | **679** | 3 | $0.084 | 19 s |
| Bug fix | agent-browser 0.45.1 | 3 | 6,065 | 8 | $0.125 | 28 s |

What this does and does not show:

- Few runs, one small app, one model. Large gaps mean something; a few seconds or
  a few hundred tokens do not.
- On the bug fix Playwright's agents read less than ours, because they wrote a
  script that did the whole check in one call. `run_steps` gives the same
  shortcut without running code.
- The cost gap is wider than the page text explains: Playwright's tool
  definitions take about 4,700 tokens, ours about 1,500.
- UI-Reflect's runs used commit `a3eba5d`. Fixes from a later review did not touch
  how these two tasks run, but they were not run again.
- UI-Reflect was improved between earlier runs of these same two tasks, so they
  are not held out.
