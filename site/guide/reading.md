---
description: The text an agent gets for a web page, line by line, and how to read it.
---

# Read a page

`get_ui_snapshot` returns the page as text. Give it a `url` to open that page first.

This is the [demo form](https://reflector.thisara.me/demo.html){target="_blank"}:

```
doc "Invite teammates" [f]
  main
    hdg "Invite teammates"
    They get an email with a link to join.
    frm
      Email
      inp "Email" #g8
      Role
      sel "Role": Member #g12
        option "Member" [selected] #g14
        option "Admin" #g15
        option "Viewer" #g16
      chk "Send a welcome note" #g17
      btn "Add" #g18
      btn "Send invites" [disabled] #g19
```

## The lines

An element is `role "name"[: value][flags] #id`, indented under its parent.

- **A line without a role** is text on the page.
- **`- `** starts a list item, and **`row a | b`** is a table row.
- **`#id`** is what the other tools take. Only elements that can be used have one.
- **`…×47 more #id`** is a long run of similar items, folded. Click that id to list them.

The common roles are shortened:

| Code | Element | Code | Element | Code | Element |
|---|---|---|---|---|---|
| `btn` | button | `chk` | checkbox | `lst` / `itm` | list / item |
| `lnk` | link | `rad` | radio button | `tbl` / `row` / `cel` | table / row / cell |
| `inp` | text field | `tab` | tab | `nav` | navigation |
| `sel` | dropdown | `dlg` | dialog | `frm` | form |
| `hdg` | heading | `img` | image | `grp` | named group |

Any other role is written out in full, such as `option` or `main`.

Flags are `[x]` checked, `[-]` partly checked, `[disabled]`, `[selected]` and `[+]` expanded. A
letter such as `[s]` (scrolls), `[c]` (can be clicked) or `[f]` (takes focus) appears only where the
role does not already say so.

## Ids stay with their element

An id keeps pointing at the same element while that element is on the page. If the page replaces the
element, or it comes to say something else than what the agent was last shown, using the id is
refused. A click never lands on whatever took its place.

After a navigation all ids are new, with a new letter in front.

## Long texts

A text is cut after 200 characters. `describe_element` returns the whole text of one id, with its
HTML and, on a React, Vue or Svelte development build, the component and source file behind it.

## Reading again

You rarely need to. [`act` and `run_steps`](./acting) answer with what changed. For changes the page
made by itself, `get_ui_diff` lists everything since an earlier version.

## What it cannot see

The text comes from the browser's accessibility tree, so a canvas or WebGL scene is one opaque
image. Use `browser` with `op: "screenshot"` for those. More in [limits](/reference/limits).
