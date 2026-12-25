# Task-success benchmark (Phase 4b)

- date: 2026-12-25
- agent model: `claude-opus-5-6` · judge model: `claude-opus-5-6`
- max steps/task: 15
- provider: Anthropic Messages API (metered; effort=medium; adaptive thinking; no refusal fallback, so one model per arm). Perception tokens are the o200k-proportional share of Claude's billed input
- tasks: sweep-tasks.json, a hand-made or generated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation
- Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here
- Arm A text mode: bare (the get_ui_snapshot default)
- Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B

## Arm summary

| Arm | Success (95% Wilson) | Median perception tok/task | Median total input tok/task | Median output tok/task | Median steps | USD |
|---|---|---:|---:|---:|---:|---:|
| A — UI-Reflect IR (ours) | 20/20 (100%, 95% CI 84%–100%) | 6558 | 9757 | 140 | 3 | 1.55 |
| B — Playwright ARIA snapshot (incumbent) | 18/20 (90%, 95% CI 70%–97%) | 24646 | 25077 | 161 | 3 | 3.51 |

## Gate (A vs B)

**PASS** — token: 73.4% median perception-token reduction vs B (gate ≥30%) → PASS; success: A 100% vs B 90% (Δ 10.0 pts, gate ≥ -3 pts) → PASS; paired 95% CI on Δ [-6.1, 30.1] pts, McNemar exact p=0.500 (n=20 pairs, 2 A-only / 0 B-only wins); allowing for 13 task families [0.0, 20.0] pts — UNDERPOWERED: the interval still admits a regression worse than the 3-point margin

### Paired analysis

Both arms run the same tasks, so success is a PAIRED comparison — only
the discordant pairs carry information about a difference.

| | B succeeded | B failed |
|---|---:|---:|
| **A succeeded** | 18 | 2 |
| **A failed** | 0 | 0 |

- difference (A − B): **10.0 pts**, 95% CI **[-6.1, 30.1]** (Newcombe paired score interval)
- McNemar exact two-sided p = **0.500** on 2 discordant pair(s)
- the tasks come from 13 families that tend to pass or fail together; an interval that allows for this is **[0.0, 20.0]** (cluster bootstrap). The wider of the two decides whether the run is underpowered

> ⚠️ **Underpowered for the 3-point claim.** The interval reaches -6.1 pts, so this run cannot rule out a regression larger than the gate's 3-point margin. At n=20 pairs the achievable half-width is ~21 pts. "Within 3 points" is a claim this sample size cannot support — the gate's success half should be read as "no evidence of a difference", not "proven equivalent".

> Judge blinding: 38/40 episodes graded from the arm-neutral page rendering. The remainder fell back to arm-specific perception (see transcripts) and carry a format confound.

## Judge check

40 episodes have a known answer. Counting only whether the final answer contains it, with no judge: A 20/20, B 20/20.

- judge passed an answer without the known text: 0
- judge failed an answer that has it (often: the page was not visited): 2 (shop-price-touch-nokia-x-B, widgets-windows-B)

## Failure taxonomy

| Arm | Failure kind | Count | Tasks |
|---|---|---:|---|
| B | could not find or address the target element — perception-format evidence | 1 | shop-price-touch-nokia-x |
| B | site error (5xx / navigation failed) — symmetric, not about the format | 1 | widgets-windows |

> Only `addressing` (and weakly `step-budget`) failures are evidence about the perception format. `site-error`, `wrong-answer`, and `harness-error` losses would have happened to any perception layer and should not be read as either arm's fault.


## Per-task results

| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |
|---|---|---|---:|---:|---:|---:|---:|---|
| books-page2-historical-fiction | A | ✅ | 3 | 2842 | 1825 | 139 | 7s | The final page perception shows the Historical Fiction category at 'Page 2 of 2' with '26 results - showing 21 to 26', confirming the second page was opened. The first book listed there is 'Between Sh |
| books-page2-historical-fiction | B | ✅ | 3 | 15765 | 1476 | 149 | 7s | The action log shows the agent clicked 'Historical Fiction' and then 'next', and the final page confirms 'Historical Fiction', 'showing 21 to 26' and 'Page 2 of 2'. The first book listed there is 'Bet |
| books-price-the-regional-office-is-under-attack | A | ✅ | 5 | 7528 | 3138 | 188 | 13s | The final page is the product page for 'The Regional Office Is Under Attack!' (breadcrumb Home > Books > Fiction), and it lists 'Price (incl. tax) £51.36'. The agent's final answer of £51.36 matches t |
| books-price-the-regional-office-is-under-attack | B | ✅ | 7 | 34816 | 3761 | 1121 | 23s | The log shows the agent clicked 'Fiction' and then opened 'The Regional Office Is Under Attack!' at step 6, and the final page is that book's product page. The page lists 'Price (incl. tax) £51.36', w |
| books-stock-if-i-gave-you-god-s-phone-number-searchi | A | ✅ | 4 | 5268 | 2560 | 172 | 10s | The final page is the product page for 'If I Gave You God's Phone Number....: Searching for Spirituality in America' (breadcrumb Home > Books > Spirituality), showing 'In stock (9 available)'. The age |
| books-stock-if-i-gave-you-god-s-phone-number-searchi | B | ✅ | 3 | 13573 | 1599 | 132 | 7s | The action log shows the agent clicked the 'Spirituality' category and then the book link, and the final page is the product page for 'If I Gave You God's Phone Number....: Searching for Spirituality  |
| books-stock-someone-like-you-the-harrisons-2 | A | ✅ | 4 | 4630 | 2497 | 131 | 9s | The final page is the product page for 'Someone Like You (The Harrisons #2)' under Books > Contemporary, showing 'In stock (14 available)'. The agent's final answer of 14 copies matches the rubric, an |
| books-stock-someone-like-you-the-harrisons-2 | B | ✅ | 3 | 11533 | 1538 | 140 | 7s | The action log shows the agent clicked the 'Contemporary' category and then the 'Someone Like You (The Harrisons #2)' link, and the final page is that book's product page showing 'In stock (14 availab |
| countries-capital-northern-mariana-islands | A | ✅ | 3 | 20750 | 1814 | 105 | 9s | The final answer gives "Saipan", and the final page the agent observed has the entry "Northern Mariana Islands / Capital: Saipan / Population: 53883", which directly supports it. The step 1 click erro |
| countries-capital-northern-mariana-islands | B | ✅ | 1 | 24649 | 433 | 55 | 4s | The final answer gives "Saipan", and the final page perceived by the agent contains the entry "Northern Mariana Islands / Capital: Saipan", which directly supports it. The page perception shows the ag |
| countries-population-nicaragua | A | ✅ | 2 | 20407 | 1131 | 93 | 10s | The final page's entry for Nicaragua reads 'Capital: Managua, Population: 5995928', and the agent's final answer gives 5995928, matching the rubric. The page perception shows the agent had the page op |
| countries-population-nicaragua | B | ✅ | 1 | 24647 | 430 | 60 | 4s | The final answer gives 5995928 for Nicaragua, and the final page perception shows the entry 'Nicaragua, Capital: Managua, Population: 5995928', which directly supports it. The agent had the page loade |
| countries-population-tajikistan | A | ✅ | 2 | 20403 | 1135 | 80 | 8s | The final answer gives 7487489, and the final page perceived by the agent lists 'Tajikistan, Capital: Dushanbe, Population: 7487489', which matches the rubric value. The agent expanded and viewed the  |
| countries-population-tajikistan | B | ✅ | 1 | 24644 | 433 | 63 | 4s | The final answer gives 7487489, and the final page perceived by the agent has the entry 'Tajikistan / Capital: Dushanbe / Population: 7487489', which matches exactly. The page content was in the agent |
| hockey-search-washington-capitals-2001 | A | ✅ | 5 | 5588 | 3260 | 226 | 12s | The final answer reports 36 wins, matching the rubric. The action log shows a search for "Washington Capitals" was typed and submitted, and the final page shows the filtered results with the row "Wash |
| hockey-search-washington-capitals-2001 | B | ✅ | 3 | 11955 | 1476 | 144 | 8s | The agent typed "Washington Capitals" and clicked Search, and the final page shows the filtered results with the row "Washington Capitals 2001 36 33 2". The final answer of 36 wins matches both the ru |
| quotes-place-george-carlin | A | ✅ | 2 | 1615 | 1229 | 72 | 6s | The final page is George Carlin's about page, showing 'Born: May 12, 1937 in New York, New York, The United States', reached after the agent's click in step 1. The final answer gives 'in New York, New |
| quotes-place-george-carlin | B | ✅ | 3 | 3446 | 1572 | 334 | 9s | The final page is George Carlin's about page, reached by clicking the '(about)' link in step 2, and it shows 'Born: May 12, 1937 in New York, New York, The United States'. The final answer gives 'New  |
| quotes-tag-good | A | ✅ | 2 | 1660 | 1202 | 128 | 8s | The final page shows "Viewing tag: good", confirming the tag page was opened, and the first quote listed there is by Ernest Hemingway. The agent's final answer gives "Ernest Hemingway", matching the r |
| quotes-tag-good | B | ✅ | 2 | 2600 | 990 | 134 | 6s | The action log shows the agent clicked the 'good' tag link successfully, and the final page displays 'Viewing tag: good' with the first quote attributed to Ernest Hemingway. The final answer gives Ern |
| quotes-tag-reading | A | ✅ | 2 | 2353 | 1165 | 88 | 5s | The final page shows "Viewing tag: reading", confirming the tag page was opened after the click in step 1. The first quote listed there is by Dr. Seuss, which matches the agent's final answer. |
| quotes-tag-reading | B | ✅ | 2 | 3495 | 967 | 101 | 5s | The agent clicked the 'reading' link and the final page shows 'Viewing tag: reading', confirming the tag page was opened. The first quote listed there is by Dr. Seuss, which matches the agent's final  |
| shop-price-laptops-inspiron-15 | A | ✅ | 4 | 20191 | 2452 | 293 | 10s | The final page perception shows the 'Computers / Laptops' page (117 items) was opened, and it lists 'Inspiron 15' (Moon Silver, 15.6", Core i7-4510U) at $745.99. The agent's final answer gives $745.99 |
| shop-price-laptops-inspiron-15 | B | ✅ | 3 | 27341 | 1497 | 240 | 8s | The final page shows the 'Computers / Laptops' listing (117 items), reached by clicking the category and subcategory links, so the Laptops page was opened. That page lists 'Inspiron 15' (Moon Silver,  |
| shop-price-laptops-pavilion | A | ✅ | 4 | 20193 | 2442 | 204 | 13s | The final page is the 'Computers / Laptops' listing (117 items), confirming the Laptops page was opened, and it shows 'Pavilion' (15.6", Core i5-4200U, 6GB, 750GB, Windows 8.1) at $609.99. The agent's |
| shop-price-laptops-pavilion | B | ✅ | 3 | 27342 | 1490 | 219 | 8s | The final page is headed 'Computers / Laptops' (117 items), reached via the category and subcategory clicks in steps 1 and 2, so the Laptops page was opened. It lists 'Pavilion' (15.6", Core i5-4200U, |
| shop-price-laptops-probook | A | ✅ | 4 | 20176 | 2445 | 190 | 13s | The final answer gives $739.99, matching the rubric. The final page is the 'Computers / Laptops' listing, reached after successful clicks, and it shows '$739.99 ProBook 14", Core i5 2.6GHz, 4GB, 500GB |
| shop-price-laptops-probook | B | ✅ | 3 | 27361 | 1495 | 223 | 8s | The final answer reports $739.99, matching the rubric's required price. The final page perception shows the 'Computers / Laptops' page (117 items) was opened after the two navigation clicks, and it li |
| shop-price-touch-nokia-x | A | ✅ | 3 | 4919 | 1803 | 68 | 8s | The final page perception shows the 'Phones / Touch' page was opened and lists 'Nokia X' at $109.99. The agent's final answer of $109.99 matches the rubric's required value. |
| shop-price-touch-nokia-x | B | ❌ | 15 | 40933 | 10798 | 3166 | 73s | The Phones > Touch page was never opened: both attempts to click 'Phones' timed out, and the agent only visited the pagination, load-more and scrolling test site variants, ending on a car listing page |
| widgets-dynamic-remove | A | ✅ | 4 | 1310 | 2560 | 198 | 16s | The final answer reports "It's gone!", matching the rubric. The log shows a successful click on f17, and the final page shows the button changed to "Add" with the message "It's gone!", which only appe |
| widgets-dynamic-remove | B | ✅ | 4 | 1485 | 2149 | 174 | 9s | The action log shows the "Remove" button was clicked successfully in step 1, and the final page shows "It's gone!" with the button now reading "Add", confirming the checkbox was removed. The final ans |
| widgets-windows | A | ✅ | 1 | 124 | 604 | 51 | 6s | The final answer gives "MIDDLE", matching the rubric. The final page perception shows the nested frames page loaded, with the middle frame (#f8) containing the text "MIDDLE", so the page was open and  |
| widgets-windows | B | ❌ | 10 | 570 | 6207 | 1171 | 350s | The final answer says the agent could not determine the middle frame's text and never gives "MIDDLE" as the frame's content. The log shows both frame clicks timed out and the final page perception fai |
| wiki-died-galileo-galilei | A | ✅ | 3 | 63301 | 1890 | 155 | 10s | The final answer gives 1642, matching the rubric. The final page perception shows the Wikipedia article 'Galileo Galilei' was opened after the search and click, and its infobox states 'Died 8 January  |
| wiki-died-galileo-galilei | B | ✅ | 3 | 175756 | 1666 | 206 | 8s | The action log shows the agent used Wikipedia's search and clicked the 'Galileo Galilei' result, and the final page is that article, listing 'Died 8 January 1642 (aged 77)'. The final answer gives 164 |
| wiki-element-vanadium | A | ✅ | 3 | 47507 | 1845 | 140 | 9s | The log shows the agent typed 'Vanadium' into the search field and clicked a result, and the final page is the Wikipedia article 'Vanadium' about the chemical element. The final answer gives atomic nu |
| wiki-element-vanadium | B | ✅ | 3 | 141317 | 1629 | 172 | 9s | The log shows the agent searched for 'Vanadium' and clicked the article link, and the final page is the Wikipedia article 'Vanadium', whose infobox lists 'Atomic number (Z) 23'. The final answer gives |
| wiki-opened-panama-canal | A | ✅ | 3 | 63735 | 1861 | 145 | 9s | The agent typed 'Panama Canal' into the search and clicked a result, and the final page is the Wikipedia article 'Panama Canal', confirming it was opened. The final answer of 1914 matches the rubric a |
| wiki-opened-panama-canal | B | ✅ | 3 | 179526 | 1629 | 148 | 9s | The log shows the agent searched for 'Panama Canal' and clicked the matching article link, and the final page is the Wikipedia 'Panama Canal' article. The final answer of 1914 matches the rubric and i |
