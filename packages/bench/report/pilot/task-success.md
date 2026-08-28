# Task-success benchmark (Phase 4b)

- date: 2026-07-19
- agent model: `minimax-m3` · judge model: `gpt-oss:120b`
- max steps/task: 10
- provider: Ollama cloud (subscription billing — USD column is 0; token counts are the cost signal)
- tasks: hand-curated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation
- Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here
- Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B

## Arm summary

| Arm | Success (95% Wilson) | Median perception tok/task | Median total input tok/task | Median output tok/task | Median steps | USD |
|---|---|---:|---:|---:|---:|---:|
| A — UI-Reflect IR (ours) | 1/2 (50%, 95% CI 9%–91%) | 4092 | 7765 | 5186 | 6 | 0.00 |
| B — Playwright ARIA snapshot (incumbent) | 1/2 (50%, 95% CI 9%–91%) | 10529 | 11437 | 581 | 2 | 0.00 |

## Gate (A vs B)

**PASS** — token: 61.1% median perception-token reduction vs B (gate ≥30%) → PASS; success: A 50% vs B 50% (Δ 0.0 pts, gate ≥ -3 pts) → PASS

> N is small; the Wilson intervals above are the honest uncertainty. Per docs/benchmark-harness.md the headline claim needs 50+ tasks.

## Per-task results

| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |
|---|---|---|---:|---:|---:|---:|---:|---|
| example-more-info | A | ❌ | 10 | 6896 | 6227 | 9733 | 111s | The action log never records clicking a 'More information...' link, and no final answer naming iana.org is given, so the rubric requirements are not met. |
| example-more-info | B | ❌ | 2 | 1017 | 963 | 815 | 16s | The action log records clicking a 'Learn more' link, not the required 'More information' link, so the rubric condition is not satisfied despite the final answer naming iana.org. |
| hn-newest-story | A | ✅ | 2 | 1288 | 1118 | 638 | 15s | The agent clicked the 'new' link (e11) and the final page shows the top story titled "DynamoDB Deep Dive", matching the reported title. |
| hn-newest-story | B | ✅ | 2 | 20040 | 853 | 346 | 14s | The final page shows the topmost story as "Qwen 3.8 Max Preview (qwencloud.com)" and the agent reported that exact title, confirming it navigated to the newest submissions page and identified the top  |
