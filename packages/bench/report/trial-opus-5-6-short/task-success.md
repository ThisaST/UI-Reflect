# Task-success benchmark (Phase 4b)

- date: 2026-12-26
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
| A — UI-Reflect IR (ours) | 20/20 (100%, 95% CI 84%–100%) | 4414 | 7491 | 124 | 3 | 1.21 |
| B — Playwright ARIA snapshot (incumbent) | 19/20 (95%, 95% CI 76%–99%) | 29175 | 30790 | 128 | 3 | 5.41 |

Arm B read Playwright's `ariaSnapshot({ mode: "ai" })`, which gives elements a reference to act on. The same pages in its plain `ariaSnapshot()`, without references, come to **16767** tokens for the median task. The gate uses this smaller number.

## Gate (A vs B)

**PASS** — token: 73.7% median perception-token reduction vs B's pages without references (84.9% vs what B read) (gate ≥30%) → PASS; success: A 100% vs B 95% (Δ 5.0 pts, gate ≥ -3 pts) → PASS; paired 95% CI on Δ [-10.3, 23.6] pts, McNemar exact p=1.000 (n=20 pairs, 1 A-only / 0 B-only wins); allowing for 13 task families [0.0, 16.7] pts — UNDERPOWERED: the interval still admits a regression worse than the 3-point margin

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
| books-page2-historical-fiction | A | ✅ | 3 | 1928 | 1985 | 125 | 7s | The final page shows the Historical Fiction category at 'Page 2 of 2' (26 results - showing 21 to 26), confirming the second page was opened. The first book listed there is 'Between Shades of Gray', w |
| books-page2-historical-fiction | B | ✅ | 3 | 30257 | 1621 | 130 | 7s | The final page shows the Historical Fiction category at 'Page 2 of 2' (results 21 to 26), with 'Between Shades of Gray' listed as the first book. The agent's final answer matches this title, and both  |
| books-price-the-regional-office-is-under-attack | A | ✅ | 5 | 5170 | 3387 | 184 | 14s | The final page is the product page for 'The Regional Office Is Under Attack!' (breadcrumb Home > Books > Fiction), and its product information table shows 'Price (incl. tax) £51.36'. The agent's final |
| books-price-the-regional-office-is-under-attack | B | ✅ | 3 | 28093 | 1608 | 112 | 7s | The final page is the product page for 'The Regional Office Is Under Attack!' (breadcrumb Home > Books > Fiction), and its Product Information table shows Price (incl. tax) £51.36. The agent's final a |
| books-stock-if-i-gave-you-god-s-phone-number-searchi | A | ✅ | 4 | 3657 | 2767 | 163 | 10s | The final page is the product page for 'If I Gave You God's Phone Number....: Searching for Spirituality in America' (breadcrumb Home > Books > Spirituality), showing 'In stock (9 available)' in both  |
| books-stock-if-i-gave-you-god-s-phone-number-searchi | B | ✅ | 3 | 23829 | 1681 | 129 | 7s | The final page is the product page for 'If I Gave You God's Phone Number....: Searching for Spirituality in America' (breadcrumb Home > Books > Spirituality), reached after two successful clicks. It s |
| books-stock-someone-like-you-the-harrisons-2 | A | ✅ | 4 | 3236 | 2718 | 123 | 10s | The final page is the product page for 'Someone Like You (The Harrisons #2)' under Books > Contemporary, showing 'In stock (14 available)'. The agent's final answer of 14 copies matches the rubric, an |
| books-stock-someone-like-you-the-harrisons-2 | B | ✅ | 3 | 21145 | 1629 | 121 | 7s | The final page is the product page for 'Someone Like You (The Harrisons #2)' under the breadcrumb Home > Books > Contemporary, and it shows 'In stock (14 available)'. The agent's final answer of 14 co |
| countries-capital-northern-mariana-islands | A | ✅ | 2 | 11483 | 1301 | 95 | 7s | The final answer gives "Saipan", and the final page perceived by the agent has the entry "Northern Mariana Islands / Capital: Saipan / Population: 53883", which directly supports it. The agent was on  |
| countries-capital-northern-mariana-islands | B | ✅ | 1 | 45551 | 462 | 55 | 4s | The final answer gives "Saipan", and the final page perceived by the agent contains the entry "Northern Mariana Islands / Capital: Saipan / Population: 53883", which directly supports it. The page per |
| countries-population-nicaragua | A | ✅ | 2 | 11480 | 1294 | 107 | 10s | The final answer gives 5995928, and the final page perceived by the agent lists 'Nicaragua, Capital: Managua, Population: 5995928', which directly supports it. The agent was on the page when it report |
| countries-population-nicaragua | B | ✅ | 1 | 45549 | 459 | 60 | 4s | The final answer gives 5995928, and the final page's entry for Nicaragua reads "Capital: Managua, Population: 5995928", which matches the rubric. The page perception shows the agent had the countries  |
| countries-population-tajikistan | A | ✅ | 2 | 11476 | 1298 | 83 | 8s | The final answer gives 7487489, and the final page's Tajikistan entry reads 'Capital: Dushanbe, Population: 7487489', which matches the rubric value. The agent had this page open and expanded its cont |
| countries-population-tajikistan | B | ✅ | 1 | 45546 | 462 | 30 | 4s | The final answer gives 7487489, and the final page the agent perceived lists "Tajikistan, Capital: Dushanbe, Population: 7487489", which matches the rubric value. The page was loaded in the agent's pe |
| hockey-search-washington-capitals-2001 | A | ✅ | 4 | 3204 | 2708 | 144 | 10s | The final answer gives 36 wins, matching the rubric. The log shows the agent typed 'Washington Capitals' and submitted the search, and the final page shows the filtered results with the row 'Washingto |
| hockey-search-washington-capitals-2001 | B | ✅ | 3 | 19596 | 1500 | 130 | 8s | The agent typed "Washington Capitals" into the team search and submitted it, and the final page shows the filtered results with 21 items. The 2001 row reads 36 wins, 33 losses, 2 OT losses and 0.439 w |
| quotes-place-george-carlin | A | ✅ | 2 | 1577 | 1314 | 50 | 6s | The final page is George Carlin's about page on Quotes to Scrape, reached after the click in step 1, and it reads 'Born: May 12, 1937 in New York, New York, The United States'. The final answer gives  |
| quotes-place-george-carlin | B | ✅ | 2 | 4606 | 1054 | 76 | 6s | The final page perception shows George Carlin's about page, reached after the step 1 click, with 'Born: May 12, 1937 in New York, New York, The United States'. The final answer gives 'New York, New Yo |
| quotes-tag-good | A | ✅ | 2 | 1653 | 1294 | 99 | 8s | The final page shows "Viewing tag: good", confirming the tag page was opened after the click in step 1. The first quote listed there is by Ernest Hemingway, which matches the agent's final answer. |
| quotes-tag-good | B | ✅ | 2 | 4535 | 1023 | 134 | 6s | The final page shows "Viewing tag: good", confirming the tag page was opened after the click on e58. The first quote listed there is by Ernest Hemingway, which matches the agent's final answer and the |
| quotes-tag-reading | A | ✅ | 2 | 2273 | 1256 | 85 | 5s | The final page shows "Viewing tag: reading", confirming the tag page was opened after the click in step 1. The first quote listed there is by Dr. Seuss, which matches the agent's final answer and the  |
| quotes-tag-reading | B | ✅ | 2 | 6313 | 1016 | 119 | 6s | The final page shows "Viewing tag: reading", confirming the agent opened the tag page after its click in step 1. The first quote listed there is "by Dr. Seuss", which matches the agent's final answer  |
| shop-price-laptops-inspiron-15 | A | ✅ | 4 | 17624 | 2690 | 259 | 10s | The final page perception shows the 'Computers / Laptops' listing (117 items) was opened, and it lists 'Inspiron 15' (Moon Silver, 15.6", Core i7-4510U) at $745.99. The agent's final answer gives $745 |
| shop-price-laptops-inspiron-15 | B | ✅ | 3 | 47931 | 1556 | 243 | 8s | The final page is the 'Computers / Laptops' listing (117 items), reached after two successful clicks, which confirms the Laptops page was opened. It lists 'Inspiron 15' (Moon Silver, 15.6", Core i7-45 |
| shop-price-laptops-pavilion | A | ✅ | 4 | 17628 | 2678 | 147 | 13s | The final page is the Computers / Laptops listing (117 items), confirming the agent opened the required page. It lists 'Pavilion' (15.6", Core i5-4200U, 6GB, 750GB, Windows 8.1) at $609.99, which matc |
| shop-price-laptops-pavilion | B | ✅ | 3 | 47934 | 1547 | 162 | 8s | The final page perception shows the 'Computers / Laptops' page (117 items) was opened, and it lists 'Pavilion' (15.6", Core i5-4200U, 6GB, 750GB, Windows 8.1) at $609.99. The agent's final answer give |
| shop-price-laptops-probook | A | ✅ | 4 | 17715 | 2682 | 225 | 13s | The final page is the 'Computers / Laptops' listing (117 items), which confirms the Laptops page was opened. It shows 'ProBook' (14", Core i5 2.6GHz, 4GB, 500GB, Win7 Pro 64bit) at $739.99, matching t |
| shop-price-laptops-probook | B | ✅ | 3 | 48054 | 1548 | 138 | 8s | The final page is the 'Computers / Laptops' listing (117 items), reached after two successful clicks, so the Laptops page was opened. It lists 'ProBook' (14", Core i5 2.6GHz) at $739.99, which matches |
| shop-price-touch-nokia-x | A | ✅ | 3 | 3565 | 1987 | 72 | 9s | The final page perception shows the 'Phones / Touch' page was opened, listing 'Nokia X' at $109.99. The agent's final answer of $109.99 matches both the page and the rubric. |
| shop-price-touch-nokia-x | B | ✅ | 3 | 12806 | 1558 | 92 | 6s | The final page perception shows the 'Phones / Touch' page was opened, listing 'Nokia X' at $109.99. The agent's final answer of $109.99 matches both the page and the rubric. |
| widgets-dynamic-remove | A | ✅ | 4 | 1099 | 2765 | 181 | 13s | The final page shows the message "It's gone!" with the button now reading "Add" and no checkbox present, which confirms that Remove was pressed (step 1 click f17 -> ok) and the checkbox was removed. T |
| widgets-dynamic-remove | B | ✅ | 4 | 2510 | 2128 | 221 | 9s | The final page text shows "It's gone!" with the button now reading "Add" and no checkbox in the form state, which is consistent with the step 1 click (e15) having pressed Remove. The final answer repo |
| widgets-windows | A | ✅ | 1 | 121 | 643 | 64 | 7s | The final answer gives "MIDDLE", matching the rubric. The final page perception shows the nested frames loaded (LEFT, MIDDLE, RIGHT, BOTTOM) with the middle frame reading "MIDDLE", so the page was ope |
| widgets-windows | B | ❌ | 4 | 20 | 2098 | 493 | 77s | The final answer never gives "MIDDLE"; the agent explicitly states it could not read the middle frame's text and that the goal is not complete. The final page snapshot is empty, so there is no evidenc |
| wiki-died-galileo-galilei | A | ✅ | 3 | 49342 | 1952 | 126 | 10s | The final answer gives 1642, matching the rubric. The final page perception shows the Wikipedia article 'Galileo Galilei' open, with the infobox stating 'Died 8 January 1642 (aged 77)', and the log sh |
| wiki-died-galileo-galilei | B | ✅ | 3 | 301389 | 1716 | 127 | 10s | The final answer gives 1642, matching the rubric. The final page perception shows the Wikipedia article 'Galileo Galilei' was opened after the agent typed the search and clicked a result, and its info |
| wiki-element-vanadium | A | ✅ | 3 | 33615 | 1916 | 116 | 10s | The final page is the Wikipedia article 'Vanadium', reached after the agent typed 'Vanadium' into search and clicked a result. The page states 'Atomic number (Z) 23' and 'it has symbol V and atomic nu |
| wiki-element-vanadium | B | ✅ | 3 | 255528 | 1681 | 127 | 12s | The action log shows a search for 'Vanadium' followed by a click, and the final page is the Wikipedia article 'Vanadium', confirming it was opened. The final answer gives atomic number 23, matching th |
| wiki-opened-panama-canal | A | ✅ | 3 | 51243 | 1927 | 135 | 9s | The final page is the Wikipedia article 'Panama Canal', reached after typing the query in the search box and clicking a result, so the article was opened. The final answer gives 1914, matching the pag |
| wiki-opened-panama-canal | B | ✅ | 3 | 319432 | 1685 | 165 | 12s | The final page is the Wikipedia article 'Panama Canal', reached by typing the query and clicking a result, so the article was opened. The final answer gives 1914, matching the rubric and the page text |
