# Diff replay — what get_ui_diff would save on the task sweep

- date: 2026-12-17 · sweep replayed: `claude-opus-5-5-r2` (Arm A, recorded actions re-run live, no model)
- tasks replayed: 50; stopped early (target not found live): 2
- perceptions after an action: 84 — navigation (diff resets to a full snapshot): 40, same-page: 44
- tokenizer o200k_base; a reset diff is charged as the full re-read it is

## Tokens

| Accounting | Full snapshot every step | `get_ui_diff` | Saving |
|---|---:|---:|---:|
| new tokens per step (context keeps earlier results) | 667272 | 555116 | **16.8%** |
| latest-only (task-bench: baseline + diffs since resent each call) | 667272 | 727622 | **-9.0%** |
| new tokens, server sends min(diff, full) | 667272 | 544046 | **18.5%** |
| same-page steps only, new tokens | 145973 | 33817 | 76.8% |

Median per-task saving (new tokens): 0.0%. Same-page diffs larger than the full snapshot: 15 of 44.

Caveat: `computeDiff` does not emit parent `ch` deltas, so a diff omits where added nodes sit. A diff that carried placement would cost more than measured here.

## Can a diff-only agent act on what it holds?

Of 43 replayed targets after the first perception, the id a diff-only agent would hold matched the live id 39 times.
1 times the held id named a DIFFERENT element in the current snapshot (`act` would accept it and hit the wrong element); 1 times it no longer existed (`act` refuses it); 2 untraceable by this check.

## Per task

| Task | Steps (nav / same-page) | Full | Diff | Id checks | Stopped |
|---|---|---:|---:|---|---|
| example-more-info | 1 / 0 | 149 | 149 |  |  |
| hn-newest-story | 1 / 0 | 1191 | 1191 |  |  |
| wiki-turing-birth | 1 / 2 | 53190 | 42919 | ✓; ✓ |  |
| books-price-attic | 0 / 0 | 684 | 684 |  |  |
| books-travel-count | 1 / 0 | 1380 | 1380 |  |  |
| openlibrary-hobbit | 1 / 3 | 3103 | 4694 | ✓; ✓; ✗ untraceable by this check (changed in place, or not in any diff) |  |
| selenium-web-form | 1 / 1 | 642 | 374 | ✗ held id now names a DIFFERENT element |  |
| internet-add-elements | 0 / 2 | 408 | 222 | ✓ |  |
| mdn-flexbox-search | 2 / 2 | 15228 | 16173 | ✓; ✓; ✓ |  |
| wiki-www-inventor | 1 / 0 | 49755 | 49755 |  |  |
| books-poetry-count | 1 / 1 | 3122 | 3819 | ✓ |  |
| books-mystery-count | 1 / 0 | 1392 | 1392 |  |  |
| books-history-count | 1 / 1 | 3193 | 3890 | ✓ |  |
| books-scifi-count | 1 / 1 | 3166 | 3863 | ✓ |  |
| books-attic-stock | 1 / 0 | 1084 | 1084 |  |  |
| books-attic-upc | 1 / 0 | 1084 | 1084 |  |  |
| books-total-results | 0 / 0 | 684 | 684 |  |  |
| books-page2-first | 1 / 0 | 1427 | 1427 |  |  |
| books-tipping-price | 0 / 0 | 684 | 684 |  |  |
| quotes-first-author | 0 / 0 | 1001 | 1001 |  |  |
| quotes-page1-count | 0 / 0 | 1001 | 1001 |  |  |
| quotes-love-first-author | 1 / 0 | 2039 | 2039 |  |  |
| quotes-einstein-born | 1 / 0 | 1153 | 1153 |  |  |
| internet-checkboxes | 0 / 1 | 281 | 159 |  |  |
| internet-inputs | 0 / 1 | 259 | 163 |  |  |
| internet-status-200 | 1 / 0 | 404 | 404 |  |  |
| internet-floating-menu | 0 / 0 | 374 | 374 |  |  |
| internet-abtest-heading | 0 / 0 | 134 | 134 |  |  |
| wiki-python-creator | 1 / 2 | 39858 | 29096 | ✓; ✓ |  |
| wiki-everest-height | 1 / 2 | 60531 | 50218 | ✓; ✓ |  |
| wiki-curie-fields | 1 / 2 | 41770 | 31499 | ✓; ✓ |  |
| wiki-ada-death | 1 / 2 | 36065 | 25589 | ✓; ✓ |  |
| wiki-linux-first | 1 / 2 | 59272 | 49002 | ✓; ✓ |  |
| wiki-apollo11-year | 1 / 2 | 55449 | 45163 | ✓; ✓ |  |
| wiki-html-maintainer | 1 / 2 | 38867 | 28577 | ✓; ✓ |  |
| wiki-berners-lee-birth | 1 / 2 | 34858 | 24094 | ✓; ✓ |  |
| wiki-shakespeare-birth | 1 / 2 | 49138 | 38836 | ✓; ✓ |  |
| hn-ask-top | 1 / 0 | 1175 | 1175 |  |  |
| hn-show-top | 1 / 0 | 1264 | 1264 |  |  |
| ol-dune-author | 0 / 2 | 4337 | 6406 | ✓ | step 3: "btn "See results"" not on the live page |
| ol-1984-author | 1 / 2 | 6812 | 8875 | ✓; ✗ untraceable by this check (changed in place, or not in any diff) |  |
| mdn-grid-search | 1 / 2 | 6712 | 7918 | ✓; ✓ |  |
| mdn-404-status | 1 / 2 | 4545 | 5510 | ✓; ✓ |  |
| wikt-serendipity-pos | 1 / 1 | 16391 | 8271 | ✗ held id no longer exists |  |
| playwright-docs-intro | 0 / 0 | 50 | 50 |  | step 1: "btn "Toggle navigation bar"" not on the live page |
| nodejs-lts-version | 0 / 0 | 1348 | 1348 |  |  |
| webscraper-laptops-first | 2 / 0 | 2296 | 2296 | ✓ |  |
| webscraper-tablets-first | 2 / 0 | 2296 | 2296 | ✓ |  |
| bootstrap-docs-heading | 1 / 0 | 5099 | 5099 |  |  |
| wiki-dna-structure | 1 / 2 | 50927 | 40638 | ✓; ✓ |  |
