---
description: Click, type, drag and upload with real input, and run a whole flow with checks in one call.
---

# Use a page

Two tools use the page: `act` for one action, `run_steps` for several with checks between them. Both
send real mouse and keyboard events through the browser.

## One action

```json
{ "id": "g18", "action": "click" }
```

`act` waits for the page to react and answers with the effect. This is the Add button of the
[demo form](https://reflector.thisara.me/demo.html){target="_blank"}, after an email was typed:

```
+ in main [s] #g1
+   lst "Recipients" [s] #g21
+     itm #g22
+       ada@example.com, Member
+       btn "Remove" #g24
~ inp "Email" #g8 [empty]
~ btn "Send invites" #g19 [enabled]
```

`+` is new, `~` changed, `-` removed. No second look at the page is needed.

| Action | Notes |
|---|---|
| `click` `dblclick` `rightclick` `hover` | |
| `type` | Replaces what is in the field. On a dropdown, give the option's label; on a date, `YYYY-MM-DD` |
| `key` | `Enter`, `Escape`, `Shift+Tab`, `Control+a` and so on. Without an id it goes to the focused element |
| `submit` | Focuses the element and presses Enter |
| `scroll` | `up`, `down`, `top` or `bottom`; without text it brings the id into view |
| `drag` | `to` is the id to drop on |
| `upload` | `files` are paths, [from one folder only](./logins-and-files#uploads) |

### When it cannot be done

You get an error that says why, never a quiet success:

```
g19 is disabled; nothing was done
```

The same goes for an element that is gone, covered by another one, read-only, or moved away as it was
clicked.

### What else comes back

- `page`: the whole page instead of `changes`, after a navigation or a very large change.
- `events`: dialogs, console errors, failed requests and downloaded files.
- `earlier`: what the page had changed by itself before this action.
- `stillLoading`: how many requests had not finished.

Dialogs never block. An alert is closed; a confirm or prompt is dismissed unless `dialog` is `accept`
or the text to enter.

## Several steps at once

When the next steps are known, send them together. This does the whole flow and proves that it
worked:

```json
[
  { "do": "type",  "on": "inp \"Email\"", "text": "ada@example.com" },
  { "do": "type",  "on": "sel \"Role\"", "text": "Admin" },
  { "do": "click", "on": "btn \"Add\"",
    "expect": ["itm \"*ada@example.com*Admin*\"", "btn \"Send invites\" [enabled]"] },
  { "do": "click", "on": "btn \"Send invites\"",
    "expect": ["1 invite sent."], "gone": ["ada@example.com"] }
]
```

`run_steps` stops at the first step that fails and says why. Here someone typed `ada` with no
address:

```json
{
  "ok": false,
  "ran": 1,
  "failed": {
    "step": 2,
    "why": "not true after 0.8 s: btn \"Send invites\" [enabled]",
    "closest": ["btn \"Send invites\" [disabled] #g19", "chk \"Send a welcome note\" #g17", "btn \"Add\" #g18"]
  },
  "changes": "~ inp \"Email\": ada #g8\n+ in main [s] #g1\n+   Enter an email address."
}
```

### Naming an element

Use an `#id`, or the line as the snapshot writes it:

| Write | Means |
|---|---|
| `btn "Save"` | The button named Save |
| `btn "Save*"` | `*` stands for any text |
| `row "*Ada*Admin*" > btn "Edit"` | The Edit button inside the row with Ada and Admin, in that order |
| `dialog` | Any dialog. To mean the word itself, put it in quotes |

If several elements fit, the step fails and lists them. It never picks one for you.

### Checks

`expect` waits until everything in it is true at the same time, `gone` until everything in it is
absent, for 5 seconds unless `waitMs` says otherwise. A check can be plain words, or a line with:

- a state: `btn "Save" [disabled]`, also `enabled`, `checked`, `unchecked`, `selected`, `expanded`
- a value: `inp "Qty": 3`
- a count: `row "*" x25`

A step with `url` waits until the address contains that text. A check that was already true before its
step is listed under `already`, because it proves nothing.

## Tabs, history and screen size

`browser` goes back, forward and reloads, lists and switches tabs, changes the window size, turns on
dark mode, lists console problems, and takes a screenshot. A new tab that a click opens becomes the
current one.
