# Pitches to browser-use and Stagehand (drafts, nothing sent)

Checked against both repositories on 2026-12-24. Read each project's current state again before sending.

## What changed since the plan

The plan hoped that one of them would take UI-Reflect as an optional way to read pages.
Both have moved:

- **browser-use 1.0** (November 2026) has a new engine. The model writes Python, and the old
  page reader and the MCP client are gone. In its "ultrafast" mode a helper, `bu.state()`, prints
  the accessibility tree with ids, cut to 3,000 characters by default: it keeps the top and the end
  and drops the middle. MCP servers can only be called from a custom action.
- **Stagehand 4** has its own tree, and an open outside pull request
  ([browserbase/stagehand#2926](https://github.com/browserbase/stagehand/pull/2926)) that
  shortens it for one integration, because the raw tree filled the context.

So "adopt our server" is a hard request. A small, useful one is better: one idea for browser-use,
one benchmark entry for Stagehand.

## Before sending

1. **Measure against their format, not Playwright's.** We have no numbers for either. Without them
   the first reply will be "compared to ours?".
2. Publish 0.1.0 on npm, so that they can try it in one command.
3. Preferably have the large sweep. Until then, say that task success is not proven.

## browser-use: a feature request

Where: a GitHub issue with their "Feature Request" form (blank issues are off), or Discord first.
A pull request needs their contributor agreement signed, which only the account owner can do. Their
rules: a regression test that fails without the change, and no edits to the system prompt in passing.

> **Title:** Feature Request: fold long lists in `bu.state()` before cutting the middle of the page
>
> **What is the problem?**
> When a page is over `max`, `bu.state()` keeps the first 80% and the last 20% of the budget and cuts
> the lines between. On a page with a long list, the list uses up the budget, and what comes after it
> (filters, pagination, a form) can be cut although it is short. The model then pays for a second look
> with `max=30000`.
>
> **Proposed solution**
> Before cutting, fold runs of siblings with the same shape: print the first few and then one line such
> as `…×89 more`, with an id the model can use to open the rest. Cut the middle only if it is still too long.
>
> I do this in UI-Reflect, an MIT-licensed page reader for agents. On the Hacker News front page it
> takes the snapshot from 4,805 to 559 tokens, and on books.toscrape.com from 3,573 to 663. I have not
> measured it inside browser-use. It has a cost: if the answer is in the folded part, the agent needs one
> more step.
>
> **Workarounds tried**
> `bu.state(max=30000)`, which brings everything back.
>
> I am willing to start a PR: folding in `browser_use/ax.py` with a test, no prompt change unless you want one.
> Would you take this, and is there an eval you would want it to pass?

To fill in on their form: the exact version tested.

## Stagehand: a message in Discord first

Where: their Discord. The contributing guide asks for that before anything larger than a small fix. CI
on outside pull requests starts only after a team member approves.

> Hi! I maintain UI-Reflect, an MIT-licensed MCP server that gives agents a short text view of a page
> with ids to act on. Your evals already compare tool surfaces, `playwright_mcp` and `chrome_devtools_mcp`
> among them. Would you take a PR that adds UI-Reflect as another one, in `packages/evals/core/tools`?
> It would touch only the evals.
>
> Why it may interest you: against Playwright's ARIA snapshot, agents read 64% fewer page tokens over 50
> live tasks (Claude Opus 5.5). Single pages save less, 31% at the median, and compact ones almost nothing.
> Success was 50/50 against 47/50, but on tasks I had already tuned on, so I do not claim it is better, and
> I would rather see it on your tasks than mine. I have not compared it with your own snapshot yet.
>
> If the idea behind it is more useful to you than the tool: most of the saving on long pages is folding
> runs of similar siblings into one line that can be opened. That might fit what #2926 is after.
>
> All numbers, the losses included: [link to the results post]

## Do not

- Say "better success", "equal success" or "41% smaller".
- Comment on #2926 to advertise. It is someone else's work.
- Send both in the same words, or follow up more than once.
