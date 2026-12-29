---
description: Read colours, fonts, spacing, states and animations as text.
---

# Read the styles

A snapshot says what is on a page, not how it looks. `get_ui_style` does: colours, fonts, spacing, shape,
hover and focus styles, transitions and animations, as text.

It is off by default, because every tool costs the agent tokens on every request (this one about 150).
Start the server with `--style` to get it:

```bash
claude mcp add ui-reflect -- npx -y @ui-reflect/mcp-server --style
```

`UIR_STYLE=1` does the same.

## The whole page

Without an id it sums up the design. Each value comes with how often it is used, and one used once or
twice comes with an id, so what does not fit in stands out:

```text
page: #f8fafc --background
text: #0f172a --foreground ×57, #64748b --muted-foreground ×38, #64758b ×1 in #e40
almost the same: #64758b ×1 in #e40 is almost #64748b --muted-foreground ×38
font Inter: 14/20 400 ×45, 14/20 500 ×23, 24/32 600 ×3
font Arial: 13.3/normal 400 ×1 #e17
padding: 16 ×35, 8 ×34, 24 ×12
off the scale: padding 13 ×1 #e22
radius: 8 ×44, 12 ×14
button: #2563eb, text #ffffff, 14/20 500, radius 8, 40 high, padding 8 16 ×4
button: #2563eb, text #ffffff, 14/20 500, radius 6, 38 high, padding 8 16 ×1 #e31
transition: background-color 200ms ease ×12
animation: spin 1s linear for ever: transform none → rotate(360deg); no rule for reduced motion ×1 #e44
```

- Colours are `#rrggbb`, with `/50%` when they let something through. The name after one is a CSS
  variable with that value, the one that the page's own rules use most for it.
- Type is size/line height and weight. All sizes are in CSS pixels.
- A font that is not on the screen says so: `font "Acme Sans" (drawn as Helvetica)`.
- `(moves the layout)` marks motion that makes the browser lay out the page again for every frame.

## One element

With an id it describes that element, and what changes in each state:

```text
text: Inter 14/20 500, #ffffff, contrast 5.1:1
background: #2563eb
radius: 8
padding: 8 16
hover: contrast 5.1:1 → 6.7:1; background #2563eb → #1d4ed8; svg in it: fill #ffffff → #dbeafe
focus: outline none → 2 solid #2563eb, 2 away
active: same as hover
disabled: opacity none → 50%
transition: background-color 200ms ease
```

The browser is asked to show the states. The mouse does not move, nothing gets focus, and scripts that
listen for the mouse or the focus are not called, so an open menu stays open. What the style itself sets
off still happens for a moment: a hover style that starts an animation starts it, and one that changes a
size is seen by a script that watches sizes.

- `changes by itself` lists what was moving anyway. It is left out of the states, as it proves nothing.
- Contrast is rounded down, and left out where the colour behind the text cannot be known: over a picture,
  a gradient, or something else that is painted in the same place.
- If a dialog is still fading in, it waits up to 3 seconds for that to end.

## On a phone, or in the dark

It reads the page as it is now. Use `browser` with `op: "resize"` first, with `width: 390` for a phone or
`dark: true` for dark mode, and ask again.

## What it does not tell

- It does not judge. It shows that one button has another radius, not whether that is meant.
- The page summary leaves out what is inside frames. Ask for an id in the frame instead.
- Style that a script sets while the mouse is over something is not seen. Hover with `act`, then ask.
- Of animations that a script runs, it sees those the browser plays (`element.animate`), not those that a
  library draws step by step.
- What a hover changes elsewhere on the page, such as a tooltip next to the button, is not listed.
- `disabled` is shown as the browser does it. Rules for the attribute, `button[disabled]`, are not counted,
  and the line says so.
- On a machine without a mouse, such as a build server, styles inside `@media (hover: hover)` do not
  apply. The hover line then says so.

For whether the page looks good, use `browser` with `op: "screenshot"`.
