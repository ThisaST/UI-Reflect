# MCP Server — @ui-reflect/mcp-server

The contract behind the tools. For how to use them see the
[package README](../packages/mcp-server/README.md).

## Shape

`cli.ts` → `buildServer` (tools, one call at a time) → `ReflectSession` (ids,
versions, effects) → `PageDriver` (one tab: input, waiting, events) → CDP.

- `ReflectSession` takes one page's `CDPTransport` (tests, benchmarks) or a
  `BrowserSource` that hands out a whole browser (`ManagedBrowser`).
- `session.act()` only acts. `session.perform()` acts, waits and reports the
  effect; the `act` tool uses `perform`.

## Rules an action must keep

1. **Aim by element.** `LOCATE` scrolls it into view, waits for it to hold
   still, and accepts only a point where the browser's own hit test returns it.
   A visually hidden control is reached through its label.
2. **Real input.** Trusted `Input.*` events, except where Chrome has none:
   native dropdowns, pickers and sliders are set directly, firing the events a
   person would cause.
3. **Check it landed.** A listener in an isolated world records which element
   got the press. Another one is an error.
4. **Never a false ok.** Every reason an action cannot happen is an
   `ActionError`. Text goes in only after the field is seen to have focus.
5. **Never hang.** Dialogs are answered as they open. Every CDP command has a
   timeout. A page that missed an answer is asked again: if it was only busy it is
   kept, otherwise its address is opened once more in a new tab and the note says
   so. A frame that does not answer is left out without giving up the page. A
   browser that stops answering is replaced.
6. **Never on an old reading.** The page is read again before each action and at
   the start of `run_steps`. An id whose role or text is no longer what the agent
   was last shown is refused. A count may differ ("Inbox (3)", "2 items",
   "Skip in 5s"); a number that names a thing ("Delete row 12") or a time may not.
7. **Never into another control.** A point inside the target that belongs to a
   different control, such as a link in a label or a button on a card, is not used. When one control
   is all the target consists of (`<li role=tab><a>`), it is pressed and the result
   says so.

Learnt on live sites, each with a test in `test/real-sites.live.test.ts`:

- **Keys carry no `nativeVirtualKeyCode`.** With one, Chrome passes a key the page
  leaves unused to its own menus; on macOS a plain Escape opened "About Chrome".
  A tab showing the browser's own pages is closed, never followed.
- **A field under its own placeholder** (Vuetify, Element Plus) or too small to see
  (react-select) is pressed through the box around it, if that box holds no other
  control and is not much larger. If the field does not react, a note says so.
- **`*` is a wildcard in plain words too.** Read literally, `gone: ["Loading*"]`
  was true of every page.
- **`inp` also fits a combobox that takes text**, since fields turn into one in use.

## Effects

After an action the driver waits for: the page load if one began, requests
started since the action (streams excluded), and 100 ms without a DOM change;
at most 3 s, or 10 s for a load. If nothing changed it gives the page another
400 ms before saying `none`.

Changes are computed on the unfolded tree, so a change inside a `…×N more` part
is reported, and a move to another list counts as one. More than 60 lines, or more text than the page itself, is replaced
by the page. A new tab becomes the current one; when it closes, its opener does.

A dialog hides the page behind it, so closing one brings all of it back. When the
page is again close to one of the last six views the agent was shown, `changes`
lists only the difference from that view and `note` names its version.

## Ids and versions

- `StableIds` keys ids to Chrome's node ids. A navigation or tab switch starts a
  new letter, so an old id is refused, never matched by accident.
- Nodes in frames are keyed by frame document × 2³² + `backendNodeId`, because
  node ids repeat between processes.
- The last 10 captures are kept for `get_ui_diff`. The looks inside `run_steps`
  do not use up versions.

## Security requirements (non-negotiable)

1. Every result with page content carries `trust: "untrusted-page-content"`.
2. No page content in tool descriptions or error messages. Unexpected errors are
   logged to stderr and replaced by a fixed sentence.
3. `act` refuses ids that are not on the page. No coordinates from the agent.
4. A line of page text that could be read as one of ours is quoted
   (`serialize-text.ts`), including Unicode line breaks.
5. In-page helpers run in an isolated world, so a page cannot replace what they
   call. The one exception, `COMPONENT`, reads framework hints and returns data.
6. Urls: `http:`, `https:`, `data:`, `about:blank`. `file:` needs
   `UIR_ALLOW_FILE=1`.
7. Uploads: real path inside `UIR_UPLOAD_DIR` (default cwd), no hidden files, and
   off entirely when that folder is `/`, the home folder or anything above it.
   No folders: Chrome would add their hidden files.
8. Downloads (`downloads.ts`): Chrome writes to a random name in our own folder; a
   finished file is moved to a cleaned name that did not exist. 500 MB a file,
   5 GB and 500 files a session. Never set on a browser we attached to: it would
   redirect that person's own downloads.
9. Saved logins (`profile.ts`) are opt-in, in a folder we made (marker file) with
   mode 0700. Passwords are typed by a person in `login`, never by an agent.

## Kept profiles

- Chrome drops cookies without an end date when it closes. After every result,
  every 2 s and on `stop` they are noted in `ui-reflect-session.json` (mode 0600,
  not encrypted), and put back when the browser starts, before any page opens.
- The file wins over what Chrome has: after a crash Chrome brings session cookies
  back from an older copy. A browser that was killed before it got them back
  (`ui-reflect-restored.txt`) never writes the file.
- Saving only reads. An earlier version gave the live cookies an end date instead,
  and could bring back one that the site had replaced or deleted a moment before.
- One browser per folder. `ui-reflect.lock` holds the server's pid and is renewed
  every 5 s, so neither a crash nor a reused pid blocks the folder. The browser of
  a server that was killed is closed first, by the address in `DevToolsActivePort`,
  and killed if a running download keeps it open.
- If the folder is taken, the server starts signed out and says so in `note`.

## Shutdown

The server stops when its stdin closes, its stdout fails, or on a signal. From
then on no call can start a browser. Profile folders carry the server's pid, and
a starting server removes only those of servers that are gone.
