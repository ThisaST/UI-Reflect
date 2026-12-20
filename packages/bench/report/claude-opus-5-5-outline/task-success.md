# Task-success benchmark (Phase 4b)

- date: 2026-12-17
- agent model: `claude-opus-5-5` · judge model: `claude-opus-5-5`
- max steps/task: 15
- provider: Anthropic Messages API (metered; effort=medium; adaptive thinking; no refusal fallback, so one model per arm). Perception tokens are the o200k-proportional share of Claude's billed input
- tasks: hand-curated Online-Mind2Web-STYLE login-free set (the official OM2W task list is auth-gated on HuggingFace); documented deviation
- sweep ran in several parts: task-bench aborts without recording the episode on quota or budget exhaustion or a lost browser/API connection, and is resumed with --offset; this report is assembled from the merged transcripts
- Arm A ran in full-snapshot-per-step mode; get_ui_diff would reduce Arm A further and is unexercised here
- Arm A text mode: OUTLINE — long prose held back behind ` +<n>c #id`; the agent can `read <id>` (describe_element) and the read text is counted as perception tokens
- Arm C (raw AXTree) excluded from task runs — it is the token-table strawman; the gate is A vs B

## Arm summary

| Arm | Success (95% Wilson) | Median perception tok/task | Median total input tok/task | Median output tok/task | Median steps | USD |
|---|---|---:|---:|---:|---:|---:|
| A — UI-Reflect IR (ours) | 50/50 (100%, 95% CI 93%–100%) | 3345 | 5486 | 215 | 3 | 4.73 |

## Per-task results

| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |
|---|---|---|---:|---:|---:|---:|---:|---|
| books-attic-stock | A | ✅ | 2 | 1461 | 1375 | 119 | 5s | The final page is the product page for 'A Light in the Attic', with the breadcrumb Home > Books > Poetry > A Light in the Attic and the text 'In stock (22 available)'. The agent's final answer correct |
| books-attic-upc | A | ✅ | 2 | 1461 | 1383 | 88 | 7s | The final page is the 'A Light in the Attic' product page, and its Product Information table shows UPC a897fe39b1053632. The agent's final answer reports that exact UPC string. |
| books-history-count | A | ✅ | 3 | 4261 | 2043 | 121 | 7s | The final page is the History category, shown by the 'Home > Books > History' breadcrumb and the 'History' heading, and it displays '18 results.' with 18 listed books. The final answer correctly state |
| books-mystery-count | A | ✅ | 2 | 1849 | 1346 | 101 | 5s | The final page is the Mystery category (breadcrumb 'Home > Books > Mystery') and it shows '32 results - showing 1 to 20.' The agent's final answer correctly states 32 results. |
| books-page2-first | A | ✅ | 2 | 1889 | 1335 | 136 | 6s | After the click in step 1, the final page shows 'Page 2 of 50' and 'showing 21 to 40'. The first book listed is 'In Her Wake' (£12.84). The final answer correctly names In Her Wake, as the rubric requ |
| books-poetry-count | A | ✅ | 3 | 3888 | 2063 | 111 | 8s | The final page perception shows the Poetry category page (breadcrumb 'Home > Books > Poetry', '19 results.', with 19 book listings visible). The final answer states 19, which matches the rubric. |
| books-price-attic | A | ✅ | 1 | 899 | 652 | 86 | 8s | The final page listing shows 'A Light in the ...' at £51.77, In stock, as the first product, so the book was located on the site. The final answer correctly reports the price as £51.77. |
| books-scifi-count | A | ✅ | 3 | 4236 | 2054 | 130 | 7s | The final page breadcrumb reads 'Home Books Science Fiction', and the page shows 'Science Fiction' with '16 results.' along with 16 sci-fi book listings. The agent's final answer states 16 results, ma |
| books-tipping-price | A | ✅ | 1 | 901 | 651 | 59 | 4s | The final page perception, which is the 'All products' listing on Books to Scrape, shows 'Tipping the Velvet' at £53.74, In stock. The final answer reports this same price, so it satisfies both the pr |
| books-total-results | A | ✅ | 1 | 897 | 647 | 64 | 4s | The final page perception shows '1000 results - showing 1 to 20.' and 'Page 1 of 50', so the page was actually perceived. The agent's final answer correctly states 1000 results. |
| books-travel-count | A | ✅ | 2 | 1858 | 1356 | 104 | 5s | The final page is the Travel category: the breadcrumb reads 'Home > Books > Travel' and the page shows '11 results.' with 11 book listings. The final answer correctly states 11 books. |
| bootstrap-docs-heading | A | ✅ | 2 | 6245 | 1462 | 203 | 9s | After the step 1 click, the final page perception is a Bootstrap Docs page (v6.0 docs nav, 'Getting started' section). Its main heading is 'Install Bootstrap', which matches the agent's final answer. |
| example-more-info | A | ✅ | 2 | 1503 | 1544 | 313 | 14s | Step 1 clicked the link and the final page shows IANA's 'Example Domains' page, including 'IANA-managed Reserved Domains' and IANA footer text, which meets the rubric's reached-page criterion. The fin |
| hn-ask-top | A | ✅ | 2 | 1709 | 1466 | 227 | 10s | The final page lists text-only posts, mostly 'Ask HN' and 'Tell HN' with no external domains, which is consistent with the Ask HN listing the agent reached by clicking a nav link. The reported title,  |
| hn-newest-story | A | ✅ | 2 | 1721 | 1483 | 119 | 8s | The final page is the newest-submissions listing: every story has 1–4 points and the items run in strict recency order, from "0 minutes ago" down to "58 minutes ago". The agent's reported title, "Focu |
| hn-show-top | A | ✅ | 2 | 1830 | 1458 | 140 | 6s | The final page is the Show HN listing, with the 'Please read the Show HN rules' banner and all entries prefixed 'Show HN:'. Its #1 entry is 'Show HN: I'm 80 and built a wisdom playground with AI (wisd |
| internet-abtest-heading | A | ✅ | 1 | 193 | 714 | 30 | 3s | The final page perception shows the main heading 'A/B Test Control', and the agent's final answer 'A/B Test Control' matches it exactly. |
| internet-add-elements | A | ✅ | 3 | 600 | 2268 | 132 | 11s | The log shows e12 was clicked exactly twice, both returning ok. The final page perception shows two Delete buttons ('DeleteDelete'), and the final answer correctly states 2. The log does not label e12 |
| internet-checkboxes | A | ✅ | 2 | 415 | 1499 | 97 | 6s | The final page form state lists both checkboxes as checked. The final answer reports 2 checkboxes checked, which satisfies both rubric conditions. |
| internet-floating-menu | A | ✅ | 1 | 276 | 703 | 41 | 4s | The final page perception shows the Floating Menu with Home, News, Contact, About, so the agent did perceive the page. The agent's final answer lists exactly these four labels. |
| internet-inputs | A | ✅ | 2 | 377 | 1478 | 80 | 5s | Step 1 typed 42 into element e15 and returned ok. The final page form state shows the number input holding "42", and the final answer correctly reports 42. |
| internet-status-200 | A | ✅ | 2 | 581 | 1461 | 178 | 7s | Step 1 clicked e20, and the final page reads "This page returned a 200 status code.", which confirms the 200 link was the one followed. The final answer accurately reports that text. |
| mdn-404-status | A | ✅ | 5 | 8711 | 3742 | 277 | 14s | The final page is clearly the MDN reference page for the HTTP 404 status: it shows the main heading "404 Not Found" under "HTTP response status codes" with MDN branding. The final answer gives the tit |
| mdn-flexbox-search | A | ✅ | 4 | 12677 | 2975 | 436 | 13s | The final page is the MDN article 'Basic concepts of flexbox': its H1 heading, the 'Flexible box layout' breadcrumb, and the MDN footer all confirm this. The agent's final answer reports the title as  |
| mdn-grid-search | A | ✅ | 4 | 9418 | 3010 | 263 | 17s | The final page is clearly an MDN page (MDN footer, Mozilla contributors notice) with the main heading "CSS grid layout". The action log shows the agent typed "CSS grid layout" into a search field and  |
| nodejs-lts-version | A | ✅ | 1 | 1498 | 706 | 86 | 5s | The final page perception shows "v26.15.0" labelled "Latest LTS". The agent's final answer reports v26.15.0 as the LTS version, so it matches the perceived page as the rubric requires. |
| ol-1984-author | A | ✅ | 4 | 8213 | 2976 | 258 | 37s | The action log shows a search for '1984' being typed and submitted, and the final page is an Open Library results page ('1 - 20 of 78,752 results'). The top result is 'Nineteen eighty-four' by George  |
| ol-dune-author | A | ✅ | 4 | 9225 | 2968 | 276 | 18s | The log shows 'Dune' typed and submitted in the search box, and the final page is an Open Library results page ('1 - 20 of 48,991 results'). Its top result is 'Dune' by Frank Herbert, which matches th |
| openlibrary-hobbit | A | ✅ | 4 | 8658 | 3001 | 310 | 16s | The action log shows a search for 'The Hobbit' typed and submitted, and the final page is an Open Library results page ("1 - 20 of 469 results"). The top result is "The Hobbit by J.R.R. Tolkien", whic |
| playwright-docs-intro | A | ✅ | 3 | 8085 | 2241 | 285 | 16s | The final page is the Playwright docs landing page, with the breadcrumb 'Getting Started > Installation' and the main heading 'Installation'. This shows the clicks led into the docs, and the agent's a |
| quotes-einstein-born | A | ✅ | 2 | 1222 | 1442 | 275 | 8s | The final page perception is Albert Einstein's about page, which shows 'Born: March 14, 1879 in Ulm, Germany'. That confirms the page was opened. The final answer states March 14, 1879, matching the r |
| quotes-first-author | A | ✅ | 2 | 2403 | 1381 | 131 | 7s | The final page perception shows the first quote ("The world as we have created it...") attributed to Albert Einstein. The agent's final answer correctly names Albert Einstein, and the page was actuall |
| quotes-love-first-author | A | ✅ | 3 | 3483 | 2111 | 322 | 9s | The final page shows 'Viewing tag: love', which confirms the love tag page was opened. The first quote listed there is by André Gide, and the agent's final answer names André Gide. |
| quotes-page1-count | A | ✅ | 1 | 995 | 662 | 124 | 5s | The final page perception lists exactly 10 quotes (Einstein, Rowling, Einstein, Austen, Monroe, Einstein, Gide, Edison, Roosevelt, Steve Martin). The final answer states 10, which matches the rubric. |
| selenium-web-form | A | ✅ | 3 | 919 | 2268 | 129 | 9s | The action log shows 'Ada Lovelace' typed into input e6 (step 1) and the form submitted via a click on e54 (step 2). The final page shows the heading 'Form submitted' and the message 'Received!', and  |
| webscraper-laptops-first | A | ✅ | 3 | 3206 | 2172 | 277 | 15s | The final page shows the breadcrumb 'Computers / Laptops' with 117 items, which indicates the two clicks led to the Laptops listing. The first product shown is the Asus VivoBook X441NA-GA190 at $295.9 |
| webscraper-tablets-first | A | ✅ | 3 | 3092 | 2170 | 161 | 9s | The final page shows the breadcrumb 'Computers / Tablets' with 21 items, which confirms the agent reached the Tablets listing. The first product shown is 'Lenovo IdeaTab' at $69.99 with a 7" screen an |
| wiki-ada-death | A | ✅ | 4 | 49246 | 3001 | 369 | 21s | The final page perception is the Ada Lovelace Wikipedia article, which shows 'Died 27 November 1852', so the article was reached. The final answer, 'Ada Lovelace died in 1852', contains 1852 as the ru |
| wiki-apollo11-year | A | ✅ | 4 | 68696 | 3020 | 380 | 6051s | The final page perception shows the Apollo 11 Wikipedia article (title 'Apollo 11 - Wikipedia', with a note reading 'This article is about the 1969 crewed lunar mission'), so the article was reached.  |
| wiki-berners-lee-birth | A | ✅ | 4 | 47011 | 3010 | 303 | 16s | The final page is the Wikipedia article on Tim Berners-Lee, whose infobox and lead give his birth as 8 June 1955. The agent's final answer correctly reports 1955. |
| wiki-curie-fields | A | ✅ | 4 | 56353 | 3031 | 304 | 25s | The final page perception shows the Marie Curie Wikipedia article, which lists the 1903 Nobel Prize in Physics and the 1911 Nobel Prize in Chemistry. The agent's final answer names both Physics and Ch |
| wiki-dna-structure | A | ✅ | 5 | 91696 | 3823 | 672 | 89s | The final page perception shows the Wikipedia DNA article, which states that "James Watson and Francis Crick presented their molecular modeling analysis... to suggest that the structure was a double h |
| wiki-everest-height | A | ✅ | 5 | 113788 | 3777 | 566 | 131s | The final perception shows the Mount Everest Wikipedia article with 'Elevation 8,848.86 m (29,031.7 ft)', so the article was reached. The final answer reports 8,848.86 metres, which contains 8,848 and |
| wiki-html-maintainer | A | ✅ | 5 | 91713 | 3795 | 663 | 74s | The final perception shows the Wikipedia HTML article, whose infobox reads "Developed by WHATWG, W3C (formerly)" and which notes that on 28 May 2019 the W3C announced WHATWG would be the sole publishe |
| wiki-linux-first | A | ✅ | 5 | 98367 | 3781 | 701 | 74s | The final page perception shows the Wikipedia "Linux kernel" article, whose infobox lists "Release 0.02 (5 October 1991)" and whose History section says the kernel was created in 1991. The final answe |
| wiki-python-creator | A | ✅ | 4 | 50011 | 2987 | 404 | 28s | The log shows the agent typing 'Python (programming language)' into a field and submitting it, and the final page perception is the Wikipedia Python article ('Designed by Guido van Rossum'). The final |
| wiki-shakespeare-birth | A | ✅ | 4 | 59343 | 2987 | 347 | 34s | The final page perception is the William Shakespeare Wikipedia article, whose infobox shows "Born c. 23 April 1564". The agent's final answer states he was born in 1564, which satisfies the rubric. |
| wiki-turing-birth | A | ✅ | 4 | 65791 | 2993 | 338 | 30s | The log shows 'Alan Turing' typed into a field (step 2) and submitted (step 3), and the final page perception is the Wikipedia 'Alan Turing' article, which lists 'Born ... 23 June 1912'. The final ans |
| wiki-www-inventor | A | ✅ | 3 | 76663 | 2190 | 468 | 34s | Step 1 clicked a link that led to the World Wide Web Wikipedia article, as shown in the final page perception. That page states the Web was invented by Tim Berners-Lee at CERN in 1989, and that he sub |
| wikt-serendipity-pos | A | ✅ | 3 | 28390 | 2267 | 254 | 14s | The final page shows the 'serendipity' entry with a 'Noun' heading: 'serendipity (countable and uncountable, plural serendipities)'. The agent's final answer correctly states that it is a noun. |
