# goal-bench: can an agent do real work in Larkmoor?

Ten goals in [Larkmoor](larkmoor.ui.yaml), our sample app of an observatory that takes bookings, for
[`ui-reflect eval`](../../test/README.md#goals-for-agents). They are harder than the tasks of the
other benchmarks here: each needs several pages, a rule with a trap in it, or both visitors in turn.
Nothing is graded by a model. Results: [`goal-tests-larkmoor.md`](../report/goal-tests-larkmoor.md).

| Script | |
|---|---|
| `serve.mjs <n>` | Larkmoor `n` times, each lane with its port (8161 and up) and its database. "Today" is always 31 December 2026 |
| `reset.mjs` | puts the lane's database back to the first day |
| `verify.mjs <goal>` | compares the whole database with what it should be, worked out with the app's own rules: what was asked for is there and nothing else has changed. `--show` prints what it expects |
| `claude.mjs <model> [effort]` | the agent: headless Claude Code on this machine's login, with UI-Reflect's MCP server and no other tool |
| `solve.mjs right`, `solve.mjs wrong` | stands in for an agent, to prove the checks |

```bash
cd packages/bench/goal-bench
export LARKMOOR_DIR=<a copy of Larkmoor, after: npx vite build --outDir dist> LARKMOOR_DATA=<an empty folder>
node serve.mjs 3 &
alias eval-goals="node ../../test/dist/cli.js eval larkmoor.ui.yaml --lanes 3"
eval-goals --out /tmp/right --trials 1 --agent "right=node solve.mjs right"   # has to be 10/10
eval-goals --out /tmp/wrong --trials 3 --agent "wrong=node solve.mjs wrong"   # has to be 0/30
eval-goals --out ../.runs/goal-larkmoor --agent "sonnet-5.6=node claude.mjs claude-sonnet-5-6 medium" --agent "haiku-5.5=node claude.mjs claude-haiku-5-5 medium"
```

Run these two stand-ins again after any change to the goals. The answers in the file were found by hand and those of
`verify.mjs` by rule, so a slip in either shows.

Larkmoor's `web/src/App.tsx` needs one line for this, `useLocation();` at the start of `App`. Without it, signing in on a freshly opened page leads back to the
welcome page until it is loaded again.
