---
description: What UI-Reflect cannot do, or does only partly.
---

# Limits

- **Canvas and WebGL** have no text form. Use `browser` with `op: "screenshot"`.
- **Virtual lists** show only the rows that the page has rendered. Scroll for more.
- **At most 40 frames** are read. The result says if some were left out.
- **`type` enters the text in one go**, then presses its last key. A page that handles every key by
  itself, such as a terminal or a game, needs `key`.
- **Some handlers cannot be seen**: a double-click or context menu on an element without a hand
  cursor, and drop targets. `run_steps` can still reach those by their text.
- **No faked server responses and no video.** Playwright MCP and agent-browser have those.
- **A page that rebuilds a list on every keystroke** gives its items new ids each time.
- **Windows** is untested.

[What `check_ui` does not find](/guide/checking#what-it-does-not-find) has its own list.

Known problems and requests are in the
[issue tracker](https://github.com/ThisaST/UI-Reflect/issues).
