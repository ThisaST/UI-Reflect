# Task-success benchmark (Phase 4b)

- date: 2026-07-19
- agent model: `minimax-m3` · judge model: `gpt-oss:120b`
- max steps/task: 15
- provider: Ollama cloud (subscription billing — USD column is 0; token counts are the cost signal)
- tasks: hand-curated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation
- Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here
- Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B

## Arm summary

| Arm | Success (95% Wilson) | Median perception tok/task | Median total input tok/task | Median output tok/task | Median steps | USD |
|---|---|---:|---:|---:|---:|---:|
| A — UI-Reflect IR (ours) | 8/10 (80%, 95% CI 49%–94%) | 3765 | 5521 | 337 | 2.5 | 0.00 |
| B — Playwright ARIA snapshot (incumbent) | 8/10 (80%, 95% CI 49%–94%) | 14022 | 14925 | 310 | 2.5 | 0.00 |

## Gate (A vs B)

**PASS** — token: 73.2% median perception-token reduction vs B (gate ≥30%) → PASS; success: A 80% vs B 80% (Δ 0.0 pts, gate ≥ -3 pts) → PASS

> N is small; the Wilson intervals above are the honest uncertainty. Per docs/benchmark-harness.md the headline claim needs 50+ tasks.

## Per-task results

| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |
|---|---|---|---:|---:|---:|---:|---:|---|
| books-price-attic | A | ✅ | 1 | 736 | 578 | 131 | 9s | The final page view lists the product 'A Light in the Attic' with a price text of £51.77, and the final answer includes that price, meeting the rubric requirements. |
| books-price-attic | B | ✅ | 1 | 4657 | 484 | 90 | 5s | The final page perception includes an article for "A Light in the Attic" with paragraph £51.77, and the final answer reports the same price. |
| books-travel-count | A | ✅ | 2 | 1480 | 1167 | 149 | 9s | The agent clicked element e20 (presumably the Travel link) and the final page shows a heading "Travel" with "11 results."; the final answer given is 11, matching the rubric. |
| books-travel-count | B | ✅ | 2 | 7895 | 966 | 110 | 10s | The agent clicked the Travel link (step 1 ok) and the final page shows a heading "Travel" with a strong element containing "11" and exactly 11 listed book entries, matching the rubric; the final answe |
| example-more-info | A | ❌ | 14 | 43782 | 9110 | 32053 | 339s | The action log ends with 'done :: rfc-editor.org' and the final answer is rfc-editor.org, not iana.org, and there is no evidence that the sole outgoing link was clicked to reach an iana.org page. |
| example-more-info | B | ❌ | 3 | 1981 | 1519 | 4776 | 60s | The agent's final answer reports the domain 'example.com' instead of the required iana.org domain, violating the rubric that success requires naming iana.org. |
| hn-newest-story | A | ✅ | 2 | 1280 | 1116 | 477 | 14s | The agent clicked link e11 (the 'new' navigation link) and the final page shows the top story titled "The Mathematics of Traffic Jams", which matches the agent's reported title. |
| hn-newest-story | B | ✅ | 2 | 20148 | 841 | 522 | 16s | The final page perception lists the topmost story as "Qwen 3.8 Max Preview", which exactly matches the title reported by the agent. |
| httpbin-pizza-form | A | ❌ | 1 | 23 | 555 | 73 | 6s | The agent could not access the form due to a 503 error, and the final page perception shows only the error page without any of the required form values, so the form was not submitted. |
| httpbin-pizza-form | B | ❌ | 1 | 15 | 481 | 107 | 5s | The agent could not access the pizza order form due to a "503 Service Temporarily Unavailable" error, and no form submission or echoed values were observed. |
| internet-add-elements | A | ✅ | 3 | 285 | 1679 | 282 | 17s | The log shows two clicks on e7 (Add Element) and step 3 notes two Delete buttons; the final page perception lists two Delete buttons (e10, e11); the final answer states 2. |
| internet-add-elements | B | ✅ | 3 | 273 | 1463 | 227 | 11s | The log records two clicks on 'Add Element', the final page perception lists two 'Delete' buttons, and the final answer is 2. |
| mdn-flexbox-search | A | ✅ | 9 | 15534 | 5605 | 3907 | 67s | The final page is an MDN page titled "CSS flexible box layout - CSS \| MDN" and the agent's final answer reports the title "CSS flexible box layout", satisfying the rubric's requirement. |
| mdn-flexbox-search | B | ✅ | 5 | 32879 | 2300 | 1053 | 25s | The final page shows a heading 'Basic concepts of flexbox', confirming the MDN page title pertains to CSS flexbox, and the agent's final answer reports that exact title. |
| openlibrary-hobbit | A | ✅ | 4 | 6049 | 2345 | 199 | 21s | The final page perception shows the Open Library search results for "The Hobbit" with the first item listing author "J.R.R. Tolkien", satisfying the rubric's requirement. |
| openlibrary-hobbit | B | ✅ | 4 | 24507 | 2046 | 295 | 23s | The final page shows a search results list where the first item for "The Hobbit" includes the author link "J.R.R. Tolkien", confirming the top result's author is J.R.R. Tolkien. |
| wiki-turing-birth | A | ✅ | 4 | 45450 | 2268 | 427 | 25s | The action log shows typing 'Alan Turing' and clicking to navigate, and the final page perception contains the full Alan Turing Wikipedia article including the birth year 1912; the final answer also i |
| wiki-turing-birth | B | ✅ | 4 | 119021 | 1264 | 684 | 27s | The action log shows a search for "Alan Turing" and a click on the Alan Turing article, and the final page perception contains the article with the birth row "23 June 1912". The final answer includes  |
| wiki-www-inventor | A | ✅ | 2 | 57725 | 1192 | 392 | 22s | The final answer correctly names Tim Berners-Lee and 1989, and the action log shows a click that led to the "World Wide Web" Wikipedia page where the invention and year are displayed. |
| wiki-www-inventor | B | ✅ | 2 | 142005 | 594 | 324 | 18s | The log shows the agent clicked the "World Wide Web" link, navigating to a relevant article, and the final answer correctly names Tim Berners‑Lee and the year 1989 as required by the rubric. |
