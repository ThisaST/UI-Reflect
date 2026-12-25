# Worked example — a full agent session, costed step by step

- date: 2026-12-25
- tokenizer: `o200k_base`; no model calls (perception payloads only)
- `A-diff` charges a RESET diff as a full snapshot, because that is what it costs

## navigate — Storefront browse: home → Travel category → first product (cross-page)

Start: `http://books.toscrape.com/` · **cross-page**: the diff baseline resets on every navigation

| Step | Playwright ARIA | A `bare` | A `outline` | A `diff` | note |
|---|---:|---:|---:|---:|---|
| initial page load | 4657 | 375 | 375 | 375 *(reset → full read)* |  |
| open the Travel category | 3238 | 381 | 381 | 381 *(reset → full read)* |  |
| open the first book | 1767 | 655 | 655 | 655 *(reset → full read)* |  |
| follow the breadcrumb back to Travel | 3238 | 381 | 381 | 381 *(reset → full read)* |  |
| **session total** | **12900** | **1792** | **1792** | **1792** | |

Reduction vs Playwright ARIA over the whole session: `bare` **86.1%**, `outline` **86.1%**, `diff` **86.1%**.

## form-fill — Form completion: fill four fields on one page (same-page mutation)

Start: `https://www.selenium.dev/selenium/web/web-form.html` · **same-page**: the document persists, so diffs stay small

| Step | Playwright ARIA | A `bare` | A `outline` | A `diff` | note |
|---|---:|---:|---:|---:|---|
| initial page load | 303 | 267 | 267 | 267 *(reset → full read)* |  |
| type the name | 308 | 271 | 271 | 23 |  |
| type the password | 311 | 275 | 275 | 23 |  |
| type the textarea | 314 | 277 | 277 | 21 |  |
| click submit | 21 | 24 | 24 | 24 *(reset → full read)* |  |
| **session total** | **1257** | **1114** | **1114** | **358** | |

Reduction vs Playwright ARIA over the whole session: `bare` **11.4%**, `outline` **11.4%**, `diff` **71.5%**.
