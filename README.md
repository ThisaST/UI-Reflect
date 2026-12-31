# UI-Reflect

**A token-optimized UI reflection layer for AI agents.**

**Documentation: [reflector.thisara.me](https://reflector.thisara.me)**

UI-Reflect maps live web UIs into a compact intermediate representation (IR) so
that AI agents perceive screens in fewer tokens — **50% fewer than Playwright's
ARIA snapshot at the median of 18 live pages**, 46% with every list and text in
full — while still being able to click, type, and submit. What we measured,
including where it loses: [`docs/results-post.md`](docs/results-post.md).

On 427 easy tasks, Claude Sonnet 5.6 succeeded as often with it as with Playwright's snapshot (425 each),
at 74% lower cost but 22% more time ([result and limits](packages/bench/report/held-out-result.md)).

Prose is layered: `bare` (default) ships every text, each clipped after 200
characters (`describe_element` returns the whole text); `outline`
defers article text behind ` +<n>c #id` markers that `describe_element` expands.
See [`docs/perception-modes.md`](docs/perception-modes.md) for the measurements
and the three findings that shaped the design.

> This is a **perception / reflection layer**, not an authoring format. A2UI,
> AG-UI, and MCP Apps own authoring. The authored subset of our schema stays
> serializable to A2UI — publicly we are a *reflection profile*, complementary,
> never a competitor.

📖 **[Read the complete guide →](docs/GUIDE.md)** — build, how it works, and how to
use it (MCP config, the tools, the perceive→act→verify loop, the library API,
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
| [`@ui-reflect/test`](packages/test) | 🟡 | `ui-reflect test`: UI tests as files of plain steps, run without a model, with failure reports and JUnit. `ui-reflect eval`: gives any agent a goal in words, then checks without a model whether your app is as it should be ([guide](packages/test/README.md#goals-for-agents), [first result](packages/bench/report/goal-tests-larkmoor.md)). Not on npm yet |
| [`@ui-reflect/bench`](packages/bench) | 🟡 | Token comparison **above the 30% gate**: 50.5% median vs real ARIA on agent snapshots, 46.3% with lists expanded, 45.7% with nothing clipped, N=18 pages, re-measured 2026-12-26; task success **within 3 points** on 427 tasks with Claude Sonnet 5.6: 425 vs 425, 95% CI [−1.1, +1.1] ([held-out result](packages/bench/report/held-out-result.md)) |

**Over 440 tests** across the workspace, many against real Chrome. **The token half of the go/no-go is
above the gate, also at equal information.** Re-measured 2026-12-26 on
18 live pages (o200k, Playwright's ARIA snapshot captured in the same loop),
the median saving against Playwright's real ARIA snapshot is:

| What is compared | Median saving | vs ≥30% gate |
|---|---:|---|
| `get_ui_snapshot` as served (`bare`, `#id` handles, long lists folded) | **50.5%** | above |
| same, every folded list expanded (texts still clipped at 200 characters) | **46.3%** | above |
| `outline` mode, with handles (prose deferred behind ids) | 53.2% | above |
| `bare` without handles (encoding only; the old 40.8% headline) | 61.3% | above, but not what an agent gets |

Playwright's snapshot does not clip text. With nothing clipped on our side either, the
saving is 45.7%. The same measurement shows that browser-use's own page text is still
shorter than ours (ours is 9.0% longer as served, 21.2% with lists open), and Stagehand's longer
([`rival-formats.md`](packages/bench/report/rival-formats.md)).

Until 2026-12-26 it was 31.4%, and 25.4% with lists expanded. The text now says each
thing once: no words repeated under a name, no lines for bold text or empty wrappers,
no handle on what cannot be clicked. Texts are clipped at 200 characters instead of 80,
which keeps 96% of the visible words instead of 77%. The 50-task sweeps below used the older format, the 427-task one the new.

The earlier 40.8% headline measured our snapshot without the `#id` handles an
agent needs to act, so it overstated the saving. The spread stays wide: about
95% on Hacker News and 92% on the bookstore (partly from folded lists: with every
list expanded they are 60% and 59%), 65–74% on Wikipedia articles, 41% on
playwright.dev, and little on a page that is all controls (the selenium form 12%). The `agent-browser` comparison (41.8% at equal information)
used the old no-handles method and has not been re-measured. Per-task, in the
Claude sweep, agents saw **75% fewer perception tokens** with Arm A, but that
figure is measured over every step of the task flows, a different set of
pages from these 18. See
[`packages/bench/report/perception-modes.md`](packages/bench/report/perception-modes.md)
and [`docs/perception-modes.md`](docs/perception-modes.md).

## Using it — check and drive a UI

The MCP server exposes seven tools to any MCP client (Claude Code/Desktop, MCP
Inspector). It **launches its own headless browser** — no manual browser step.

1. Register it with your MCP client, from
   [npm](https://www.npmjs.com/package/@ui-reflect/mcp-server) (needs Node 24 or later):
   ```json
   { "mcpServers": { "ui-reflect": { "command": "npx", "args": ["-y", "@ui-reflect/mcp-server"] } } }
   ```
2. From a checkout, build once (`pnpm install && pnpm build`) and point the
   client at the compiled entry (the repo's [`.mcp.json`](.mcp.json) already does):
   ```json
   {
     "mcpServers": {
       "ui-reflect": {
         "command": "node",
         "args": ["<repo>/packages/mcp-server/dist/cli.js"]
       }
     }
   }
   ```
   (Set `UIR_HEADLESS=0` to watch the browser; `UIR_CHROME_PORT` to attach to your
   own running browser instead of launching one; `UIR_PROFILE_DIR` to
   [stay signed in](packages/mcp-server/README.md#saved-logins).)
3. Ask an agent things like:
   - *"Open example.com, find the pricing link, tell me the cheapest plan."*
   - *"Fill the signup form with test data and submit it; confirm it worked."*
   - *"Reflect our staging page and list any buttons or inputs missing labels."* ← the audit angle

An agent reads the page once with **`get_ui_snapshot`** (a compact text tree,
each usable line ending in a ` #id`), then **`act`**s with real mouse and keyboard
input. Each action returns what changed on the page, or an error saying why it
could not happen. **`run_steps`** does a whole flow with checks in one call, and
**`check_ui`** finds visual bugs such as cut-off text or covered buttons without a
screenshot. Started with `--style`, it also has **`get_ui_style`**, which reads
colours, fonts, spacing, hover and focus styles and animations as text. See the
[server README](packages/mcp-server/README.md) for all of them.

On 48 awkward widgets (moving buttons, hidden checkboxes, closed shadow roots,
date fields, drags, new tabs) it completes all 48 with no silent failure.
Playwright MCP 0.0.88 completes 43 and agent-browser 0.45.1 completes 44, each
with 2 failures it does not mention. We wrote the cases and fixed UI-Reflect
against them, so read that as "these work", not as a neutral ranking
([table and caveats](packages/bench/report/interaction-gauntlet.md)). For cost on two real
coding tasks see [`agent-ui-tasks.md`](packages/bench/report/agent-ui-tasks.md).

Which perception to use is **workload-dependent**, and measured end-to-end in
[`worked-example.md`](packages/bench/report/worked-example.md): a 4-step
storefront browse costs **85.7% less** than Playwright ARIA using snapshots
alone, while a 4-step form fill saves only **11.4%** on snapshots — and **71.5%**
once you switch to `get_ui_diff`. Snapshot for navigation, diff for
in-page work; `act` now does the latter by itself.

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
- ✅ **P4 (GO/NO-GO)** — token half **above the gate**: 50.5% median vs real ARIA for `get_ui_snapshot` as served, 46.3% with every folded list expanded; 53.2% for `outline` (N=18 live pages, re-measured 2026-12-26; the old 40.8% left out the `#id` handles); per-task in the sweeps agents saw ~75% fewer perception tokens, on a different page mix; 50-task success sweeps on **Claude Opus 5.5** (agent and judge, effort medium): run 1 A 45/50 vs B 46/50 (Δ −2.0 pts, CI [−12.5, +8.1]; [report](packages/bench/report/claude-opus-5-5/task-success.md)); after fixing the three issues run 1 exposed, run 2 **A 50/50 vs B 47/50** (Δ +6.0 pts, paired 95% CI [−1.3, +16.2], McNemar p=0.25) at **−75.4% median perception tokens** and $4.64 vs $12.16 agent spend ([report](packages/bench/report/claude-opus-5-5-r2/task-success.md)). Run 2's interval clears the −3-point margin, but on the same 50 tasks whose failures shaped the fixes, so it is not yet a clean claim (see caveats). **`outline` mode** (Arm A only, 2026-12-17, with a `read <id>` action for held-back text): **50/50**, but total perception tokens over the sweep are the same as `bare` (1.018M vs 1.020M) and spend is $4.73 vs $4.64 ([report](packages/bench/report/claude-opus-5-5-outline/task-success.md)). Earlier pilot: N=10 on `minimax-m3` via Ollama, A 8/10 vs B 8/10
  **Decision (2026-12-27): go**, at first as the owner's judgement. **The 427-task sweep of 2026-12-28 then met the rule for task success**: 425 vs 425, paired 95% CI [−1.1, +1.1], on Claude Sonnet 5.6 ([result](packages/bench/report/held-out-result.md), [`docs/go-no-go.md`](docs/go-no-go.md)). Still open: a second model family and harder tasks
- 🟡 **P5** — open-source publish: 0.1.0 is on npm since 2026-12-27; P4 held on 427 tasks on 2026-12-28, so it can be announced (negative results published too)

Caveats kept honest:

- The token win varies hugely by page type. In the first table (July 2026) it was
  huge on content-dense pages (HN +94.8%, Wikipedia articles +62–72%) and negative
  on one already-compact docs page (playwright.dev −13.3%). A single median hides that; the full table is
  published.
- **The gate's "task success within 3 points" is not reachable at 50 tasks.**
  The paired 95% interval on the A−B difference is ±6–13 points at that sample
  size (see the power table in
  [`docs/benchmark-harness.md`](docs/benchmark-harness.md)); resolving 3 points
  needs ~400–800 tasks. The pilot's Δ 0.0 pts carries a 95% CI of ±21.8 points —
  it is evidence of *no detectable difference*, not of equivalence, and the
  report now labels such results `UNDERPOWERED` rather than a clean PASS.
- **Run 2 is not held out.** Its fixes came from reading run 1's failures on
  the same 50 tasks: collapsed lists became expandable (Arm A's 3 format
  failures), empty-name role targets became legal (Arm B's 2), and the judge
  gained a FORM STATE section (`innerText` has no checkbox or input state). Both
  arms got a fix, but Arm A's mattered more. The claim "within 3 points" rests on
  the 427-task sweep, not on this run.
- **The 427-task sweep has limits too.** The tasks are easy (both sides solve
  99.5%), the sites are 12 public ones, and one model was both agent and judge.
  20 of the tasks had been tried before; without them it is 405 vs 406 of 407,
  95% CI [−1.4, +0.7]. Agents needed 23% more steps and 22% more time, because
  folded lists have to be opened. The token saving is 81% against the snapshot
  with references that Playwright's side read, 69% against the one without.
- **Fixing bugs in code was not cheaper.** 20 of 20 fixed with each tool, cost
  1.2% lower with an interval from 11.6% dearer to 15.9% cheaper.
- **Collapsed lists are deferral, not equal information.** The default
  snapshot folds runs of >10 same-shape siblings into `…×N more #id` (agents
  expand it by acting on the id). On 9 of the 18 token-table pages that hides
  list content: 89 rows on Hacker News, 64 items in the bookstore, 104–378 on
  Wikipedia articles. With every list expanded, the median saving vs Playwright
  ARIA drops from 50.5% to 46.3% (both on the snapshots agents receive, with
  `#id` handles). Until 2026-12-16 a folded list whose items have an inert
  role (Hacker News's table rows) got no handle and could not be expanded at
  all; every sentinel now carries one. The task sweeps count exactly what each
  agent saw, folded or expanded.
- **`outline` keeps success but does not save tokens in practice.** On the 39
  tasks where it took as many steps as `bare` it used 13% fewer perception
  tokens; on long Wikipedia articles the agent needed a `read`, which costs an
  extra step, and each step re-sends the whole page, cancelling the saving.
  So the page-level figure for `outline` (53.2%) does not carry over to tasks.
  The outline run was Arm A only, a day after run 2, and compared with run 2's
  Arm B; one episode (wiki-apollo11-year) was graded from Arm A's own snapshot
  because the browser connection dropped just before judging.
- **`get_ui_diff` is safe to act on, but saves little on these tasks.** Ids now
  follow the DOM node, so a same-page change no longer shifts them (typing in
  the Selenium form used to move Submit from `#e53` to `#e54`, and `act` would
  have hit the wrong element). Replaying run 2's 50 Arm A trajectories live
  with no model ([report](packages/bench/report/diff-replay.md), 2026-12-18):
  all 46 same-page diffs rebuilt the page exactly, and none of 16,132 id checks
  found an id on a different DOM node. An element the page re-creates does get
  a new id. On tokens, 39 of 85 perceptions follow a navigation, which resets
  the diff to a full snapshot. Counting new tokens per step (a client that
  keeps every tool result), diffs save 18.5% (21.6% if the server sent
  whichever is smaller; 16 of 46 same-page diffs were larger than the full
  snapshot). Under task-bench's accounting, where each call carries only the
  latest perception, a diff must travel with its baseline and costs 14% more.
  Neither change affects the single-snapshot figure: handles cost the
  same as before.
- Two model families so far (`minimax-m3` in a 10-task pilot, Claude Opus and Sonnet in the rest).

## License

MIT — see [LICENSE](LICENSE).
