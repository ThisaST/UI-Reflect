# Episode transcripts

Full per-episode transcripts from `task-bench`, published deliberately —
reproducibility is the credibility play, so failed episodes stay in.

Naming: `<task-id>-<arm>.json`.

**Note on the aborted 50-task sweep (2026-08-28):** that run stopped after two
tasks when the provider's free-tier session quota was exhausted. The 49 episodes
it wrote afterwards recorded no measurement at all — zero tokens, zero steps, a
`judgeRationale` of "judge error: … 429 … session usage limit" — so they are not
published here. They were provider-outage artifacts, not results, and keeping
them would have padded the directory with identical empty failures.

The harness now fails fast on a quota 429 rather than recording such episodes
(see `OllamaModel`, and `task-bench`'s `--offset` resume path), and
`task-report` refuses to build a report from quota-tainted transcripts.

The 10-task pilot's transcripts are under `../pilot/transcripts/`.
