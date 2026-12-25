# Task-success benchmark (Phase 4b)

- date: 2026-12-25
- agent model: `claude-opus-5-6` · judge model: `claude-opus-5-6`
- max steps/task: 15
- provider: Anthropic Messages API (metered; effort=medium; adaptive thinking; no refusal fallback, so one model per arm). Perception tokens are the o200k-proportional share of Claude's billed input
- tasks: sweep-tasks.json, a hand-made or generated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation
- Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here
- Arm A text mode: bare (the get_ui_snapshot default)
- Arm B: Playwright `ariaSnapshot({ mode: "ai" })`, act by element reference
- Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B

## Arm summary

| Arm | Success (95% Wilson) | Median perception tok/task | Median total input tok/task | Median output tok/task | Median steps | USD |
|---|---|---:|---:|---:|---:|---:|
| A — UI-Reflect IR (ours) | 20/20 (100%, 95% CI 84%–100%) | 6558 | 9757 | 143 | 3 | 1.56 |
| B — Playwright ARIA snapshot (incumbent) | 19/20 (95%, 95% CI 76%–99%) | 29175 | 30790 | 131 | 3 | 5.46 |

Arm B read Playwright's `ariaSnapshot({ mode: "ai" })`, which gives elements a reference to act on. The same pages in its plain `ariaSnapshot()`, without references, come to **16767** tokens for the median task. The gate uses this smaller number.

## Gate (A vs B)

**PASS** — token: 60.9% median perception-token reduction vs B's pages without references (77.5% vs what B read) (gate ≥30%) → PASS; success: A 100% vs B 95% (Δ 5.0 pts, gate ≥ -3 pts) → PASS; paired 95% CI on Δ [-10.3, 23.6] pts, McNemar exact p=1.000 (n=20 pairs, 1 A-only / 0 B-only wins); allowing for 13 task families [0.0, 16.7] pts — UNDERPOWERED: the interval still admits a regression worse than the 3-point margin

### Paired analysis

Both arms run the same tasks, so success is a PAIRED comparison — only
the discordant pairs carry information about a difference.

| | B succeeded | B failed |
|---|---:|---:|
| **A succeeded** | 19 | 1 |
| **A failed** | 0 | 0 |

- difference (A − B): **5.0 pts**, 95% CI **[-10.3, 23.6]** (Newcombe paired score interval)
- McNemar exact two-sided p = **1.000** on 1 discordant pair(s)
- the tasks come from 13 families that tend to pass or fail together; an interval that allows for this is **[0.0, 16.7]** (cluster bootstrap). The wider of the two decides whether the run is underpowered

> ⚠️ **Underpowered for the 3-point claim.** The interval reaches -10.3 pts, so this run cannot rule out a regression larger than the gate's 3-point margin. At n=20 pairs the achievable half-width is ~21 pts. "Within 3 points" is a claim this sample size cannot support — the gate's success half should be read as "no evidence of a difference", not "proven equivalent".

> Judge blinding: 38/40 episodes graded from the arm-neutral page rendering. The remainder fell back to arm-specific perception (see transcripts) and carry a format confound.

## Judge check

40 episodes have a known answer. Counting only whether the final answer contains it, with no judge: A 20/20, B 20/20.

- judge passed an answer without the known text: 0
- judge failed an answer that has it (often: the page was not visited): 1 (widgets-windows-B)

## Failure taxonomy

| Arm | Failure kind | Count | Tasks |
|---|---|---:|---|
| B | answered, but wrongly — the page was seen; not a format failure | 1 | widgets-windows |

> Only `addressing` (and weakly `step-budget`) failures are evidence about the perception format. `site-error`, `wrong-answer`, and `harness-error` losses would have happened to any perception layer and should not be read as either arm's fault.


## Per-task results

| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |
|---|---|---|---:|---:|---:|---:|---:|---|
| books-page2-historical-fiction | A | ✅ | 3 | 2842 | 1825 | 142 | 9s | The final page shows the Historical Fiction category at 'Page 2 of 2' (26 results - showing 21 to 26), confirming the second page was opened. The first book listed there is 'Between Shades of Gray', w |
| books-page2-historical-fiction | B | ✅ | 3 | 30257 | 1621 | 132 | 7s | The final page shows the Historical Fiction category at 'Page 2 of 2' (26 results - showing 21 to 26), confirming the second page was opened. The first book listed there is 'Between Shades of Gray', w |
| books-price-the-regional-office-is-under-attack | A | ✅ | 5 | 7528 | 3138 | 166 | 14s | The final page is the product page for 'The Regional Office Is Under Attack!' (breadcrumb Home > Books > Fiction), and its product table shows 'Price (incl. tax) £51.36'. The agent's final answer of £ |
| books-price-the-regional-office-is-under-attack | B | ✅ | 3 | 28093 | 1608 | 133 | 7s | The final page is the product page for 'The Regional Office Is Under Attack!' (breadcrumb Home > Books > Fiction), and its Product Information table shows Price (incl. tax) £51.36. The agent's final a |
| books-stock-if-i-gave-you-god-s-phone-number-searchi | A | ✅ | 4 | 5268 | 2560 | 144 | 10s | The final page is the product page for 'If I Gave You God's Phone Number....: Searching for Spirituality in America' (breadcrumb Home > Books > Spirituality), showing 'In stock (9 available)'. The age |
| books-stock-if-i-gave-you-god-s-phone-number-searchi | B | ✅ | 3 | 23829 | 1681 | 130 | 7s | The final page is the product page for 'If I Gave You God's Phone Number....: Searching for Spirituality in America' (breadcrumb Home > Books > Spirituality), and it shows 'In stock (9 available)'. Th |
| books-stock-someone-like-you-the-harrisons-2 | A | ✅ | 4 | 4630 | 2497 | 146 | 9s | The final page is the product page for 'Someone Like You (The Harrisons #2)', with breadcrumb Home > Books > Contemporary, and it shows 'In stock (14 available)'. The agent's final answer of 14 copies |
| books-stock-someone-like-you-the-harrisons-2 | B | ✅ | 3 | 21145 | 1629 | 116 | 8s | The final page is the product page for 'Someone Like You (The Harrisons #2)' under Books > Contemporary, showing 'In stock (14 available)'. The agent's final answer of 14 copies matches the rubric, an |
| countries-capital-northern-mariana-islands | A | ✅ | 3 | 20750 | 1814 | 123 | 8s | The final answer gives "Saipan", and the final page the agent perceived lists "Northern Mariana Islands, Capital: Saipan", which directly supports it. The agent visited the page and expanded its conte |
| countries-capital-northern-mariana-islands | B | ✅ | 1 | 45551 | 462 | 55 | 4s | The final answer gives "Saipan", and the final page the agent perceived has the entry "Northern Mariana Islands / Capital: Saipan / Population: 53883", which directly supports it. The page perception  |
| countries-population-nicaragua | A | ✅ | 3 | 20747 | 1802 | 137 | 13s | The final answer gives Nicaragua's population as 5995928, and the final page perception shows the entry 'Nicaragua, Capital: Managua, Population: 5995928', which matches the rubric. The agent expanded |
| countries-population-nicaragua | B | ✅ | 1 | 45549 | 459 | 30 | 4s | The final answer gives Nicaragua's population as 5995928, and the final page perception shows the entry 'Nicaragua, Capital: Managua, Population: 5995928', which matches the rubric and confirms the ag |
| countries-population-tajikistan | A | ✅ | 3 | 20742 | 1807 | 135 | 10s | The final answer gives 7,487,489, and the final page the agent perceived lists "Tajikistan, Capital: Dushanbe, Population: 7487489", which matches the rubric value. The log shows the agent expanded th |
| countries-population-tajikistan | B | ✅ | 1 | 45546 | 462 | 63 | 5s | The final answer gives 7487489, and the final page perceived by the agent lists 'Tajikistan, Capital: Dushanbe, Population: 7487489', which matches the rubric value and shows the answer is supported b |
| hockey-search-washington-capitals-2001 | A | ✅ | 5 | 5588 | 3260 | 158 | 18s | The final answer gives 36 wins, matching the rubric. The log shows the agent typed 'Washington Capitals' into the search and submitted it, and the final page shows the filtered results with the row 'W |
| hockey-search-washington-capitals-2001 | B | ✅ | 3 | 19596 | 1500 | 112 | 8s | The agent typed "Washington Capitals" into the search box and submitted it, and the final page shows the filtered 21-item results. The 2001 row lists 36 wins, matching the final answer of 36 games. |
| quotes-place-george-carlin | A | ✅ | 2 | 1615 | 1229 | 93 | 7s | The final page perception shows George Carlin's about page, reached by the step 1 click, with "Born: May 12, 1937 in New York, New York, The United States". The final answer gives "New York, New York, |
| quotes-place-george-carlin | B | ✅ | 2 | 4606 | 1054 | 74 | 5s | The final page perception shows George Carlin's about page ("Born: May 12, 1937 in New York, New York, The United States"), reached after the agent's successful click in step 1. The final answer gives |
| quotes-tag-good | A | ✅ | 2 | 1660 | 1202 | 128 | 8s | The final page shows "Viewing tag: good", confirming the agent opened the tag page after clicking f73. The first quote listed there is "There is nothing to writing..." by Ernest Hemingway, which match |
| quotes-tag-good | B | ✅ | 2 | 4535 | 1023 | 128 | 5s | The final page shows "Viewing tag: good" after the agent's successful click, confirming the tag page was opened. The first quote listed there is by Ernest Hemingway, matching the agent's final answer  |
| quotes-tag-reading | A | ✅ | 2 | 2353 | 1165 | 95 | 5s | The final page shows 'Viewing tag: reading', confirming the tag page was opened after the click in step 1. The first quote listed there is by Dr. Seuss, which matches the agent's final answer. |
| quotes-tag-reading | B | ✅ | 2 | 6313 | 1016 | 103 | 5s | The final page shows 'Viewing tag: reading', confirming the tag page was opened after the click in step 1. The first quote listed there is attributed to Dr. Seuss, which matches the agent's final answ |
| shop-price-laptops-inspiron-15 | A | ✅ | 4 | 20165 | 2456 | 312 | 13s | The final page perception shows the 'Computers / Laptops' page (117 items) was opened, and it lists 'Inspiron 15' (Moon Silver, 15.6", Core i7-4510U, 8GB, 1TB) at $745.99. The agent's final answer giv |
| shop-price-laptops-inspiron-15 | B | ✅ | 3 | 47996 | 1557 | 188 | 8s | The final page is the 'Computers / Laptops' listing (117 items), reached after two successful clicks, so the Laptops page was opened. It lists 'Inspiron 15' (Moon Silver, 15.6", Core i7-4510U, 8GB, 1T |
| shop-price-laptops-pavilion | A | ✅ | 4 | 20167 | 2446 | 206 | 14s | The final page perception shows the 'Computers / Laptops' page (117 items) was opened, and it lists 'Pavilion' at $609.99 (15.6", Core i5-4200U, 6GB, 750GB, Windows 8.1). The agent's final answer of $ |
| shop-price-laptops-pavilion | B | ✅ | 3 | 47999 | 1548 | 160 | 8s | The final page is the 'Computers / Laptops' listing (117 items), reached after two successful clicks, so the Laptops page was opened. It shows 'Pavilion' (15.6", Core i5-4200U, 6GB, 750GB, Windows 8.1 |
| shop-price-laptops-probook | A | ✅ | 4 | 20164 | 2445 | 215 | 11s | The final page perception shows the 'Computers / Laptops' page (117 items) was opened, and it lists 'ProBook' (14", Core i5 2.6GHz, 4GB, 500GB, Win7 Pro 64bit) at $739.99. The agent's final answer giv |
| shop-price-laptops-probook | B | ✅ | 3 | 48082 | 1548 | 187 | 10s | The final page is the 'Computers / Laptops' listing (117 items), reached after two successful clicks, so the Laptops page was opened. It shows 'ProBook' (14", Core i5 2.6GHz, 4GB, 500GB, Win7 Pro 64bi |
| shop-price-touch-nokia-x | A | ✅ | 3 | 4926 | 1811 | 107 | 9s | The final page perception shows the 'Phones / Touch' page was opened, listing 'Nokia X' at $109.99. The agent's final answer of $109.99 matches both the page and the rubric. |
| shop-price-touch-nokia-x | B | ✅ | 3 | 12936 | 1559 | 111 | 7s | The final page perception shows the 'Phones / Touch' page was opened, reached after two successful clicks, and it lists Nokia X at $109.99. The final answer reports $109.99, matching the rubric. |
| widgets-dynamic-remove | A | ✅ | 4 | 1310 | 2560 | 203 | 14s | The agent clicked f17, and the final page shows the button changed to "Add" with the message "It's gone!" and no checkbox listed, which only occurs after Remove is pressed. The final answer reports "I |
| widgets-dynamic-remove | B | ✅ | 3 | 1862 | 1573 | 146 | 8s | The final answer reports "It's gone!", which matches the rubric. The final page shows that message with the button now reading "Add" and no checkbox listed, which is the state that results from pressi |
| widgets-windows | A | ✅ | 1 | 124 | 604 | 80 | 7s | The final answer gives "MIDDLE", which matches the rubric. The final page perception shows the nested frames page was open, with the middle iframe (#f8, between LEFT and RIGHT) containing the text "MI |
| widgets-windows | B | ❌ | 5 | 25 | 2659 | 594 | 98s | The rubric requires the final answer to give "MIDDLE", but the agent stated it could not read the middle frame's text and never reported that value. The final page snapshot is also empty, so no eviden |
| wiki-died-galileo-galilei | A | ✅ | 3 | 63301 | 1890 | 157 | 11s | The final page is the Wikipedia article 'Galileo Galilei', reached after typing the title into search and clicking a result, so the article was opened. Its infobox states 'Died 8 January 1642 (aged 77 |
| wiki-died-galileo-galilei | B | ✅ | 3 | 305097 | 1718 | 141 | 11s | The final answer gives 1642, matching the rubric. The final page perception shows the Wikipedia article 'Galileo Galilei' was opened after the agent typed the title in search and clicked a result, and |
| wiki-element-vanadium | A | ✅ | 3 | 47507 | 1845 | 140 | 10s | The agent typed 'Vanadium' into the search field and clicked through, and the final page is the Wikipedia article 'Vanadium' about the chemical element. The page states 'Atomic number (Z) 23' and 'it  |
| wiki-element-vanadium | B | ✅ | 3 | 259325 | 1682 | 134 | 10s | The log shows the agent typed 'Vanadium' into the search and clicked a result, and the final page is the Wikipedia article 'Vanadium', whose infobox lists 'Atomic number (Z) 23'. The final answer repo |
| wiki-opened-panama-canal | A | ✅ | 3 | 63735 | 1861 | 151 | 9s | The final answer gives 1914, matching the rubric. The final page perception shows the Wikipedia article 'Panama Canal' was open after the agent typed the query and clicked, and its infobox states 'Ope |
| wiki-opened-panama-canal | B | ✅ | 3 | 323141 | 1686 | 163 | 11s | The final page perception shows the Wikipedia article 'Panama Canal' open after the agent typed the query and clicked a result, with the infobox stating 'Opened in 1914'. The agent's final answer give |
