<script setup lang="ts">
import { ref } from "vue";
import { withBase } from "vitepress";

// What get_ui_snapshot returned for public/demo.html, line by line. `on` ties a
// line to the part of the page it came from.
const lines = [
  { text: 'doc "Invite teammates" [f]' },
  { text: "  main" },
  { text: '    hdg "Invite teammates"', on: "title" },
  { text: "    They get an email with a link to join.", on: "intro" },
  { text: "    frm" },
  { text: "      Email", on: "email" },
  { text: '      inp "Email"', id: "#g8", on: "email" },
  { text: "      Role", on: "role" },
  { text: '      sel "Role": Member', id: "#g12", on: "role" },
  { text: '        option "Member" [selected]', id: "#g14", on: "role" },
  { text: '        option "Admin"', id: "#g15", on: "role" },
  { text: '        option "Viewer"', id: "#g16", on: "role" },
  { text: '      chk "Send a welcome note"', id: "#g17", on: "note" },
  { text: '      btn "Add"', id: "#g18", on: "add" },
  { text: '      btn "Send invites" [disabled]', id: "#g19", on: "send" },
];
const on = ref("send");

const command = "claude mcp add ui-reflect -- npx -y @ui-reflect/mcp-server";
const copied = ref(false);
async function copy() {
  try {
    await navigator.clipboard.writeText(command);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1600);
  } catch {
    // Not allowed here: the text can still be selected.
  }
}
</script>

<template>
  <div class="home">
    <section class="hero">
      <div class="in">
        <div class="say">
          <h1>Web pages as text an agent can use</h1>
          <p>
            UI-Reflect is an MCP server. It gives an AI agent any web page as short text, lets it click and type with real
            input, and tells it what changed.
          </p>
          <div class="cmd">
            <code><template v-for="w in command.split(' ')" :key="w"><span>{{ w }}</span>{{ " " }}</template></code>
            <button type="button" @click="copy">{{ copied ? "Copied" : "Copy" }}</button>
          </div>
          <p class="links">
            <a class="main" :href="withBase('/guide/getting-started')">Get started</a>
            <a href="https://github.com/ThisaST/UI-Reflect">GitHub</a>
          </p>
        </div>

        <div class="pair">
          <div class="page" aria-hidden="true">
            <b :class="{ hit: on === 'title' }" @mouseenter="on = 'title'">Invite teammates</b>
            <span :class="{ hit: on === 'intro' }" @mouseenter="on = 'intro'">They get an email with a link to join.</span>
            <div :class="{ hit: on === 'email' }" @mouseenter="on = 'email'"><strong>Email</strong><i></i></div>
            <div :class="{ hit: on === 'role' }" @mouseenter="on = 'role'"><strong>Role</strong><i>Member</i></div>
            <span class="note" :class="{ hit: on === 'note' }" @mouseenter="on = 'note'"><i></i>Send a welcome note</span>
            <p>
              <em :class="{ hit: on === 'add' }" @mouseenter="on = 'add'">Add</em>
              <em class="off" :class="{ hit: on === 'send' }" @mouseenter="on = 'send'">Send invites</em>
            </p>
          </div>
          <div class="text" role="img" aria-label="The same page as UI-Reflect gives it to an agent: one line for each element, with an id on each one that can be used.">
            <div v-for="l in lines" :key="l.text" :class="{ hit: l.on === on }" @mouseenter="l.on && (on = l.on)">{{ l.text }}<template v-if="l.id">{{ " " }}<u>{{ l.id }}</u></template></div>
          </div>
          <p class="cap">A small form, and what an agent reads instead of a screenshot. Point at either side to find the other.</p>
        </div>
      </div>
    </section>

    <section class="in three">
      <div>
        <h2>Read</h2>
        <p>One line for each element, in the page's own order. Whatever can be used ends in an id.</p>
        <a :href="withBase('/guide/reading')">Read a page</a>
      </div>
      <div>
        <h2>Use</h2>
        <p>Real mouse and keyboard events. Each action answers with what changed, or an error that says why it could not happen.</p>
        <a :href="withBase('/guide/acting')">Use a page</a>
      </div>
      <div>
        <h2>Check</h2>
        <p>Finds cut-off text, covered buttons, low contrast and sideways scrolling, at any screen width.</p>
        <a :href="withBase('/guide/checking')">Check a page</a>
      </div>
    </section>

    <section class="proof">
      <div class="in">
        <div>
          <h2>Half the tokens of Playwright's ARIA snapshot</h2>
          <p>
            Median of 18 live pages, 26 December 2026: 50.5% fewer as an agent receives it, 46.3% with every list written out.
            It varies a lot by page, and we publish where it loses.
          </p>
          <a :href="withBase('/results')">See the results</a>
        </div>
        <ul aria-label="Tokens saved against Playwright's ARIA snapshot">
          <li><span>Hacker News</span><i><b style="width: 95.1%"></b></i>95%</li>
          <li><span>Wikipedia, Internet</span><i><b style="width: 70.4%"></b></i>70%</li>
          <li><span>MDN, HTML</span><i><b style="width: 56.1%"></b></i>56%</li>
          <li><span>Playwright docs</span><i><b style="width: 41.2%"></b></i>41%</li>
          <li><span>A plain web form</span><i><b style="width: 11.9%"></b></i>12%</li>
        </ul>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home { font-size: 17px; line-height: 1.55; }
