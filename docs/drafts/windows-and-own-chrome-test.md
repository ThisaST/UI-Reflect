# Test steps: Windows, and a Chrome with your own tabs (UIR-013)

Two things no test has covered. Each takes about ten minutes.

## A. Windows: nothing left running after the server stops

**Why it may fail.** On Windows the Chrome process we start can hand over to another one and end, so killing
it does not stop the browser. The server therefore asks Chrome to close over its debugging connection. If the
server itself is killed, Chrome should quit because a pipe between the two closes. Neither has been seen to
work on Windows.

On macOS (2026-12-24, Chrome 159) all three cases below pass.

Needs Windows 10 or 11, Chrome, Node 24 or later, git. In PowerShell:

```powershell
git clone https://github.com/ThisaST/UI-Reflect; cd UI-Reflect
corepack enable; pnpm install --frozen-lockfile; pnpm build
node scripts/shutdown-check.mjs
```

The script needs the branch with this file. It starts the server three times, stops it in a different way each
time and prints what is left:

| Case | Expected |
|---|---|
| the client closes the connection | `ok`: no browser, no folder |
| the client goes in the middle of a call | `ok`: no browser, no folder |
| the server is killed | `ok`: no browser; two folders may stay, a later start removes them |

Then once with a real client: add the server to Claude Code or Claude Desktop, ask for a snapshot of
example.com, quit the client, wait 10 seconds, and run:

```powershell
Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ? CommandLine -match 'uir-profile' | select ProcessId
dir $env:TEMP -Filter uir-*
```

**Pass:** both print nothing. If something is left, note the Windows and Chrome versions, how the client was
closed, and the output. A folder alone is removed by a later start of the server, once it is 10 minutes old.

## B. Attached to a visible Chrome: your tabs stay as they are

**Why not simply your everyday window.** Since version 136 Chrome ignores `--remote-debugging-port` for its
default profile. So start a second Chrome with its own folder and use it like an everyday one. While the port
is open, any program on the computer can control that Chrome: do not sign in to anything important, and close
it afterwards.

1. Start it (macOS; on Windows use the path to `chrome.exe` and the same flags):

   ```bash
   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --remote-debugging-port=9333 --user-data-dir="$HOME/uir-attach-test"
   ```

2. Open four tabs: an article scrolled halfway, a form with some text typed in and not sent, a playing video, and
   example.com. Pin the first. Leave the form in front. Note the order and the addresses.
3. Start an MCP client with the server and `UIR_CHROME_PORT=9333`.
4. Ask the agent, one at a time:

   | Ask | Expected |
   |---|---|
   | "What is on the page?" | It describes the form, and the typed text is still there |
   | "Open https://en.wikipedia.org and search for Colombo" | A new tab. The form tab keeps its address and text |
   | "Close your tab" | Only its own tab closes |
   | "Open books.toscrape.com and click the first book", while you use another tab | Your tab is not disturbed |

5. Quit the client.

**Pass:** the four tabs are still there, in the same order, at the same addresses; the text, the scroll position
and the pin are unchanged; Chrome is still running. A note for the record: did the agent's work pull a tab to the
front while you were typing?

6. Close that Chrome and delete `uir-attach-test`.

## Report

Write the result to UIR-013: versions, pass or fail for each row, and the script's output.
