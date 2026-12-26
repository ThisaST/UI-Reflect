# Pitches to browser-use and Stagehand (drafts, nothing sent)

Checked against both repositories on 2026-12-24, measured again on 2026-12-26 with our shorter format. Read each project's current state again before sending.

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

## What we measured (2026-12-26)

The same 18 open tabs, read by all formats, no model ([every page](../../packages/bench/report/rival-formats.md)).

| | Ours as served | Ours, lists open | Ours, nothing clipped |
|---|---:|---:|---:|
| against Stagehand 4.5.0 `page.snapshot()` | 58.0% shorter | 56.4% shorter | 55.4% shorter |
| against browser-use `bu.state()` with nothing cut | 9.0% **longer** | 21.2% **longer** | 23.5% **longer** |

So:

- **Do not offer UI-Reflect to browser-use now.** Their text is shorter and keeps more. Learn from it first.
  One idea of ours may still help them, and the draft below offers only that.
- **Stagehand is the better first contact.** Start with a small thing: an entry in their benchmark.

## Before sending

1. browser-use: try the idea inside their `ax.py` and measure it. The draft has no result yet, and should not go
   out without one.
2. Stagehand: publish 0.1.0 on npm, so that they can try it in one command.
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
> I read 18 public pages with `bu.state()` from main. 12 were over the default `max`. The Hacker News front page
> is 2,235 tokens in full and 1,108 after the cut, and about half of its visible words are gone, from the middle of
> the list. Folding would say how many rows are missing and give a handle to open them. It has a cost: if the
> answer is in the folded part, the agent needs one more step.
>
> [Result of folding inside `ax.py` on the same pages: to be measured before this is sent]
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
> Why it may interest you: I read 18 live pages in the same tab with `page.snapshot()` from 4.5.0 and with mine.
> Mine takes 56% fewer tokens at the median with every list item shown, and 55% fewer when no text is clipped
> either. Mine is shorter on all 18 pages. That is page text only. I have not run tasks against
> Stagehand, so I claim nothing about success, and I would rather see it on your tasks than mine.
>
> If the idea behind it is more useful to you than the tool: most of the saving on long pages is folding
> runs of similar siblings into one line that can be opened. That might fit what #2926 is after.
>
> All numbers, the losses included: [link to the results post]

## Do not

- Say "better success", "equal success", "41% smaller" or "the shortest format": browser-use's is shorter.
- Comment on #2926 to advertise. It is someone else's work.
- Send both in the same words, or follow up more than once.
