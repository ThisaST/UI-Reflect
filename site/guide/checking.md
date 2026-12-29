---
description: Find layout and contrast bugs without a screenshot, on phones, tablets and desktop.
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

## Phones and tablets

```json
{ "mobile": true }
```

looks at the page as a phone (360 and 390px), that phone on its side (844×390), a tablet (768px) and
the desktop. The phones and the tablet have touch, no hover, dense pixels (unless the page has frames
from another site, which Chrome then draws wrongly) and a mobile browser name, and everything is put
back afterwards. Any of the `widths` under 768 is a phone too.

There it also finds:

- A page without a working viewport tag, which a phone draws at desktop width and shrinks
- Fields with letters under 16px, which make an iPhone zoom in
- Controls that CSS hides with `display`, `visibility` or `opacity` until the mouse is over them
- Bars that together keep more than 40% of the screen covered while the page scrolls
- With `touchTarget: 44`, everything a finger has to hit that is smaller than 44 × 44px

With more than one size, `changes` lists the controls that only some of them show:

```
at 360, 390px, not at 768, 844×390, 1280px, in navigation: btn "Open menu" #e12
at 768, 844×390, 1280px, not at 360, 390px, in navigation: lnk "Docs" #e4, lnk "Pricing" #e6
at 768, 844×390, 1280px, not at 360, 390px: btn "Export" #e7
```

The first two lines are a menu that folds away. The third may be a button that phone users have lost:
open the menu at that size to see. What also differs when the page is wide again is listed apart,
because it may have nothing to do with the size. `browser` with `op: "resize"` and `width: 390` stays on a phone
until you resize again, in that tab.

## What it does not find

"None found" means that none of these were found, not that the page looks right.

- It checks the main page only, not inside iframes or shadow roots.
- Contrast is skipped where the background is an image or a gradient.
- Invisible buttons and covered text are only looked for on the part in view.
- The page is not loaded again for each size. If a site picks its layout while loading, use `browser`
  to `resize`, then `reload`, then check.
- It is Chrome playing a phone, so bugs that only Safari has do not show.
- Of what shows only on hover, it does not find plain tooltips, menus moved off the screen or folded
  to no height, or what a script shows.
- **It can raise a false alarm** about overlaps with a floating bar or an open sheet, and it can miss
  actions cut off in a table that scrolls sideways.

For colours, fonts, spacing and animations, see [Read the styles](/guide/styles). Matters of taste need
eyes: use `browser` with `op: "screenshot"`.

## Missing names

A snapshot shows accessibility problems too. A line with an id but no name, such as `btn #e23`, is a
button that a screen reader cannot announce. Ask for them:

```text
Read our staging page and list every control that has no name.
```