.in { max-width: 1240px; margin: 0 auto; padding: 0 24px; }
.home h1, .home h2 { letter-spacing: -0.02em; text-wrap: balance; }
.home a { font-weight: 600; text-decoration: underline; text-underline-offset: 4px; }

.hero { background: var(--uir-field); color: #fff; padding: 64px 0 56px; }
.hero .in { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 56px; align-items: center; }
.hero h1 { font-size: clamp(34px, 4.4vw, 52px); font-weight: 800; line-height: 1.05; margin-bottom: 20px; }
.say > p { max-width: 34em; }
.cmd { display: flex; align-items: stretch; margin: 28px 0 24px; background: #fff; color: #10131a; border-radius: 10px; overflow: hidden; }
.cmd code { flex: 1; min-width: 0; padding: 13px 16px; font: 14px/1.5 var(--vp-font-family-mono); overflow-wrap: anywhere; }
.cmd span { white-space: nowrap; }
.cmd button { flex: none; min-width: 84px; padding: 0 16px; background: var(--uir-mark); color: #10131a; font-weight: 700; }
.cmd button:focus-visible { outline: 3px solid #10131a; outline-offset: -5px; }
.links { display: flex; align-items: center; gap: 24px; }
.links .main { background: #fff; color: #0a3fb8; padding: 10px 20px; border-radius: 10px; text-decoration: none; }
.hero a:focus-visible { outline: 3px solid var(--uir-mark); outline-offset: 3px; }

.pair { display: grid; grid-template-columns: minmax(0, 9fr) minmax(0, 13fr); }
.page { background: #fff; color: #10131a; border-radius: 14px 0 0 14px; padding: 22px 18px; font-size: 14px; display: flex; flex-direction: column; gap: 8px; }
.page > * { padding: 4px 6px; border-radius: 6px; cursor: default; }
.page > b { font-size: 19px; line-height: 1.2; }
.page > span { color: #4a5160; }
.page strong { display: block; margin-bottom: 3px; }
.page div i { display: block; height: 34px; border: 1px solid #8a92a3; border-radius: 7px; padding: 5px 10px; font-style: normal; background: #fff; }
.page .note { display: flex; align-items: center; gap: 8px; color: inherit; }
.page .note i { flex: none; width: 17px; height: 17px; border: 1px solid #8a92a3; border-radius: 4px; background: #fff; }
.page > p { display: flex; flex-wrap: wrap; gap: 8px; }
.page em { font-style: normal; font-weight: 600; padding: 7px 12px; border-radius: 7px; border: 1px solid #0a4fe0; color: #0a4fe0; }
.page em.off { background: #e3e6ec; border-color: #e3e6ec; color: #5a6170; }
.page .hit { box-shadow: 0 0 0 3px var(--uir-mark); }
.text { background: #10131a; color: #e8ebf2; border-radius: 0 14px 14px 0; padding: 20px 0; font: 13px/1.75 var(--vp-font-family-mono); overflow-x: auto; }
.text div { white-space: pre; padding: 0 16px; min-width: max-content; }
.text u { text-decoration: none; color: #8db1ff; }
.text .hit { background: var(--uir-mark); color: #10131a; }
.text .hit u { color: #0a3fb8; font-weight: 700; }
.cap { grid-column: 1 / -1; margin-top: 14px; font-size: 14px; color: #dbe5ff; }

.three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 40px; padding-top: 64px; padding-bottom: 64px; }
.home h2 { font-size: 26px; font-weight: 750; line-height: 1.15; margin-bottom: 10px; }
.three p, .proof p { color: var(--vp-c-text-2); margin-bottom: 14px; }
.three a, .proof a { color: var(--vp-c-brand-1); }

.proof { background: var(--vp-c-bg-alt); padding: 64px 0; }
.proof .in { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 56px; align-items: center; }
.proof h2 { font-size: clamp(26px, 3vw, 36px); }
.proof ul { list-style: none; padding: 0; margin: 0; }
.proof li { display: grid; grid-template-columns: 10em minmax(0, 1fr) 3em; gap: 14px; align-items: center; padding: 7px 0; font-variant-numeric: tabular-nums; font-weight: 600; }
.proof li span { font-weight: 400; }
.proof li i { height: 22px; background: var(--vp-c-default-soft); border-radius: 4px; overflow: hidden; }
.proof li b { display: block; height: 100%; background: var(--vp-c-brand-3); }

@media (max-width: 1080px) {
  .hero .in, .proof .in { grid-template-columns: minmax(0, 1fr); gap: 40px; }
}
@media (max-width: 720px) {
  .hero { padding: 40px 0; }
  .three { grid-template-columns: minmax(0, 1fr); gap: 32px; padding-top: 44px; padding-bottom: 44px; }
  .proof { padding: 44px 0; }
}
@media (max-width: 620px) {
  .pair { grid-template-columns: minmax(0, 1fr); }
  .page { border-radius: 14px 14px 0 0; }
  .text { border-radius: 0 0 14px 14px; font-size: 12px; }
  .proof li { grid-template-columns: 7.5em minmax(0, 1fr) 2.8em; gap: 10px; font-size: 15px; }
}
</style>
