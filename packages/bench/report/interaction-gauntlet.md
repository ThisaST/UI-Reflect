# Interaction gauntlet

48 awkward but ordinary widgets and mistakes, on small pages that record what
really happened to them. Each tool is used the way its docs say an agent should:
look, take the ref, act. Run on macOS, headless Chrome, 2026-12-22, with
Playwright MCP 0.0.88 and agent-browser 0.45.1.

- ✅ the page did what was asked, or a bad request was refused
- ⚠️ error: it did not, and the tool said so, so an agent can recover
- ❌ silent: it did not, but the tool answered as if it had

**Read it with care.** We wrote the cases, before the implementation, and then
fixed UI-Reflect until it passed all of them; it began at 19 of 48. The other
tools were not tuned to them. Their failures have workarounds that an agent might
find, such as running a script.

Reproduce: `PLAYWRIGHT_MCP=… AGENT_BROWSER=… pnpm --filter @ui-reflect/bench interaction-bench`

| Case | UI-Reflect | Playwright MCP | agent-browser |
|---|---|---|---|
| Plain button | ✅ | ✅ | ✅ |
| Acts on pointerdown (Radix-style menus) | ✅ | ✅ | ✅ |
| Ignores untrusted events | ✅ | ✅ | ✅ |
| Far below the fold | ✅ | ✅ | ✅ |
| Inside a scrolled panel under a sticky header | ✅ | ✅ | ✅ |
| Slides in for 600 ms | ✅ | ✅ | ❌ silent |
| Custom checkbox (real input hidden, label styled) | ✅ | ⚠️ error | ✅ |
| Link broken over two lines | ✅ | ✅ | ✅ |
| Inside an open shadow root | ✅ | ✅ | ✅ |
| Inside a closed shadow root | ✅ | ⚠️ error | ✅ |
| Inside a same-origin iframe | ✅ | ✅ | ✅ |
| Inside a cross-origin iframe (payment-form style) | ✅ | ✅ | ✅ |
| Native disclosure | ✅ | ✅ | ✅ |
| Button in an open &lt;dialog> | ✅ | ✅ | ✅ |
| Text field, replacing its value | ✅ | ✅ | ✅ |
| Clearing a field | ✅ | ✅ | ✅ |
| Several lines in a textarea | ✅ | ✅ | ✅ |
| Rich-text editor, replacing its content | ✅ | ✅ | ✅ |
| Date picker | ✅ | ✅ | ⚠️ error |
| Time picker | ✅ | ✅ | ⚠️ error |
| Number field | ✅ | ✅ | ✅ |
| Range slider | ✅ | ✅ | ✅ |
| Colour picker | ✅ | ✅ | ✅ |
| Framework-controlled field (value setter tracked) | ✅ | ✅ | ✅ |
| Search that runs on Enter | ✅ | ✅ | ✅ |
| Escape closes a dialog | ✅ | ✅ | ✅ |
| Autocomplete driven by arrow keys | ✅ | ✅ | ✅ |
| Native dropdown | ✅ | ✅ | ✅ |
| Custom dropdown that opens on mousedown | ✅ | ✅ | ✅ |
| Radio button | ✅ | ✅ | ✅ |
| File upload | ✅ | ✅ | ✅ |
| alert() while handling the click | ✅ | ✅ | ✅ |
| Leaving a page that asks to stay | ✅ | ✅ | ✅ |
| Link that opens a new tab, then a button there | ✅ | ⚠️ error | ✅ |
| Content that arrives from a slow request (700 ms) | ✅ | ✅ | ✅ |
| Framework replaced the button since the last look | ✅ | ✅ | ✅ |
| Browser Back after following a link | ✅ | ✅ | ✅ |
| Menu that opens on hover | ✅ | ✅ | ✅ |
| Double click | ✅ | ✅ | ✅ |
| Context menu | ✅ | ✅ | ✅ |
| HTML drag and drop | ✅ | ✅ | ✅ |
| Pointer-based drag (dnd-kit style) | ✅ | ❌ silent | ✅ |
| Clicking a disabled button | ✅ | ✅ | ✅ |
| Clicking a button under an overlay | ✅ | ✅ | ✅ |
| Typing in a read-only field | ✅ | ✅ | ✅ |
| Typing on a button after editing a field | ✅ | ✅ | ❌ silent |
| Choosing an option that does not exist | ✅ | ✅ | ✅ |
| A date the field cannot hold | ✅ | ❌ silent | ✅ |
| **Passed** | **48/48** | **43/48** | **44/48** |
| **Silent failures** | **0** | **2** | **2** |
