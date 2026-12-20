# Diff replay — what get_ui_diff would save on the task sweep

- date: 2026-12-18 · sweep replayed: `claude-opus-5-5-r2` (Arm A, recorded actions re-run live, no model)
- tasks replayed: 50; stopped early (target not found live): 2; start pages reloaded because another site was still up: 0
- perceptions after an action: 85 — navigation (diff resets to a full snapshot): 39, same-page: 46
- tokenizer o200k_base; a reset diff is charged as the full re-read it is

## Tokens

| Accounting | Full snapshot every step | `get_ui_diff` | Saving |
|---|---:|---:|---:|
| new tokens per step (context keeps earlier results) | 578661 | 471683 | **18.5%** |
| latest-only (task-bench: baseline + diffs since resent each call) | 578661 | 660835 | **-14.2%** |
| new tokens, server sends min(diff, full) | 578661 | 453798 | **21.6%** |
| same-page steps only, new tokens | 152703 | 45725 | 70.1% |

Median per-task saving (new tokens): 0.0%. Same-page diffs larger than the full snapshot: 16 of 46.

Diffs carry placement: a parent whose children changed sends its new child list.

## Can a diff-only agent act on what it holds?

- Applying the diff reproduced the live page exactly, ids included: 46 of 46 same-page steps.
- Ids seen earlier and still present, checked against Chrome's own node ids: 16132 on the same DOM node, **0 on a different one**.
- Ids that disappeared in a same-page step (`act` refuses them): 2154.

## Per task

| Task | Steps (nav / same-page) | Full | Diff | Rebuilt | Ids moved | Stopped |
|---|---|---:|---:|---:|---:|---|
| example-more-info | 1 / 0 | 1028 | 1028 | 0/0 | 0 |  |
| hn-newest-story | 1 / 0 | 1188 | 1188 | 0/0 | 0 |  |
| wiki-turing-birth | 1 / 2 | 53660 | 43358 | 2/2 | 0 |  |
| books-price-attic | 0 / 0 | 684 | 684 | 0/0 | 0 |  |
| books-travel-count | 1 / 0 | 1380 | 1380 | 0/0 | 0 |  |
| openlibrary-hobbit | 1 / 3 | 4517 | 6489 | 3/3 | 0 |  |
| selenium-web-form | 1 / 1 | 642 | 381 | 1/1 | 0 |  |
| internet-add-elements | 0 / 2 | 408 | 246 | 2/2 | 0 |  |
| mdn-flexbox-search | 2 / 2 | 15599 | 16701 | 2/2 | 0 |  |
| wiki-www-inventor | 1 / 0 | 49994 | 49994 | 0/0 | 0 |  |
| books-poetry-count | 1 / 1 | 3122 | 3996 | 1/1 | 0 |  |
| books-mystery-count | 1 / 0 | 1392 | 1392 | 0/0 | 0 |  |
| books-history-count | 1 / 1 | 3193 | 4067 | 1/1 | 0 |  |
| books-scifi-count | 1 / 1 | 3166 | 4040 | 1/1 | 0 |  |
| books-attic-stock | 1 / 0 | 1084 | 1084 | 0/0 | 0 |  |
| books-attic-upc | 1 / 0 | 1084 | 1084 | 0/0 | 0 |  |
| books-total-results | 0 / 0 | 684 | 684 | 0/0 | 0 |  |
| books-page2-first | 1 / 0 | 1427 | 1427 | 0/0 | 0 |  |
| books-tipping-price | 0 / 0 | 684 | 684 | 0/0 | 0 |  |
| quotes-first-author | 0 / 0 | 1001 | 1001 | 0/0 | 0 |  |
| quotes-page1-count | 0 / 0 | 1001 | 1001 | 0/0 | 0 |  |
| quotes-love-first-author | 1 / 0 | 2039 | 2039 | 0/0 | 0 |  |
| quotes-einstein-born | 1 / 0 | 1153 | 1153 | 0/0 | 0 |  |
| internet-checkboxes | 0 / 1 | 281 | 159 | 1/1 | 0 |  |
| internet-inputs | 0 / 1 | 259 | 170 | 1/1 | 0 |  |
| internet-status-200 | 1 / 0 | 404 | 404 | 0/0 | 0 |  |
| internet-floating-menu | 0 / 0 | 366 | 366 | 0/0 | 0 |  |
| internet-abtest-heading | 0 / 0 | 132 | 132 | 0/0 | 0 |  |
| wiki-python-creator | 1 / 2 | 40095 | 29244 | 2/2 | 0 |  |
| wiki-everest-height | 1 / 2 | 60893 | 50542 | 2/2 | 0 |  |
| wiki-curie-fields | 1 / 2 | 45292 | 34990 | 2/2 | 0 |  |
| wiki-ada-death | 1 / 2 | 36417 | 25884 | 2/2 | 0 |  |
| wiki-linux-first | 1 / 2 | 17453 | 7152 | 2/2 | 0 |  |
| wiki-apollo11-year | 1 / 2 | 59203 | 48884 | 2/2 | 0 |  |
| wiki-html-maintainer | 1 / 2 | 39225 | 28902 | 2/2 | 0 |  |
| wiki-berners-lee-birth | 1 / 2 | 29920 | 19067 | 2/2 | 0 |  |
| wiki-shakespeare-birth | 1 / 2 | 18718 | 7760 | 2/2 | 0 |  |
| hn-ask-top | 1 / 0 | 1151 | 1151 | 0/0 | 0 |  |
| hn-show-top | 1 / 0 | 1238 | 1238 | 0/0 | 0 |  |
| ol-dune-author | 0 / 2 | 4468 | 6650 | 2/2 | 0 | step 3: "btn "See results"" not on the live page |
| ol-1984-author | 1 / 2 | 6940 | 9116 | 2/2 | 0 |  |
| mdn-grid-search | 1 / 2 | 7145 | 8538 | 2/2 | 0 |  |
| mdn-404-status | 1 / 2 | 5008 | 6154 | 2/2 | 0 |  |
| wikt-serendipity-pos | 1 / 1 | 20021 | 11757 | 1/1 | 0 |  |
| playwright-docs-intro | 0 / 2 | 6071 | 9996 | 2/2 | 0 |  |
| nodejs-lts-version | 0 / 0 | 1348 | 1348 | 0/0 | 0 |  |
| webscraper-laptops-first | 2 / 0 | 2273 | 2273 | 0/0 | 0 |  |
| webscraper-tablets-first | 2 / 0 | 2273 | 2273 | 0/0 | 0 |  |
| bootstrap-docs-heading | 1 / 0 | 5125 | 5125 | 0/0 | 0 |  |
| wiki-dna-structure | 0 / 2 | 16812 | 7307 | 2/2 | 0 | step 3: "lnk "DNA Molecule that carries genetic information"" not on the live page |
