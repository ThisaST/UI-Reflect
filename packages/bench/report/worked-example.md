# Worked example — a full agent session, costed step by step

- date: 2026-08-28
- tokenizer: `o200k_base`; no model calls (perception payloads only)
- `A-diff` charges a RESET diff as a full snapshot, because that is what it costs

## navigate — Storefront browse: home → Travel category → first product (cross-page)

Start: `http://books.toscrape.com/` · **cross-page**: the diff baseline resets on every navigation

| Step | Playwright ARIA | A `bare` | A `outline` | A `diff` | note |
|---|---:|---:|---:|---:|---|
| initial page load | 4657 | 684 | 684 | 684 *(reset → full read)* |  |
| open the Travel category | 3238 | 696 | 696 | 696 *(reset → full read)* |  |
| open the first book | 1767 | 1192 | 1192 | 1192 *(reset → full read)* |  |
| follow the breadcrumb back to Travel | 3238 | 696 | 696 | 696 *(reset → full read)* |  |
| **session total** | **12900** | **3268** | **3268** | **3268** | |

Reduction vs Playwright ARIA over the whole session: `bare` **74.7%**, `outline` **74.7%**, `diff` **74.7%**.

## form-fill — Form completion: fill four fields on one page (same-page mutation)

Start: `https://www.selenium.dev/selenium/web/web-form.html` · **same-page**: the document persists, so diffs stay small

| Step | Playwright ARIA | A `bare` | A `outline` | A `diff` | note |
|---|---:|---:|---:|---:|---|
| initial page load | 303 | 301 | 301 | 301 *(reset → full read)* |  |
| type the name | 308 | 311 | 311 | 43 |  |
| type the password | 311 | 321 | 321 | 43 |  |
| type the textarea | 314 | 327 | 327 | 39 |  |
| click submit | 21 | 30 | 30 | 30 *(reset → full read)* |  |
| **session total** | **1257** | **1290** | **1290** | **456** | |

Reduction vs Playwright ARIA over the whole session: `bare` **-2.6%**, `outline` **-2.6%**, `diff` **63.7%**.
