---
description: The seven tools of the UI-Reflect MCP server and everything they take and return.
---

# Tools

Seven tools. Their definitions together cost an agent about 1,700 tokens. A field marked `?` is
optional.

## `get_ui_snapshot`

Reads the current page, or opens `url` first. Iframes are included, cross-site ones too.

| Field | Type | |
|---|---|---|
| `url?` | string | Page to open first |
| `spatial?` | boolean | Add bounding boxes to later diffs |

Returns `ir`, the page [as text](/guide/reading), and `v`, its version number.

## `act`

Does one thing and returns [what changed](/guide/acting).

| Field | Type | |
|---|---|---|
| `action` | string | `click` `type` `key` `submit` `hover` `scroll` `dblclick` `rightclick` `drag` `upload` |
| `id?` | string | The element. Leave it out for `key` (the focused element) or `scroll` (the page) |
| `text?` | string | What to type, the key to press, or the scroll direction |
| `to?` | string | `drag`: the id to drop on |
| `files?` | string[] | `upload`: paths |
| `dialog?` | string | Answer to a confirm or prompt: `accept`, `dismiss` (default) or the prompt's text |

Returns:

| Field | |
|---|---|
| `changes` | Lines that are new (`+`), changed (`~`) or removed (`-`), or `none` |
| `page` | The whole page instead, after a navigation or a change too big to list |
| `url` | The new address, if it changed |
| `earlier` | What the page had changed by itself before the action |
| `events` | Dialogs, console errors, failed requests, downloads |
| `stillLoading` | Requests that had not finished |
| `focus` | After a key press, the focused element |
| `note` | Something the server did by itself, such as restarting the browser |

## `run_steps`

Runs up to 50 steps and [stops at the first that fails](/guide/acting#several-steps-at-once).

| Field | Type | |
|---|---|---|
| `steps` | step[] | 1 to 50 steps |
| `waitMs?` | number | Longest wait per check, up to 30000. Default 5000 |

A step:

| Field | Type | |
|---|---|---|
| `do?` | string | An `act` action, or `open` (address in `text`), `back`, `forward`, `reload`, `check`. Leave it out to only check |
| `on?` | string | The element: `#id` or its line |
| `text?` `to?` `files?` `dialog?` | | As in `act` |
| `expect?` | string[] | Must become true |
| `gone?` | string[] | Must be, or become, absent |
| `url?` | string | The address must come to contain this |

Returns `ok`, `ran` (steps done), and the same fields as `act`. After a failure, `failed` has the
`step`, `why`, and the elements that were `closest` or that `fit`. `already` lists checks that were
true before their step.

## `check_ui`

Finds [visual bugs](/guide/checking).

| Field | Type | |
|---|---|---|
| `mobile?` | boolean | Two phones, a phone on its side, a tablet and the desktop |
| `widths?` | number[] | Up to 6 screen widths, 200 to 4000. Under 768 is a phone |
| `touchTarget?` | number | On phones and tablets, also report touch targets under this many px, 24 to 100 |

Returns `issues`, one per line, and with several sizes `changes`: the controls that only some of them
show.

## `get_ui_style`

[How it looks](/guide/styles). Only there when the server is started with `--style`.

| Field | Type | |
|---|---|---|
| `id?` | string | One element with its hover, focus, active and disabled styles. Omit for the whole page |

Returns `style`, one aspect per line.

## `describe_element`

Everything about one element: its full text, its children, an excerpt of its HTML, and on a React, Vue
or Svelte development build the component and source file that rendered it.

| Field | Type | |
|---|---|---|
| `id` | string | The element |

## `get_ui_diff`

What changed since an earlier version, for changes `act` did not cause.

| Field | Type | |
|---|---|---|
| `since` | number | The `v` to compare with |
| `spatial?` | boolean | Add bounding boxes |

Returns `diff` as JSON: `add` (new nodes), `rm` (removed ids) and `ch` (changed fields by id, `null`
when cleared). After a navigation, or when that version is no longer kept, `reset` is true and `diff`
is a full snapshot. The last 10 versions are kept.

## `browser`

| `op` | Also takes | |
|---|---|---|
| `back` `forward` `reload` | | |
| `tabs` | | Lists the open tabs |
| `select_tab` `close_tab` | `n` | Number of the tab in the list |
| `resize` | `width?` `height?` `dark?` | Window size (200 to 4000), dark mode. A `width` under 768 is a phone with touch; `width: 768` with `height: 1024` is a tablet |
| `problems` | | Console errors, failed requests and downloads so far |
| `screenshot` | `id?` | One element, or the window. One pixel per CSS pixel, also on a dense display: about 1,430 tokens for a 1280 × 860 window on current Claude models, about 430 for a 390 × 844 phone |
