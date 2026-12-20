# Task-success benchmark (Phase 4b)

- date: 2026-12-16
- agent model: `claude-opus-5-5` · judge model: `claude-opus-5-5`
- max steps/task: 15
- provider: Anthropic Messages API (metered; effort=medium; adaptive thinking; no refusal fallback, so one model per arm). Perception tokens are the o200k-proportional share of Claude's billed input
- tasks: hand-curated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation
- report rebuilt from the run's saved transcripts (task-report); no episode was re-run
- Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here
- Arm A text mode: bare (the get_ui_snapshot default)
- Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B

## Arm summary

| Arm | Success (95% Wilson) | Median perception tok/task | Median total input tok/task | Median output tok/task | Median steps | USD |
|---|---|---:|---:|---:|---:|---:|
| A — UI-Reflect IR (ours) | 45/50 (90%, 95% CI 79%–96%) | 3184 | 4844 | 231 | 2.5 | 4.87 |
| B — Playwright ARIA snapshot (incumbent) | 46/50 (92%, 95% CI 81%–97%) | 13096 | 14164 | 240 | 2.5 | 13.24 |

## Gate (A vs B)

**PASS** — token: 75.7% median perception-token reduction vs B (gate ≥30%) → PASS; success: A 90% vs B 92% (Δ -2.0 pts, gate ≥ -3 pts) → PASS; paired 95% CI on Δ [-12.5, 8.1] pts, McNemar exact p=1.000 (n=50 pairs, 2 A-only / 3 B-only wins) — UNDERPOWERED: the interval still admits a regression worse than the 3-point margin

### Paired analysis

Both arms run the same tasks, so success is a PAIRED comparison — only
the discordant pairs carry information about a difference.

| | B succeeded | B failed |
|---|---:|---:|
| **A succeeded** | 43 | 2 |
| **A failed** | 3 | 2 |

- difference (A − B): **-2.0 pts**, 95% CI **[-12.5, 8.1]** (Newcombe paired score interval)
- McNemar exact two-sided p = **1.000** on 5 discordant pair(s)

> ⚠️ **Underpowered for the 3-point claim.** The paired interval reaches -12.5 pts, so this run cannot rule out a regression larger than the gate's 3-point margin. At n=50 pairs the achievable half-width is ~13 pts. "Within 3 points" is a claim this sample size cannot support — the gate's success half should be read as "no evidence of a difference", not "proven equivalent".

> Judge blinding: all 100 episodes graded from the arm-neutral page rendering (identical extraction for both arms: `document.body.innerText`, preceded by a FORM STATE section from runs on or after 2026-12-16 r2), so the judge could not tell the arms apart from the page evidence.

## Failure taxonomy

| Arm | Failure kind | Count | Tasks |
|---|---|---:|---|
| A | could not find or address the target element — perception-format evidence | 3 | books-poetry-count, books-history-count, books-scifi-count |
| A | answered, but wrongly — the page was seen; not a format failure | 2 | internet-checkboxes, internet-inputs |
| B | could not find or address the target element — perception-format evidence | 3 | internet-checkboxes, internet-inputs, webscraper-tablets-first |
| B | answered, but wrongly — the page was seen; not a format failure | 1 | hn-newest-story |

> Only `addressing` (and weakly `step-budget`) failures are evidence about the perception format. `site-error`, `wrong-answer`, and `harness-error` losses would have happened to any perception layer and should not be read as either arm's fault.


## Per-task results

| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |
|---|---|---|---:|---:|---:|---:|---:|---|
| books-attic-stock | A | ✅ | 2 | 1478 | 1044 | 108 | 5s | The final page is the product page for 'A Light in the Attic' and shows 'In stock (22 available)'. The agent's final answer correctly states 22 copies in stock. |
| books-attic-stock | B | ✅ | 2 | 7626 | 903 | 129 | 5s | The final page is the 'A Light in the Attic' product page and shows 'In stock (22 available)'. The agent's final answer correctly reports 22 copies available. |
| books-attic-upc | A | ✅ | 2 | 1478 | 1052 | 106 | 6s | The final page is the product page for 'A Light in the Attic', and its Product Information table shows UPC a897fe39b1053632. The agent's final answer contains that exact UPC string. |
| books-attic-upc | B | ✅ | 2 | 7625 | 912 | 120 | 5s | The final page is the 'A Light in the Attic' product page, and its Product Information table shows UPC a897fe39b1053632. The agent's final answer contains that exact UPC string. |
| books-history-count | A | ❌ | 15 | 13619 | 10065 | 2150 | 35s | The agent never opened the History category. Steps 1-14 produced no valid actions, and the final page is still All products (1000 results). The final answer says the task could not be completed and do |
| books-history-count | B | ✅ | 2 | 13263 | 863 | 95 | 7s | The final page is the History category page, shown by the breadcrumb 'Home Books History', and it displays '18 results.' with 18 book listings. The agent's final answer correctly states 18 results. |
| books-mystery-count | A | ✅ | 2 | 1864 | 1017 | 89 | 7s | The final page shows the Mystery category (breadcrumb 'Home Books Mystery') with the text '32 results - showing 1 to 20.' The agent's final answer correctly reports 32 results, which matches the rubri |
| books-mystery-count | B | ✅ | 2 | 12882 | 865 | 122 | 9s | The final page breadcrumb reads 'Home Books Mystery' and the page shows '32 results - showing 1 to 20.', so the Mystery category page was opened. The final answer correctly states 32 results, which ma |
| books-page2-first | A | ✅ | 2 | 1903 | 1007 | 168 | 6s | The final page shows 'Page 2 of 50' and 'showing 21 to 40', with 'In Her Wake' (£12.84) as the first book listed. This matches the final answer and confirms that step 1's click navigated to page 2. |
| books-page2-first | B | ✅ | 2 | 12929 | 856 | 119 | 7s | The log shows the agent clicked "next", and the final page reads "Page 2 of 50" and "showing 21 to 40", with "In Her Wake" listed first. The final answer correctly names "In Her Wake". |
| books-poetry-count | A | ❌ | 15 | 13628 | 10131 | 2322 | 37s | The Poetry category page was never opened: steps 1–14 produced no valid actions, and the final perception still shows the 'All products' page (1000 results). The final answer says the task was not com |
| books-poetry-count | B | ✅ | 2 | 12317 | 858 | 241 | 8s | The final page perception shows the Poetry category was opened: the breadcrumb reads 'Home Books Poetry' and the page shows 'Poetry' and '19 results.' with 19 book listings. The final answer correctly |
| books-price-attic | A | ✅ | 1 | 906 | 488 | 142 | 8s | The final answer reports £51.77, which matches the rubric. The final page is the bookstore's All products listing and shows 'A Light in the ...' at £51.77 (In stock), so the book was located on the si |
| books-price-attic | B | ✅ | 1 | 6578 | 422 | 132 | 7s | The final page shows the listing 'A Light in the ...' at £51.77 (In stock), the first product on the All products page, so the book was located on the site. The final answer correctly reports the pric |
| books-scifi-count | A | ❌ | 15 | 13650 | 10109 | 2598 | 38s | The agent never opened the Science Fiction category: every step from 1 to 14 produced no valid action, and the final page is the 'All products' view showing '1000 results'. Its final answer admits fai |
| books-scifi-count | B | ✅ | 2 | 12090 | 860 | 100 | 6s | The final page shows the breadcrumb 'Home > Books > Science Fiction', and the page reads '16 results.' with 16 books listed. The agent's final answer correctly states 16 results. |
| books-tipping-price | A | ✅ | 1 | 908 | 487 | 64 | 4s | The final answer gives the price £53.74. The final page, the site's All products listing, shows 'Tipping the Velvet' at £53.74 (In stock), which confirms the book was located on the site. |
| books-tipping-price | B | ✅ | 1 | 6581 | 420 | 67 | 4s | The final page perception shows 'Tipping the Velvet' listed on the bookstore's All products page at £53.74, In stock. The agent's final answer reports the matching price, £53.74. |
| books-total-results | A | ✅ | 1 | 904 | 483 | 86 | 3s | The final page perception shows the text '1000 results - showing 1 to 20.' and 'Page 1 of 50', so the page was actually perceived. The agent's final answer states 1000 results, which matches the rubri |
| books-total-results | B | ✅ | 1 | 6575 | 418 | 89 | 3s | The final page perception shows '1000 results - showing 1 to 20.' and 'Page 1 of 50', so the page was actually perceived. The agent's final answer correctly states 1000 results, which meets the rubric |
| books-travel-count | A | ✅ | 2 | 1876 | 1024 | 134 | 7s | The final page is the Travel category: the breadcrumb reads 'Home Books Travel', the header says 'Travel 11 results.', and 11 book listings are shown. The final answer states 11 books, which matches t |
| books-travel-count | B | ✅ | 2 | 11069 | 861 | 92 | 6s | The final page shows the Travel category opened (breadcrumb 'Home Books Travel') with '11 results.' and 11 listed books. The agent's final answer correctly states 11. |
| bootstrap-docs-heading | A | ✅ | 2 | 7407 | 1115 | 196 | 8s | After clicking e32, the final page shows the Bootstrap docs (breadcrumb "Docs v6.0", Getting started content). Its main heading is "Install Bootstrap", which matches the agent's final answer. |
| bootstrap-docs-heading | B | ✅ | 2 | 10241 | 946 | 132 | 7s | Step 1 shows the agent clicking "Read the docs" successfully. The final page is the Bootstrap docs (breadcrumb "Docs v6.0"), and its main heading is "Install Bootstrap". The final answer "Install Boot |
| example-more-info | A | ✅ | 2 | 1532 | 1201 | 259 | 12s | Step 1 clicked the link (e13) and the final page is IANA's 'Example Domains' page, which lists 'IANA-managed Reserved Domains' and IANA footer text, matching the rubric's expected iana.org page. The f |
| example-more-info | B | ✅ | 2 | 2030 | 1020 | 261 | 9s | Step 1 clicked the page's only link ("Learn more") successfully, and the final page shows IANA's "Example Domains" page, including "IANA-managed Reserved Domains" and the IANA functions footer. The fi |
| hn-ask-top | A | ✅ | 2 | 1717 | 1121 | 132 | 7s | The final page is the Ask HN listing: the nav bar includes 'ask' and nearly all entries are 'Ask HN' posts. Post #1 there is 'Ask HN: Are you using your co-workers vibecoded tools?' (298 points by ex- |
| hn-ask-top | B | ✅ | 2 | 23103 | 851 | 140 | 8s | The agent clicked the 'ask' nav link, and the final page shows the Ask HN listing. Its first item is "Ask HN: Are you using your co-workers vibecoded tools?" (298 points by ex-aws-dude, 251 comments), |
| hn-newest-story | A | ✅ | 2 | 1781 | 1138 | 266 | 11s | The final page lists stories in strict reverse-chronological order (2, 5, 9, 10... minutes ago), consistent with the 'new' listing reached via the step-1 nav click. The reported title, "One World or N |
| hn-newest-story | B | ❌ | 7 | 88769 | 3377 | 3795 | 67s | The final page is the HN front page, not the 'new' listing: the top stories are hours old with hundreds of points, and the 'More' footer and YC banner match the front page. The agent itself admits it  |
| hn-show-top | A | ✅ | 2 | 1866 | 1115 | 128 | 6s | The final page is the Show HN listing, with the Show HN rules banner and every entry prefixed "Show HN:". Its #1 post is "Show HN: Undertone – Offline encrypted messaging using near-ultrasonic sound ( |
| hn-show-top | B | ✅ | 2 | 26367 | 861 | 135 | 8s | The agent clicked the 'show' nav link, and the final page shows the Show HN listing (with the Show HN rules banner). Post #1 is 'Show HN: Undertone – Offline encrypted messaging using near-ultrasonic  |
| internet-abtest-heading | A | ✅ | 1 | 201 | 549 | 31 | 3s | The final page perception shows the main heading 'A/B Test Control'. The agent's final answer, 'A/B Test Control', matches it exactly. |
| internet-abtest-heading | B | ✅ | 1 | 271 | 443 | 30 | 3s | The final page perception shows the main heading 'A/B Test Control', which exactly matches the agent's final answer 'A/B Test Control'. |
| internet-add-elements | A | ✅ | 3 | 624 | 1773 | 158 | 12s | The log shows exactly two clicks on e12, and the final page shows two Delete buttons ('DeleteDelete'), which is consistent with e12 being the Add Element button. The final answer correctly reports 2. |
| internet-add-elements | B | ✅ | 3 | 645 | 1478 | 149 | 8s | The log shows two clicks on 'Add Element' (steps 1-2, both ok), the final page shows 'DeleteDelete', meaning two Delete buttons, and the final answer states 2. |
| internet-checkboxes | A | ❌ | 2 | 431 | 1169 | 125 | 8s | The final page perception lists 'checkbox 1' and 'checkbox 2' but shows no checked or unchecked state for either, so nothing confirms both are checked. The agent's claim of 2 checked is unverified, an |
| internet-checkboxes | B | ❌ | 15 | 3340 | 10861 | 3473 | 54s | The only attempted click (step 1) timed out, steps 2-15 produced no valid actions, and no final answer was given. The final page perception does not show both checkboxes as checked. |
| internet-floating-menu | A | ✅ | 1 | 601 | 591 | 52 | 5s | The final page perception shows the floating menu with Home, News, Contact, About, so the page was actually perceived. The final answer lists all four labels, satisfying the rubric. |
| internet-floating-menu | B | ✅ | 1 | 8687 | 606 | 51 | 4s | The final page perception shows the floating menu with Home, News, Contact, and About. The agent's final answer lists exactly these four labels, so the page was actually perceived and the answer match |
| internet-inputs | A | ❌ | 2 | 392 | 1149 | 87 | 7s | The log shows 42 typed into e15 with an 'ok' outcome, and the final answer states 42. However, the final page perception shows only the 'Number' label and no input value, so it never confirms the inpu |
| internet-inputs | B | ❌ | 15 | 2918 | 9801 | 2017 | 32s | All 15 steps in the log are invalid replies with no action, so 42 was never typed into the input. The final page shows no value in the number input, and the agent gave no final answer. |
| internet-status-200 | A | ✅ | 2 | 599 | 1129 | 95 | 6s | Step 1 clicked e20, and the final page reads "This page returned a 200 status code," which confirms the 200 link was followed. The final answer accurately reports that text. |
| internet-status-200 | B | ✅ | 2 | 726 | 925 | 153 | 8s | Step 1 shows the '200' link was clicked successfully. The final page reads 'This page returned a 200 status code.', and the final answer reports that text accurately. |
| mdn-404-status | A | ✅ | 4 | 6907 | 2318 | 464 | 14s | The final page is clearly the MDN reference page for the HTTP 404 status: it has the 'HTTP response status codes' breadcrumb, the '404 Not Found' heading, and the MDN footer. The agent's answer gives  |
| mdn-404-status | B | ✅ | 4 | 20294 | 1948 | 346 | 12s | The final page is the MDN reference page headed "404 Not Found", which describes the HTTP 404 client error status code and carries MDN footer content. The agent reached it through the site's search, a |
| mdn-flexbox-search | A | ✅ | 4 | 17737 | 2294 | 505 | 14s | The final page is the MDN 'Basic concepts of flexbox' guide: its main heading is 'Basic concepts of flexbox', the breadcrumb reads 'Flexible box layout', and the footer shows MDN branding. The rubric  |
| mdn-flexbox-search | B | ✅ | 4 | 42403 | 1920 | 820 | 17s | The agent used the site search for 'flexbox' and opened an MDN page whose final perception shows the heading 'Basic concepts of flexbox' under 'Flexible box layout'. Its final answer reports that exac |
| mdn-grid-search | A | ✅ | 4 | 9980 | 2328 | 263 | 12s | The final page is the MDN 'CSS grid layout' reference page: its main heading is 'CSS grid layout' and it has the MDN footer and grid module content. The final answer reports that title. The log shows  |
| mdn-grid-search | B | ✅ | 4 | 26657 | 1961 | 321 | 11s | The agent used the site search for 'CSS grid layout' and opened the matching result. The final page is MDN content headed 'CSS grid layout', with breadcrumbs Guides > Grid layout and MDN footer text.  |
| nodejs-lts-version | A | ✅ | 1 | 1937 | 522 | 84 | 5s | The final page perception shows "v26.15.0" labeled "Latest LTS". The agent's final answer gives the same version and label, which satisfies the rubric's self-consistency requirement. |
| nodejs-lts-version | B | ✅ | 1 | 2168 | 433 | 82 | 4s | The final page perception shows "v26.15.0" labeled "Latest LTS". The agent's final answer reports v26.15.0 as the LTS version, which matches the perceived page as the rubric requires. |
| ol-1984-author | A | ✅ | 5 | 8753 | 2961 | 290 | 13s | The action log shows '1984' typed into the search field and submitted, and the final page is an Open Library results page ('1 - 20 of 78,738 results'). The top result is 'Nineteen eighty-four' by Geor |
| ol-1984-author | B | ✅ | 5 | 42205 | 2475 | 342 | 18s | The log shows '1984' typed into the search box and submitted (steps 3-4). The final page is an Open Library results page ('1 - 20 of 78,738 results') whose top result is 'Nineteen eighty-four' by Geor |
| ol-dune-author | A | ✅ | 4 | 8926 | 2301 | 255 | 14s | The action log shows the agent typing 'Dune' into the search field and submitting it. The final page is an Open Library results page ("1 - 20 of 48,760 results") whose top result is "Dune" by Frank He |
| ol-dune-author | B | ✅ | 4 | 40161 | 1850 | 265 | 14s | The action log shows a search for 'Dune' typed and submitted on the Open Library site. The final page is a results page ('1 - 20 of 48,760 results') whose top result is 'Dune' by Frank Herbert, first  |
| openlibrary-hobbit | A | ✅ | 4 | 8221 | 2314 | 227 | 18s | The action log shows a search for 'The Hobbit' being typed and submitted. The final page is an Open Library results page ('1 - 20 of 469 results') whose top result is 'The Hobbit by J.R.R. Tolkien, Fi |
| openlibrary-hobbit | B | ✅ | 4 | 32761 | 1866 | 261 | 14s | The action log shows a search for 'The Hobbit' being typed and submitted, and the final page is an Open Library results page ('1 - 20 of 469 results') whose top result is 'The Hobbit' by J.R.R. Tolkie |
| playwright-docs-intro | A | ✅ | 2 | 6313 | 1130 | 258 | 7s | The agent clicked once from the home page and landed on the Playwright docs page, which shows the breadcrumb 'Getting Started > Installation' and the main heading 'Installation'. The final answer 'Ins |
| playwright-docs-intro | B | ✅ | 2 | 8028 | 950 | 272 | 9s | The log shows the agent clicked "Get started" and landed on a Playwright docs page, which satisfies the rubric's requirement of navigating into the docs. The final page perception shows the breadcrumb |
| quotes-einstein-born | A | ✅ | 2 | 1623 | 1113 | 122 | 8s | The final page perception is Albert Einstein's about page showing 'Born: March 14, 1879 in Ulm, Germany', so the about page was opened. The final answer states March 14, 1879, which matches the rubric |
| quotes-einstein-born | B | ✅ | 2 | 3579 | 934 | 181 | 9s | The final page perception is Albert Einstein's about page, showing 'Born: March 14, 1879 in Ulm, Germany'. The agent's final answer correctly reports March 14, 1879. |
| quotes-first-author | A | ✅ | 1 | 1386 | 501 | 89 | 7s | The final page perception shows the Quotes to Scrape front page, where the first quote ("The world as we have created it...") is attributed to Albert Einstein. The agent's final answer names Albert Ei |
| quotes-first-author | B | ✅ | 1 | 2031 | 414 | 57 | 4s | The final page perception shows the front page, and its first quote ('The world as we have created it...') is attributed to Albert Einstein. The agent's final answer, 'Albert Einstein', matches. |
| quotes-love-first-author | A | ✅ | 2 | 2819 | 1046 | 201 | 7s | After the step-1 click, the final page shows 'Viewing tag: love'. The first quote listed there is attributed to André Gide, which matches the agent's final answer. |
| quotes-love-first-author | B | ✅ | 2 | 4754 | 868 | 105 | 6s | The log shows the agent clicking the 'love' link, and the final page reads 'Viewing tag: love' with the first quote attributed to André Gide. The final answer correctly names André Gide. |
| quotes-page1-count | A | ✅ | 1 | 1387 | 499 | 357 | 6s | The final page perception shows exactly 10 quotes on the first page of Quotes to Scrape: 3 by Albert Einstein and one each by J.K. Rowling, Jane Austen, Marilyn Monroe, André Gide, Thomas A. Edison, E |
| quotes-page1-count | B | ✅ | 1 | 2033 | 411 | 152 | 6s | The final page perception lists exactly 10 quotes, by Einstein (x3), Rowling, Austen, Monroe, Gide, Edison, Roosevelt and Martin, so the page was actually perceived. The final answer correctly states  |
| selenium-web-form | A | ✅ | 3 | 942 | 1774 | 136 | 8s | The log shows 'Ada Lovelace' typed into input e6 (step 1) and a submit click on e54 (step 2), both ok. The final page shows the heading 'Form submitted' and 'Received!', and the final answer reports t |
| selenium-web-form | B | ✅ | 3 | 973 | 1526 | 141 | 10s | The action log shows 'Ada Lovelace' typed into the text input (step 1) and the Submit button clicked (step 2). The final page shows the heading 'Form submitted' and 'Received!', and the final answer r |
| webscraper-laptops-first | A | ✅ | 3 | 3241 | 1661 | 235 | 14s | The final page shows the 'Computers / Laptops' listing (117 items), which confirms the clicks reached the Laptops page. The first product there is the $295.99 'Asus VivoBook...', described as 'Asus Vi |
| webscraper-laptops-first | B | ✅ | 3 | 25020 | 1385 | 730 | 15s | The final page shows the breadcrumb "Computers / Laptops", which confirms the agent reached the Laptops listing. The first product shown is "Asus VivoBook..." at $295.99, described as "Asus VivoBook X |
| webscraper-tablets-first | A | ✅ | 3 | 3127 | 1659 | 156 | 10s | The final page shows the breadcrumb 'Computers / Tablets' with 21 items, which confirms the agent navigated to the Tablets listing. The first product shown is 'Lenovo IdeaTab' at $69.99 (7" screen, An |
| webscraper-tablets-first | B | ❌ | 15 | 248046 | 11455 | 9566 | 146s | Every click on the Tablets link timed out, and the final page shows "Computers / Laptops" with 117 laptop items, not the Tablets listing. The agent's final answer says it never reached Tablets and nam |
| wiki-ada-death | A | ✅ | 4 | 54773 | 2293 | 363 | 23s | The final page perception shows the Ada Lovelace Wikipedia article was reached, with 'Died 27 November 1852 (aged 36)' in the infobox and the Death section. The agent's final answer states she died in |
| wiki-ada-death | B | ✅ | 4 | 140490 | 2016 | 307 | 20s | The final page perception shows the Ada Lovelace Wikipedia article, reached through the site's search, with 'Died 27 November 1852 (aged 36)' in the infobox. The agent's final answer states she died i |
| wiki-apollo11-year | A | ✅ | 4 | 81335 | 2294 | 286 | 23s | The final page perception shows the Wikipedia Apollo 11 article, which gives the lunar landing date as July 20, 1969. The final answer states 1969, satisfying the rubric. |
| wiki-apollo11-year | B | ✅ | 4 | 225810 | 2041 | 385 | 20s | The final page perception shows the Apollo 11 Wikipedia article, reached by searching and clicking the 'Apollo 11' result, and it gives the lunar landing date as July 20, 1969. The final answer states |
| wiki-berners-lee-birth | A | ✅ | 4 | 51997 | 2278 | 318 | 21s | The final page perception shows the Tim Berners-Lee Wikipedia article. It reads "Sir Timothy John Berners-Lee (born 8 June 1955)", and the agent's final answer contains 1955, which meets the rubric. |
| wiki-berners-lee-birth | B | ✅ | 4 | 104858 | 2029 | 291 | 14s | The final page perception shows the Tim Berners-Lee Wikipedia article, reached via search, and it states he was born on 8 June 1955. The final answer contains 1955, which meets the rubric. |
| wiki-curie-fields | A | ✅ | 4 | 58443 | 2300 | 318 | 39s | The final page is the Marie Curie Wikipedia article, which lists the 1903 Nobel Prize in Physics and the 1911 Nobel Prize in Chemistry. The final answer names both Physics and Chemistry, so it meets t |
| wiki-curie-fields | B | ✅ | 4 | 158894 | 2053 | 327 | 18s | The final page perception shows the Marie Curie Wikipedia article, which lists the 'Nobel Prize in Physics (1903)' and the 'Nobel Prize in Chemistry (1911)'. The agent's final answer names both Physic |
| wiki-dna-structure | A | ✅ | 4 | 65622 | 2302 | 392 | 22s | The final page is the Wikipedia DNA article, which states that 'James Watson and Francis Crick presented their molecular modeling analysis ... to suggest that the structure was a double helix' in 1953 |
| wiki-dna-structure | B | ✅ | 4 | 214688 | 2059 | 325 | 19s | The final page is the Wikipedia DNA article, reached through the search box. Its text states that in 1953 'James Watson and Francis Crick presented their molecular modeling analysis... to suggest that |
| wiki-everest-height | A | ✅ | 4 | 99592 | 2249 | 340 | 236s | The final page perception is the Mount Everest Wikipedia article, showing an elevation of 8,848.86 m. The final answer reports 8,848.86 metres, which matches the rubric's accepted 8,848/8,849 m figure |
| wiki-everest-height | B | ✅ | 4 | 253735 | 1991 | 288 | 39s | The final page perception shows the Mount Everest Wikipedia article with Elevation 8,848.86 m, the 2020 survey figure. The final answer reports 8,848.86 metres, which contains the 8,848 figure the rub |
| wiki-html-maintainer | A | ✅ | 4 | 65017 | 2276 | 551 | 35s | The final page is the Wikipedia HTML article, reached through the search steps. Its infobox lists 'Developed by: WHATWG' with W3C marked as 'formerly', and the article states that WHATWG became the so |
| wiki-html-maintainer | B | ✅ | 4 | 127454 | 1999 | 438 | 19s | The final perception shows the Wikipedia HTML article was reached. Its infobox lists "Developed by WHATWG; W3C formerly", and it states that since 28 May 2019 WHATWG is the sole publisher. The final a |
| wiki-linux-first | A | ✅ | 4 | 87282 | 2281 | 353 | 142s | The final page perception shows the Wikipedia 'Linux kernel' article, so the article was reached. The infobox reads 'Release 0.02 (5 October 1991)' and the History section confirms version 0.01 on 17  |
| wiki-linux-first | B | ✅ | 4 | 223490 | 2017 | 328 | 20s | The final page perception shows the Linux kernel Wikipedia article, reached via the search box (steps 1–3). The infobox shows 'Release 0.02 (5 October 1991)', and the final answer states the kernel wa |
| wiki-python-creator | A | ✅ | 4 | 58642 | 2259 | 392 | 43s | The log shows the query 'Python (programming language)' typed into a field (step 2) and submitted (step 3). The final perception is the 'Python (programming language)' Wikipedia article, listing 'Desi |
| wiki-python-creator | B | ✅ | 4 | 156155 | 2011 | 283 | 17s | Steps 1–3 show the agent searching Wikipedia for 'Python (programming language)' and clicking that result. The final page perception shows the article content, including 'Designed by Guido van Rossum' |
| wiki-shakespeare-birth | A | ✅ | 4 | 72672 | 2265 | 380 | 37s | The final page perception shows the William Shakespeare Wikipedia article (infobox 'Born c. 23 April 1564'). The agent reached it through the search steps, and its final answer states he was born in 1 |
| wiki-shakespeare-birth | B | ✅ | 4 | 203008 | 2009 | 306 | 22s | The final page perception shows the William Shakespeare Wikipedia article, which lists his birth as 'c. 23 April 1564', so the article was reached. The agent's final answer states he was born in 1564, |
| wiki-turing-birth | A | ✅ | 4 | 78127 | 2264 | 227 | 34s | The log shows 'Alan Turing' typed into a field followed by a click, and the final perception is the Wikipedia Alan Turing article, which states he was born 23 June 1912. The final answer reports 1912, |
| wiki-turing-birth | B | ✅ | 4 | 196814 | 2005 | 239 | 17s | The log shows 'Alan Turing' typed into the Wikipedia search box and the matching suggestion clicked. The final page perception is the Alan Turing article, which shows 'Born 23 June 1912, Maida Vale, L |
| wiki-www-inventor | A | ✅ | 2 | 71528 | 1099 | 289 | 22s | In step 1 the agent clicked a link and ended up on the World Wide Web Wikipedia article. That page says the Web was invented by Tim Berners-Lee and that he 'submitted a proposal to CERN in March 1989' |
| wiki-www-inventor | B | ✅ | 2 | 220793 | 954 | 173 | 10s | The log shows the agent clicked the "World Wide Web" link, and the final page is that Wikipedia article. The article states the Web "was invented by English computer scientist Tim Berners-Lee while at |
| wikt-serendipity-pos | A | ✅ | 3 | 29568 | 1716 | 253 | 10s | The final page perception shows the Wiktionary 'serendipity' entry with a 'Noun' section reading 'serendipity (countable and uncountable, plural serendipities)'. The agent's final answer states it is  |
| wikt-serendipity-pos | B | ✅ | 4 | 62648 | 1938 | 524 | 14s | The final page shows the Wiktionary 'serendipity' entry with a 'Noun' section reading 'serendipity (countable and uncountable, plural serendipities)'. The agent's final answer states that serendipity  |
