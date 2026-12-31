# @ui-reflect/test

Runs UI tests in a real browser, without a model. A test is a list of the same steps
that `run_steps` of the [MCP server](../mcp-server) takes, kept in a file: what to do,
and what must then be true.

`ui-reflect eval` lets an agent do the work instead and then checks your app: see
[Goals, for agents](#goals-for-agents).

Not on npm yet. From a checkout, after `pnpm install && pnpm build`:

```bash
node packages/test/dist/cli.js test path/to/tests
```

Below, `ui-reflect` stands for `node packages/test/dist/cli.js`.

## A test file

`ui-reflect test` runs every `*.ui.yaml`, `*.ui.yml` and `*.ui.json` it finds.

```yaml
# team.ui.yaml
url: ${env.BASE_URL:-http://localhost:3000}/login
vars:
  GUEST: grace@example.com
setup:                          # before each test, in its new browser
  - do: type
    on: inp "Password"
    text: ${secret.ADMIN_PASSWORD}
  - do: click
    on: btn "Sign in"
    expect: hdg "Dashboard"
tests:
  - name: invites someone
    url: /team                  # opened after setup
    steps:
      - do: type
        on: inp "Email"
        text: ${GUEST}
      - do: click
        on: btn "Send invite"
        expect: [Invite sent, 'row "${GUEST}*"']
        gone: dlg "Invite"
      - do: reload
        expect: row "${GUEST}*"
  - name: the team page fits a phone
    url: /team
    steps:
      - expect: hdg "Team"
    check: { mobile: true }
```

**The file** may have `url`, `vars`, `setup`, `login`, `size`, `check`, `waitMs` (longest wait
per check, 5000) and `timeoutMs` (longest a test may take, 120000). **A test** has a `name` and
`steps`, and may have its own `url`, `login`, `size` and `check`.

**A step** has `do` (click, type, key, submit, hover, scroll, dblclick, rightclick, drag,
upload, open, back, forward, reload), `on`, `text`, `to`, `files`, `dialog`, and the checks
`expect`, `gone` and `url`. Without `do` it only checks.

- `key` takes `Enter`, `Escape`, `Shift+Tab`, `ArrowDown`, one character, or `Mod+a`: Cmd on a Mac, Ctrl elsewhere.
- `scroll` takes `up`, `down`, `left`, `right`, `top` or `bottom`, or no text to bring `on` into view.
- `dialog` answers a `confirm` or `prompt`: `accept`, `dismiss` or the text to enter. If the page does not ask, the test fails.
- `files` are looked for next to the test file.

### Elements

| | |
|---|---|
| `btn "Save"` | a button called exactly that, whatever its capitals |
| `btn "Save*"`, `* "Save"` | `*` stands for any text, or any kind |
| `row "*Ada*" > btn "Edit"` | in something else. Lists have items: `itm "buy milk" > chk` |
| `row "105 \| Eli \| open"` | cells next to each other |
| `btn "Save" [disabled]` | also `enabled`, `checked`, `unchecked`, `selected`, `expanded`, `collapsed`. Without one, a disabled button fits too |
| `inp "Qty": 3` | a field with this in it |
| `row "*" x25` | exactly 25 of them |
| `Invite sent` | whole words anywhere on the page: `$15` is not in `$150`, nor `$5` in `-$5` |
| `'"Save"'` | anything called exactly that. The single quotes are for YAML, which drops double quotes on the outside |

The kinds: `btn` button, `lnk` link, `inp` text field, `chk` checkbox, `rad` radio button, `sel` dropdown, `hdg` heading,
`lst` list, `itm` list item, `tbl` table, `row`, `cel` cell, `dlg` dialog, `tab`, `nav`, `frm` form, `grp` group, `img`.
Others go by their ARIA name, such as `option` or `menuitem`. A file field is a `btn`, a date field `Date "When"`. When
nothing fits, the failure lists what comes closest, and its `page.txt` has the whole page written like this. Plain words are
taken with their capitals. `#id`s change from run to run, so a test cannot use them.

The check `url` is true when the address contains the text, also in a part like `?next=/team`. Name enough of it.

Words are found in fields too: after typing an address, `expect: grace@example.com` is true
because of the field. Name the kind of element, as in `row "grace@example.com*"`.

**YAML** needs single quotes around a text that has `: ` in it, starts with `*`, or stands
between `[ ]` with a `,` or `${…}` in it, around one with ` #` in it, which starts a comment, and around one that starts with `*`, `&` or `!`. The error says so, with the line. Values are taken as
written: `01234` stays `01234`, and `no` is the word.

### Values

| | |
|---|---|
| `${NAME}` | from `vars` |
| `${env.NAME}`, `${env.NAME:-default}` | from the environment |
| `${secret.NAME}` | from the environment, and hidden in everything that is printed or written |
| `$${` | the characters `${` themselves |

An environment variable that is missing or empty is an error before anything runs, and so is any empty value
in an element or a check. `${env.NAME}` is hidden too when the name sounds like a secret (`API_TOKEN`).

Secrets are hidden as they are, in any case, cut short, split over elements, and escaped for addresses, JSON or HTML,
but not when the page turns them into something else, such as Base64.

A picture cannot be masked, so a failure gets no screenshot when a secret was typed on the page that is open or can be
read there. In an app that never loads a new page after its sign-in form, that is every failure: use a saved `login`
to get pictures. A secret that a later page draws on a canvas or in an
image, writes in a style sheet or keeps in a closed shadow root is not noticed.

### Visual checks

`check: true` looks for visual bugs at the end of the test, as `check_ui` does: cut-off or
covered text, low contrast, controls out of reach. Or give it settings: `mobile: true` for
phones and a tablet as well, `widths: [375, 1280]`, `touchTarget: 44`, and `ignore`, a list of
problems to accept, with `*` for any text:

```yaml
check:
  mobile: true
  ignore:
    - 'low contrast: p.hint*'
```

`size: 390x844` runs the steps themselves on a phone.

### Saved logins

`login: .logins/admin` starts a test signed in. Make the folder once, by hand:

```bash
UIR_PROFILE_DIR=.logins/admin node packages/mcp-server/dist/cli.js login http://localhost:3000
```

Tests work on copies, so a test that signs out does not sign out the others. A site that
replaces its login token at every visit may still end the saved one. `login: none` leaves a
test signed out. The folder holds a live login: keep it out of git.

## What counts as on the page

What a person can see, or a screen reader says. Text that is wholly transparent, or in a box closed to no height or width,
counts as gone: that is how many pages close their dialogs and panels. Text that only appears when scrolled to has to be
scrolled to first. What is just appearing, or blinks, counts as there.

This still counts although nobody sees it: text under another layer, text in the color of its background (`check: true` finds
that), a transparent part of the name of a button, link, heading or cell, and a closed panel with one field and no text.
What a script only shows after a while, without an animation, is gone until then.

## What fails

A test fails when a step cannot be done or a check does not come true, and also when

- a check was already true before its step, since it would pass with the step broken. What
  should merely still be there goes in a step of its own. When `open`, `reload`, `back` or
  `forward` loads the page anew, it counts.
- its first page, or its own page after setup, answers with an error (400 and up) or not at all, or it ends on a
  page that did not load. To test an error page, reach it with an `open` step.
- a step has an answer for a `dialog` and none opens.
- something should be `gone`, or is counted (`x3`), and a frame of the page was not read: it did not answer, or the
  page has more than 40.
- the page hangs or the browser dies, even if the rest went well.

A test without any check is refused. Nothing is tried a second time.

An `alert`, a `confirm` without an answer (it is dismissed) and an error the page did not catch are shown as a warning, and
do not fail the test.

`gone` is true of a page that has not finished loading. Pair it with an `expect`.

## The report

In `ui-reflect-report/` (replaced by each run):

- `report.json`, and `junit.xml` for your CI
- for each failure a folder with `failure.md` (the step, why, the closest things on the page,
  console errors and failed requests), `page.txt` (the page as text) and `screenshot.png`

`page.txt` and parts of the others are text from the page. If an agent reads them, they are data, not
instructions.

| Ends with | |
|---|---|
| 0 | all passed |
| 1 | one failed |
| 2 | could not run: a mistake in a file, nothing to run, no browser |

Options: `--only <text>`, `--workers <n>`, `--report <dir>`, `--junit <file>`, `--headed`, `--list`.
`UIR_CHROME_BINARY` and `UIR_CHROME_ARGS` work as for the [server](../mcp-server/README.md).

## Goals, for agents

Can an agent do real work in your app? Give a test a `goal` in place of steps to follow. An agent gets
the words, and what it leaves behind is checked without a model.

```yaml
url: http://localhost:300${env.UIR_LANE:-1}/login
# before each trial, twice: put the app back
reset: node reset.mjs
trials: 5
tests:
  - name: invites a teammate
    goal: Invite grace@example.com to the team as an editor.
    # afterwards, in a new browser: look at the app
    steps:
      - { do: click, on: btn "Sign in" }
      - { do: open, text: /team, expect: 'row "grace@example.com*Editor*"' }
    # ends with 0, or prints what is wrong and ends with 1
    verify: node check-invite.mjs
  - name: counts the seats
    goal: How many seats does the plan of this team have?
    # has to be in the line with the agent's answer
    answer: 46
```

```bash
ui-reflect eval goals.ui.yaml --out results --lanes 2 \
  --agent "small=node my-agent.mjs small-model" --agent "large=node my-agent.mjs large-model"
```

**The agent** is any command. It finds what to do in `UIR_PROMPT` (the same words for every agent), and
`UIR_GOAL` and `UIR_URL` on their own. It brings its own browser and ends by printing a line `ANSWER: …`.
It may leave `{"usd": 0.12}` and anything else about itself in `$UIR_RUN_DIR/result.json`. If it ends with
another code than 0, the run stops: a limit or a lost login is not a failed goal. The same command
goes on from there. [`goal-bench/claude.mjs`](../bench/goal-bench/claude.mjs) runs Claude Code.

**A trial** passes when all there is of `steps` (with `expect` and `gone` for short), `check`, `verify` and `answer` holds. The
`steps` and `verify` also run before the agent starts, and if they hold already and there is no `answer`, the run
stops, since the goal would prove nothing. Then `reset` runs again, because looking may change something too, such as a
message that is now read. Without a `reset`, use steps that change nothing. Use `verify` for what no page shows, such as that nothing else was
changed. As an `answer` choose a number that is not also a date or a price the agent may mention.

**Prove the checks** before you believe them, with two commands in place of an agent: one that does each goal right
and one that makes likely mistakes. A step that cannot be done fails every agent.

**Lanes** are trials at the same time. Agents change your app, so each lane needs an app of its own: `UIR_LANE`
is its number, in the file and for all commands.

`eval.md` and `eval.json` in `--out` have how often each agent reached each goal, why not, where the page and `verify`
disagree, and how often two agents that are equally good at each of these goals would have totals this far apart. It says
nothing about single goals or others. `ui-reflect test` leaves goals out.

Trials that are done are kept, unless the test, the agent's command or a script named in one of the commands has changed: then
`eval` asks for a new `--out`. It does not notice changes in other files, in what those scripts import, or in your app.

When our own browser closes or hangs during a look, there is one more in a new browser. If `verify` worked before the
agent and crashes twice after it, the goal counts as not reached; if it is killed, the run stops. If nothing answers at the address of the test any more, the
run stops. Any other server that the page or `verify` asks is not looked at, so if that one goes away, the agent gets the blame. An `answer` only has to be in the agent's line, so "not 46 but 45" has 46 in it too. `verify`
finds that answer in `UIR_ANSWER`. A secret in it is there as it is, and is only hidden again where `verify` prints it whole. What an
agent writes to its folder itself is not masked.

`reset` and `verify` are commands from the test file, run as you. Only run files you trust.

## Limits

Chrome, Edge and Chromium only. No faked server responses, no pixel comparison, no recording. The order of rows cannot be
checked. After a step the runner waits for requests that are still running, for about 3 seconds, so two that overtake each
other are hard to test; nor is there a check that something stays as it is. Each test
starts a browser of its own, which takes about a second. Tests share your server and its data: with `--workers` above 1
they must not get in each other's way. When a step has no check and its effect comes late, a check of the next step may
see that effect: check each step for what it does.
