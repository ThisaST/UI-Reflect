---
description: Find layout and contrast bugs without a screenshot, at several screen widths.
---

# Check a page

`check_ui` looks for visual bugs by measuring the page, so no screenshot has to be read. Give it
`widths` to test a responsive layout:

```json
{ "widths": [375, 1280] }
```

Part of its answer for [a page with bugs on purpose](https://reflector.thisara.me/demo-bugs.html){target="_blank"}:

```
at 375px: page scrolls sideways: button "Choose Enterprise" #i14 (reaches 531px on a 375px wide screen)
text cut off: p.plan-name "Enterprise annual" in #i9 (26px hidden at the side)
control is covered: button.save "Save" #i17 and div.cookie-bar "We use cookies." (a click on it lands on the second one)
low contrast: p.hint "Prices do not include tax." in #i1 (2.2:1, needs 4.5:1)
```

Elements are named by tag, id and class, so that you or your agent can find them in the source. The
same trouble in every row is one line, "and 33 more like it".

## What it finds

- A page or panel that scrolls sideways
- Text that is cut off, overflowing, covered, overlapping or under 9px
- Controls that are covered, overlapping, misaligned, invisible or out of reach
- Contrast below 4.5:1, or 3:1 for large text
- Broken or squashed images
- Small targets, and controls without a name

With a dialog open, only the dialog is checked.

## What it does not find

"None found" means that none of these were found, not that the page looks right.

- It checks the main page only, not inside iframes or shadow roots.
- Contrast is skipped where the background is an image or a gradient.
- Invisible buttons and covered text are only looked for on the part in view.
- **It can raise a false alarm** about overlaps with a floating bar or an open sheet, and it can miss
  actions cut off in a table that scrolls sideways.

Matters of taste need eyes: use `browser` with `op: "screenshot"`.

## Missing names

A snapshot shows accessibility problems too. A line with an id but no name, such as `btn #e23`, is a
button that a screen reader cannot announce. Ask for them:

```text
Read our staging page and list every control that has no name.
```
