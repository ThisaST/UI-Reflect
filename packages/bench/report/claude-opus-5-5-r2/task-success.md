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
| A — UI-Reflect IR (ours) | 50/50 (100%, 95% CI 93%–100%) | 3179 | 4994 | 187 | 3 | 4.64 |
| B — Playwright ARIA snapshot (incumbent) | 47/50 (94%, 95% CI 84%–98%) | 12906 | 13856 | 199 | 2 | 12.16 |

## Gate (A vs B)

**PASS** — token: 75.4% median perception-token reduction vs B (gate ≥30%) → PASS; success: A 100% vs B 94% (Δ 6.0 pts, gate ≥ -3 pts) → PASS; paired 95% CI on Δ [-1.3, 16.2] pts, McNemar exact p=0.250 (n=50 pairs, 3 A-only / 0 B-only wins)

### Paired analysis

Both arms run the same tasks, so success is a PAIRED comparison — only
the discordant pairs carry information about a difference.

| | B succeeded | B failed |
|---|---:|---:|
| **A succeeded** | 47 | 3 |
| **A failed** | 0 | 0 |

- difference (A − B): **6.0 pts**, 95% CI **[-1.3, 16.2]** (Newcombe paired score interval)
- McNemar exact two-sided p = **0.250** on 3 discordant pair(s)

> Judge blinding: all 100 episodes graded from the arm-neutral page rendering (identical extraction for both arms: `document.body.innerText`, preceded by a FORM STATE section from runs on or after 2026-12-16 r2), so the judge could not tell the arms apart from the page evidence.

## Failure taxonomy

| Arm | Failure kind | Count | Tasks |
|---|---|---:|---|
| B | could not find or address the target element — perception-format evidence | 2 | hn-newest-story, webscraper-tablets-first |
| B | answered, but wrongly — the page was seen; not a format failure | 1 | ol-dune-author |

> Only `addressing` (and weakly `step-budget`) failures are evidence about the perception format. `site-error`, `wrong-answer`, and `harness-error` losses would have happened to any perception layer and should not be read as either arm's fault.


## Per-task results

| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |
|---|---|---|---:|---:|---:|---:|---:|---|
| books-attic-stock | A | ✅ | 2 | 1470 | 1146 | 103 | 6s | The final page is the product page for 'A Light in the Attic' and shows 'In stock (22 available)'. The agent's final answer correctly states 22 copies are in stock. |
| books-attic-stock | B | ✅ | 2 | 7624 | 995 | 135 | 6s | The final page is the product page for 'A Light in the Attic' and shows 'In stock (22 available)' in both the summary and the Availability field. The agent's final answer correctly reports 22 copies i |
| books-attic-upc | A | ✅ | 2 | 1470 | 1154 | 108 | 6s | The final page is the product page for 'A Light in the Attic', and its Product Information table shows UPC a897fe39b1053632. The agent's final answer contains that exact string. |
| books-attic-upc | B | ✅ | 2 | 7624 | 1003 | 105 | 5s | The final page is the 'A Light in the Attic' product page, and its Product Information table shows UPC a897fe39b1053632. The final answer reports that exact string. |
| books-history-count | A | ✅ | 3 | 4277 | 1697 | 130 | 8s | The final page shows the breadcrumb 'Home Books History' with the heading 'History' and the text '18 results.', which confirms the History category page was opened. The agent's final answer states 18  |
| books-history-count | B | ✅ | 2 | 13263 | 953 | 79 | 5s | The final page is the History category (breadcrumb 'Home Books History', heading 'History') and it shows '18 results.' The agent's final answer correctly states 18 results. |
| books-mystery-count | A | ✅ | 2 | 1858 | 1117 | 81 | 5s | The final page is the Mystery category (breadcrumb 'Home Books Mystery', heading 'Mystery') and shows '32 results - showing 1 to 20.' The agent's final answer states 32 results, which matches the rubr |
| books-mystery-count | B | ✅ | 2 | 12883 | 954 | 100 | 5s | The final page shows the breadcrumb 'Home Books Mystery' and the heading 'Mystery' with '32 results - showing 1 to 20', confirming the Mystery category page was opened. The final answer correctly stat |
| books-page2-first | A | ✅ | 2 | 1897 | 1107 | 101 | 7s | After the step-1 click, the final page shows 'Page 2 of 50' and 'showing 21 to 40', which confirms navigation to page 2. The first book listed there is 'In Her Wake' (£12.84), matching the agent's fin |
| books-page2-first | B | ✅ | 2 | 12929 | 946 | 133 | 5s | The log shows the agent clicked "next", and the final page reads "Page 2 of 50" and "showing 21 to 40", so it reached page 2. The first book listed there is "In Her Wake", which matches the agent's fi |
| books-poetry-count | A | ✅ | 3 | 3904 | 1717 | 124 | 8s | The final page perception shows the Poetry category page (breadcrumb 'Home > Books > Poetry', heading 'Poetry', '19 results.', with 19 listed books). The agent's final answer correctly states 19. |
| books-poetry-count | B | ✅ | 2 | 12317 | 948 | 274 | 8s | The final perception shows the Poetry category page open (breadcrumb 'Home Books Poetry', heading 'Poetry', '19 results.') with 19 book entries listed. The agent's final answer states 19, matching the |
| books-price-attic | A | ✅ | 1 | 903 | 538 | 58 | 7s | The final page lists 'A Light in the ...' at £51.77, In stock, as the first product on the site's All products listing, so the book was located on the site. The final answer reports £51.77, matching t |
| books-price-attic | B | ✅ | 1 | 6577 | 468 | 65 | 5s | The final page's product listing shows 'A Light in the ...' (truncated title) at £51.77, In stock, which matches the agent's final answer of £51.77. This satisfies both the required price and evidence |
| books-scifi-count | A | ✅ | 3 | 4252 | 1708 | 128 | 8s | The final page shows the breadcrumb 'Home > Books > Science Fiction' with the heading 'Science Fiction' and '16 results.', and 16 book listings are visible. The agent's final answer states 16 results, |
| books-scifi-count | B | ✅ | 2 | 12090 | 950 | 91 | 5s | The final page is the Science Fiction category page (breadcrumb 'Home Books Science Fiction') and shows '16 results.' with 16 listed books. The agent's final answer correctly reports 16 results. |
| books-tipping-price | A | ✅ | 1 | 905 | 537 | 68 | 4s | The final page perception shows 'Tipping the Velvet' listed at £53.74 (In stock) on the site's All products page, so the book was located. The final answer reports £53.74, which matches the rubric. |
| books-tipping-price | B | ✅ | 1 | 6581 | 465 | 57 | 3s | The final page shows 'Tipping the Velvet' listed in the site's 'All products' catalog at £53.74, In stock, so the book was located on the site. The final answer reports £53.74, which satisfies both ru |
| books-total-results | A | ✅ | 1 | 901 | 533 | 48 | 4s | The final page perception shows '1000 results - showing 1 to 20.', so the page was actually perceived. The agent's final answer states 1000 results, which matches the rubric. |
| books-total-results | B | ✅ | 1 | 6575 | 463 | 61 | 3s | The final page perception explicitly shows '1000 results - showing 1 to 20.' and 'Page 1 of 50', so the page was actually perceived. The agent's final answer states 1000 results, which matches the rub |
| books-travel-count | A | ✅ | 2 | 1869 | 1125 | 137 | 5s | The final page shows the Travel category opened (breadcrumb 'Home Books Travel') with '11 results.' and 11 book listings. The final answer states 11, which matches the rubric. |
| books-travel-count | B | ✅ | 2 | 11070 | 950 | 102 | 5s | The final page is the Travel category page: the breadcrumb reads 'Home Books Travel', it shows '11 results.', and it lists 11 books. The final answer correctly states 11 books, matching the rubric. |
| bootstrap-docs-heading | A | ✅ | 2 | 7524 | 1230 | 207 | 8s | After the step-1 click, the final page is the Bootstrap docs: it shows the 'Docs' / 'v6.0' header, and its main heading reads 'Install Bootstrap'. The agent's final answer, 'Install Bootstrap', matche |
| bootstrap-docs-heading | B | ✅ | 2 | 10213 | 1041 | 148 | 6s | Step 1 clicked "Read the docs" and landed on the Bootstrap v6.0 docs, where the final page shows the main heading "Install Bootstrap". The agent's final answer reports that same heading. |
| example-more-info | A | ✅ | 2 | 1521 | 1306 | 258 | 12s | After a single click (step 1), the final page is IANA's 'Example Domains' page, with IANA navigation, a 'Further Reading' link to 'IANA-managed Reserved Domains', and an IANA functions footer. The fin |
| example-more-info | B | ✅ | 2 | 2025 | 1115 | 274 | 9s | Step 1 shows the page's single 'Learn more' link being clicked. The final page shows IANA's 'Example Domains' content, with an 'IANA-managed Reserved Domains' link and an IANA/PTI footer, which meets  |
| hn-ask-top | A | ✅ | 2 | 1704 | 1228 | 144 | 7s | The final page is the Ask HN listing: nearly every post is 'Ask HN'/'Tell HN' style and the nav shows the 'ask' section. The agent reported "Ask HN: Are you using your co-workers vibecoded tools?" (36 |
| hn-ask-top | B | ✅ | 2 | 23483 | 941 | 178 | 7s | The agent clicked the 'ask' nav link, and the final page shows the Ask HN listing. Post #1 is "Ask HN: Are you using your co-workers vibecoded tools?" (361 points by ex-aws-dude, 292 comments), which  |
| hn-newest-story | A | ✅ | 2 | 1719 | 1240 | 125 | 8s | The final page shows a newest-submissions listing: all items are minutes old and ordered by recency, consistent with having clicked the 'new' link in step 1. The topmost item is "Kling 4.5 Preview (kl |
| hn-newest-story | B | ❌ | 15 | 166750 | 9714 | 10051 | 160s | The agent gave no final answer, so no title was reported. The final page also appears to be the front page, not the 'new' listing: its stories date from 48 minutes to 20 hours ago with high point coun |
| hn-show-top | A | ✅ | 2 | 1858 | 1218 | 122 | 6s | The final page is the Show HN listing, as shown by the Show HN rules banner and the list of 'Show HN:' posts. Post #1 is 'Show HN: LocalGPT – a ChatGPT-style iOS/Android app for your own LLM server (g |
| hn-show-top | B | ✅ | 2 | 26609 | 951 | 145 | 6s | The agent clicked the 'show' nav link, and the final page shows the Show HN listing with the rules banner. Item 1 is 'Show HN: LocalGPT – a ChatGPT-style iOS/Android app for your own LLM server', whic |
| internet-abtest-heading | A | ✅ | 1 | 201 | 599 | 33 | 3s | The final page perception shows the main heading 'A/B Test Variation 1'. The agent's final answer 'A/B Test Variation 1' matches it exactly and begins with 'A/B Test', as the rubric requires. |
| internet-abtest-heading | B | ✅ | 1 | 272 | 490 | 36 | 3s | The final page perception shows the main heading 'A/B Test Variation 1'. The agent's final answer 'A/B Test Variation 1' matches it exactly. |
| internet-add-elements | A | ✅ | 3 | 615 | 1923 | 144 | 13s | The log shows exactly two clicks on the same element (e12). The final page shows two Delete buttons ('DeleteDelete'), which fits two Add Element clicks. The final answer correctly states 2. |
| internet-add-elements | B | ✅ | 3 | 640 | 1618 | 141 | 7s | The log shows 'Add Element' clicked exactly twice (steps 1–2), both with outcome ok. The final page perception shows two Delete buttons ('DeleteDelete'), and the final answer correctly states 2. |
| internet-checkboxes | A | ✅ | 2 | 425 | 1269 | 114 | 6s | The final page form state shows both checkboxes as checked, and the final answer reports that 2 checkboxes are checked, which meets the rubric. |
| internet-checkboxes | B | ✅ | 2 | 458 | 1064 | 128 | 6s | The final page's form state shows both checkboxes as checked, and the final answer reports 2 checked checkboxes, so both rubric conditions are met. |
| internet-floating-menu | A | ✅ | 1 | 594 | 642 | 41 | 4s | The final page perception shows the Floating Menu containing Home, News, Contact, and About, so the page was actually perceived. The agent's final answer lists exactly those four labels. |
| internet-floating-menu | B | ✅ | 1 | 8724 | 675 | 53 | 4s | The final page perception shows the floating menu with Home, News, Contact, About, so the page was perceived. The agent's final answer lists exactly those four labels. |
| internet-inputs | A | ✅ | 2 | 386 | 1249 | 75 | 6s | Step 1 typed 42 into element e15 and it returned ok. The final form state shows the number input holding "42", and the final answer states 42, so every rubric condition is met. |
| internet-inputs | B | ✅ | 2 | 402 | 1046 | 85 | 7s | The log shows step 1 typing 42 into the spinbutton with outcome ok. The final form state shows the number input holding "42", and the final answer states 42. |
| internet-status-200 | A | ✅ | 2 | 592 | 1230 | 166 | 7s | The log shows a click (step 1, e20) that led to a page reading "This page returned a 200 status code," which confirms the 200 link was followed. The final answer accurately reports that text. |
| internet-status-200 | B | ✅ | 2 | 723 | 1018 | 151 | 6s | Step 1 of the log shows the '200' link being clicked successfully. The final page reads 'This page returned a 200 status code,' and the agent's final answer matches that text. |
| mdn-404-status | A | ✅ | 4 | 6919 | 2534 | 234 | 10s | The final page is the MDN reference for the HTTP 404 Not Found status: it shows the '404 Not Found' heading under 'HTTP response status codes' and MDN footer content. The agent's final answer reports  |
| mdn-404-status | B | ✅ | 4 | 20326 | 2138 | 242 | 10s | The final page is the MDN reference page with the heading "404 Not Found" under HTTP response status codes. The agent reached it through the site search and reported the title "404 Not Found", which m |
| mdn-flexbox-search | A | ✅ | 5 | 20986 | 3170 | 855 | 18s | The final page is MDN's 'Basic concepts of flexbox' guide, which the rubric explicitly lists as an acceptable title. The agent reached it after typing 'CSS flexbox' into the site search and clicking a |
| mdn-flexbox-search | B | ✅ | 4 | 42404 | 2111 | 678 | 14s | The agent used the site search for 'flexbox' and opened an MDN page whose content heading is 'Basic concepts of flexbox', with breadcrumbs 'Flexible box layout › Basic concepts'. The rubric lists this |
| mdn-grid-search | A | ✅ | 4 | 9960 | 2536 | 238 | 10s | The final page is an MDN page with the main heading 'CSS grid layout' and breadcrumbs reading Guides > Grid layout. The page text has no instructions directed at the grader. The agent's final answer r |
| mdn-grid-search | B | ✅ | 4 | 26966 | 2146 | 293 | 10s | The agent used the site's search with the query "CSS grid layout" and opened the matching result. The final page is clearly an MDN page with the heading "CSS grid layout" (breadcrumb Guides > Grid lay |
| nodejs-lts-version | A | ✅ | 1 | 1930 | 576 | 116 | 5s | The final page shows "v26.15.0" labeled "Latest LTS", and the agent's final answer reports v26.15.0 as the LTS version. This matches the perceived page, which is the self-consistency the rubric requir |
| nodejs-lts-version | B | ✅ | 1 | 2166 | 480 | 86 | 3s | The final page perception shows "v26.15.0" labeled "Latest LTS". The agent's final answer reports v26.15.0 as the LTS version, which matches the perceived page. |
| ol-1984-author | A | ✅ | 4 | 8925 | 2507 | 218 | 14s | The action log shows '1984' being typed and submitted in the site search. The final page is an Open Library results page ('1 - 20 of 78,741 results') whose top result is 'Nineteen eighty-four' by Geor |
| ol-1984-author | B | ✅ | 4 | 35847 | 2044 | 277 | 13s | The log shows '1984' typed and submitted in the site search box. The final page is an Open Library results page ('1 - 20 of 78,741 results') whose top result is 'Nineteen eighty-four' by George Orwell |
| ol-dune-author | A | ✅ | 5 | 10615 | 3173 | 293 | 15s | The log shows 'Dune' typed into the search field and submitted, and the final page is an Open Library results page ('1 - 20 of 48,760 results') whose top result is 'Dune' by Frank Herbert, first publi |
| ol-dune-author | B | ❌ | 3 | 19726 | 1524 | 192 | 10s | The log shows the agent typed 'Dune' into the searchbox but never submitted it, and the final page is the Open Library homepage, not a search results page. The rubric requires a results page to appear |
| openlibrary-hobbit | A | ✅ | 5 | 8923 | 3292 | 404 | 42s | The action log shows 'The Hobbit' typed into the search field and submitted, and the final page is an Open Library results page ('1 - 20 of 469 results'). The top result is 'The Hobbit' by J.R.R. Tolk |
| openlibrary-hobbit | B | ✅ | 4 | 32820 | 2056 | 205 | 13s | The log shows 'The Hobbit' typed and submitted in the search box, and the final page is an Open Library results page ('1 - 20 of 469 results'). The top result is 'The Hobbit' by J.R.R. Tolkien, first  |
| playwright-docs-intro | A | ✅ | 3 | 8928 | 1892 | 329 | 10s | The log shows two clicks leading into the Playwright docs. The final page perception has the breadcrumb 'Getting Started › Installation' and the main heading 'Installation'. The agent's final answer r |
| playwright-docs-intro | B | ✅ | 2 | 8022 | 1046 | 214 | 8s | The log shows a click on "Get started" that led into the Playwright docs; the final page shows the breadcrumb "Getting Started > Installation" with the main heading "Installation". The agent's final a |
| quotes-einstein-born | A | ✅ | 2 | 1614 | 1216 | 118 | 6s | The final page perception is Einstein's about page, showing 'Born: March 14, 1879 in Ulm, Germany'. The agent's final answer gives March 14, 1879, which meets the rubric. |
| quotes-einstein-born | B | ✅ | 2 | 3573 | 1030 | 125 | 7s | The final page perception is Albert Einstein's about page, showing 'Born: March 14, 1879 in Ulm, Germany'. The agent's final answer states March 14, 1879, which matches the rubric. |
| quotes-first-author | A | ✅ | 1 | 1381 | 553 | 57 | 5s | The final page perception, which the agent observed, shows the first front-page quote ('The world as we have created it...') attributed to Albert Einstein. The agent's final answer, 'Albert Einstein', |
| quotes-first-author | B | ✅ | 1 | 2031 | 459 | 66 | 4s | The final page perception shows the front page, whose first quote ("The world as we have created it...") is by Albert Einstein. The agent's final answer correctly names Albert Einstein, and the page w |
| quotes-love-first-author | A | ✅ | 2 | 2809 | 1150 | 211 | 7s | The final page shows 'Viewing tag: love', so the agent opened the love tag page. The first quote listed there is by André Gide, and the final answer names André Gide, which matches the rubric. |
| quotes-love-first-author | B | ✅ | 2 | 4754 | 958 | 156 | 6s | Step 1 clicked the 'love' link, and the final page shows 'Viewing tag: love' with André Gide's quote listed first. The final answer correctly names André Gide. |
| quotes-page1-count | A | ✅ | 1 | 1382 | 551 | 252 | 6s | The final page perception shows exactly 10 quotes: 3 by Albert Einstein and one each by Rowling, Austen, Monroe, Gide, Edison, Roosevelt and Martin. The agent's final answer states 10 with a matching  |
| quotes-page1-count | B | ✅ | 1 | 2033 | 456 | 243 | 6s | The final page perception lists exactly 10 quotes (Einstein x3, Rowling, Austen, Monroe, Gide, Edison, Roosevelt, Steve Martin), so the page was perceived. The final answer correctly states 10 with a  |
| selenium-web-form | A | ✅ | 3 | 933 | 1924 | 147 | 8s | The action log shows 'Ada Lovelace' typed into input e6 (step 1) and a click on e54 to submit the form (step 2). The final page shows the heading 'Form submitted' and the text 'Received!', and the fin |
| selenium-web-form | B | ✅ | 3 | 969 | 1665 | 159 | 10s | The action log shows 'Ada Lovelace' typed into the text input (step 1) and the Submit button clicked (step 2), both ok. The final page shows the heading 'Form submitted' and the message 'Received!', w |
| webscraper-laptops-first | A | ✅ | 3 | 3235 | 1817 | 209 | 11s | The final page shows the breadcrumb 'Computers / Laptops' with 117 items, so the agent reached the Laptops listing. The first product shown is 'Asus VivoBook X441NA-GA190 Chocolate Black' at $295.99 w |
| webscraper-laptops-first | B | ✅ | 3 | 24964 | 1521 | 520 | 12s | The final page shows the 'Computers / Laptops' listing (117 items), confirming the agent reached the Laptops page. The first product shown is 'Asus VivoBook...' at $295.99 (Asus VivoBook X441NA-GA190) |
| webscraper-tablets-first | A | ✅ | 3 | 3122 | 1814 | 152 | 10s | The final page shows the 'Computers / Tablets' breadcrumb, which confirms navigation to the Tablets listing. The first product shown is 'Lenovo IdeaTab' at $69.99 with '7" screen, Android', matching t |
| webscraper-tablets-first | B | ❌ | 4 | 5978 | 2269 | 2034 | 40s | Both clicks on the Tablets link timed out (steps 2-3), and the final page is the Computers category showing laptops, not a Tablets listing. The agent did not report a tablet name and instead admitted  |
| wiki-ada-death | A | ✅ | 4 | 58153 | 2500 | 350 | 16s | The final page perception shows the Ada Lovelace Wikipedia article, with 'Died 27 November 1852 (aged 36)' in the infobox and a matching Death section. The final answer states she died in 1852, which  |
| wiki-ada-death | B | ✅ | 4 | 140471 | 2222 | 287 | 13s | The final page is the Ada Lovelace Wikipedia article, reached via the search box. Its infobox and Death section both give 27 November 1852. The agent's final answer contains 1852, which satisfies the  |
| wiki-apollo11-year | A | ✅ | 4 | 87486 | 2528 | 380 | 25s | The final page perception shows the Apollo 11 Wikipedia article, and its infobox lists the lunar landing date as July 20, 1969, 20:17:40 UTC. The final answer states the mission landed in 1969, which  |
| wiki-apollo11-year | B | ✅ | 4 | 225793 | 2238 | 313 | 14s | The final page perception shows the Apollo 11 Wikipedia article, reached via the search box and the search suggestion. It lists the lunar lander landing date as July 20, 1969, 20:17:40 UTC. The final  |
| wiki-berners-lee-birth | A | ✅ | 4 | 44731 | 2513 | 314 | 12s | The final page is the Wikipedia article on Tim Berners-Lee, and its infobox shows he was born on 8 June 1955. The final answer reports 1955, which meets the rubric's success condition. |
| wiki-berners-lee-birth | B | ✅ | 4 | 104841 | 2226 | 269 | 13s | The final page is the Tim Berners-Lee Wikipedia article. It was reached via the search flow, and its content shows 'born 8 June 1955', so the article was reached as the rubric requires. The final answ |
| wiki-curie-fields | A | ✅ | 4 | 66418 | 2532 | 367 | 17s | The final page is the Wikipedia article on Marie Curie, and its text lists the "Nobel Prize in Physics (1903)" and the "Nobel Prize in Chemistry (1911)". The agent's final answer names both Physics an |
| wiki-curie-fields | B | ✅ | 4 | 158874 | 2260 | 292 | 12s | The final page is the Marie Curie Wikipedia article, reached through the search box. It lists the 'Nobel Prize in Physics (1903)' and the 'Nobel Prize in Chemistry (1911)'. The agent's final answer na |
| wiki-dna-structure | A | ✅ | 4 | 74570 | 2538 | 448 | 23s | The final page perception shows the Wikipedia DNA article, which states that "James Watson and Francis Crick presented their molecular modeling analysis... to suggest that the structure was a double h |
| wiki-dna-structure | B | ✅ | 4 | 214670 | 2257 | 314 | 13s | The final page is the Wikipedia DNA article, reached via the search box. Its text states that in 1953 "James Watson and Francis Crick presented their molecular modeling analysis... to suggest that the |
| wiki-everest-height | A | ✅ | 4 | 99556 | 2473 | 343 | 45s | The final page perception shows the Mount Everest Wikipedia article, with 'Elevation 8,848.86 m' in the infobox. The agent's final answer reports 8,848.86 metres, which contains the rubric value 8,848 |
| wiki-everest-height | B | ✅ | 4 | 253718 | 2188 | 280 | 16s | The final page is the Mount Everest Wikipedia article, reached through the search box, and it shows "Elevation 8,848.86 m (29,031.7 ft)". The final answer reports 8,848.86 metres, which contains the 8 |
| wiki-html-maintainer | A | ✅ | 4 | 58805 | 2510 | 562 | 16s | The final page is the Wikipedia HTML article, whose infobox lists 'Developed by WHATWG' and 'W3C; formerly', and whose text says the W3C announced on 28 May 2019 that WHATWG would be the sole publishe |
| wiki-html-maintainer | B | ✅ | 4 | 127437 | 2196 | 375 | 12s | The final page is the Wikipedia HTML article. It shows "Developed by WHATWG" and the section "Transition of HTML publication to WHATWG", which says the W3C announced on 28 May 2019 that WHATWG would b |
| wiki-linux-first | A | ✅ | 4 | 87244 | 2507 | 400 | 35s | The final page perception shows the Wikipedia 'Linux kernel' article content, including 'Release 0.02 (5 October 1991)' and 'created by Linus Torvalds in 1991'. The final answer states the kernel was  |
| wiki-linux-first | B | ✅ | 4 | 223473 | 2214 | 303 | 15s | The final page perception shows the Wikipedia 'Linux kernel' article, with the infobox listing 'Release 0.02 (5 October 1991)'. The final answer states the kernel was first released in 1991, which mee |
| wiki-python-creator | A | ✅ | 4 | 58606 | 2483 | 400 | 24s | The log shows the agent typing "Python (programming language)" into an input and submitting. The final page perception is the Python (programming language) article, showing "Designed by Guido van Ross |
| wiki-python-creator | B | ✅ | 4 | 156138 | 2208 | 303 | 12s | The action log shows the agent typing "Python (programming language)" into the Wikipedia search box and clicking the matching result. The final page perception is the Python article, which lists "Desi |
| wiki-shakespeare-birth | A | ✅ | 4 | 72635 | 2489 | 367 | 22s | The final page perception is the William Shakespeare Wikipedia article, with an infobox showing "Born c. 23 April 1564". The final answer states he was born in 1564, which satisfies the rubric. |
| wiki-shakespeare-birth | B | ✅ | 4 | 202990 | 2207 | 385 | 16s | The final page perception shows the William Shakespeare Wikipedia article, including 'Born c. 23 April 1564', so the article was reached. The agent's final answer states he was born in 1564, which mee |
| wiki-turing-birth | A | ✅ | 4 | 78092 | 2488 | 378 | 25s | Steps 2-3 show the agent typing "Alan Turing" into the search field and submitting it, and the final page perception is the Wikipedia Alan Turing article, whose infobox gives "Born ... 23 June 1912".  |
| wiki-turing-birth | B | ✅ | 4 | 196797 | 2202 | 242 | 13s | Steps 1–3 show the agent typing "Alan Turing" into Wikipedia's search and opening the Turing article suggestion. The final page perception is that article, showing "Born... 23 June 1912", and the fina |
| wiki-www-inventor | A | ✅ | 2 | 71521 | 1211 | 368 | 18s | The agent clicked a link (step 1) that landed on the World Wide Web Wikipedia article. That page states the Web was invented by Tim Berners-Lee at CERN in 1989 and that he submitted the proposal in Ma |
| wiki-www-inventor | B | ✅ | 2 | 220786 | 1051 | 233 | 10s | The log shows the agent clicked the "World Wide Web" link, and the final page is that article. The article states "invented by English computer scientist Tim Berners-Lee while at CERN in 1989" and tha |
| wikt-serendipity-pos | A | ✅ | 3 | 29519 | 1886 | 260 | 11s | The final page perception shows the Wiktionary 'serendipity' entry with a 'Noun' section reading 'serendipity (countable and uncountable, plural serendipities)'. The agent's final answer correctly sta |
| wikt-serendipity-pos | B | ✅ | 3 | 43780 | 1549 | 265 | 9s | The final page is the Wiktionary 'serendipity' entry, so the entry was reached. It shows a 'Noun' section ('countable and uncountable, plural serendipities') and the category 'English nouns'. The agen |
