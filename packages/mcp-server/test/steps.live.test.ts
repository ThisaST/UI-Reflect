import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { live, type Live } from "./live.js";

let l: Live;
beforeAll(async () => void (l = await live()), 40_000);
afterAll(() => l?.stop());
const T = 25_000;

const TODO = `<label>New <input id=n></label><button id=a onclick="setTimeout(()=>{if(n.value){u.insertAdjacentHTML('beforeend','<li>'+n.value+' <button onclick=this.parentNode.remove()>Remove</button></li>');c.textContent=u.children.length+' items';n.value=''}},300)">Add</button><ul id=u aria-label=List></ul><p id=c>0 items</p>`;

describe("run_steps", () => {
  it("does a whole flow in one call and reports the sum of it", async () => {
    await l.open(TODO);
    const r = await l.session.steps([
      { do: "type", on: 'inp "New"', text: "milk" },
      { do: "click", on: 'btn "Add"', expect: ["1 items", "milk"] },
      { do: "type", on: 'inp "New"', text: "eggs" },
      { do: "click", on: 'btn "Add"', expect: ["itm x2"] },
      { do: "click", on: 'itm "*" > btn "Remove"', expect: ["1 items"] },
    ]);
    // Two Remove buttons: it must ask, not guess.
    expect(r).toMatchObject({ ok: false, ran: 4, failed: { step: 5 } });
    expect(r.failed!.why).toMatch(/2 elements fit: #\w+, #\w+/);
    expect(r.changes).toContain("milk");
    expect(r.changes).toContain("2 items");
  }, T);
  it("stops at the first check that does not come true, with what was there", async () => {
    await l.open(TODO);
    const r = await l.session.steps([{ do: "click", on: 'btn "Add"', expect: ["1 items"] }, { do: "click", on: 'btn "Nope"' }], 500);
    expect(r).toMatchObject({ ok: false, ran: 0, failed: { step: 1 } });
    expect(r.failed!.closest!.join()).toContain("0 items");
  }, T);
  it("knows table rows by the line the snapshot prints, and shows rows when none fits", async () => {
    await l.open(`<table><tr><th>Team</th><th>Type</th><th>Days</th></tr><tr><td>Dept 2</td><td>Sick leave</td><td>5.0</td></tr><tr><td>Dept 3</td><td>Sick leave</td><td><b>1.0</b></td></tr></table>`);
    const page = await l.session.snapshot();
    expect(JSON.stringify(page)).toContain("row Dept 2 | Sick leave | 5.0");
    expect((await l.session.steps([{ expect: ['row "Dept 2 | Sick leave*"', 'row "Dept 3 | Sick leave | 1.0"'] }], 300)).ok).toBe(true);
    const r = await l.session.steps([{ expect: ['row "Dept 2 | Sick leave | 6.0"'] }], 200);
    expect(r.ok).toBe(false);
    expect(r.failed!.closest![0]).toBe('row "Dept 2 | Sick leave | 5.0"');
  }, T);
  it("does not take 13 items for 3 items, and flags checks that were already true", async () => {
    await l.open(`<p>13 items</p><button>Go</button>`);
    expect((await l.session.steps([{ expect: ["3 items"] }], 200)).ok).toBe(false);
    const r = await l.session.steps([{ do: "click", on: 'btn "Go"', expect: ["13 items"] }]);
    expect(r.ok).toBe(true);
    expect(r.already).toEqual(["step 1: 13 items"]);
  }, T);
  it("checks state, value, count, absence and address, across navigations", async () => {
    await l.open(`<label>Email <input oninput="b.disabled=!this.value"></label><button id=b disabled>Send</button><a href="/inner?case=s">Next</a>`);
    const r = await l.session.steps([
      { expect: ['btn "Send" [disabled]'] },
      { do: "type", on: 'inp "Email"', text: "a@b.co", expect: ['btn "Send" [enabled]', 'inp "Email": a@b.co', "lnk x1"] },
      { do: "click", on: 'lnk "Next"', expect: ['btn "Go"'], gone: ['inp "Email"'], url: "/inner" },
      { do: "back", expect: ['btn "Send"'] },
    ]);
    expect(r).toMatchObject({ ok: true, ran: 4 });
    expect(r.page).toContain("Send");
  }, T);
  it("finds something inside the folded part of a long list", async () => {
    await l.open(`<ul>${Array.from({ length: 30 }, (_, i) => `<li><button onclick="rec(${i})">Item ${i}</button></li>`).join("")}</ul>`);
    expect((await l.session.steps([{ do: "click", on: 'btn "Item 27"' }])).ok).toBe(true);
  }, T);
  it("names the check that never came true, not a message that faded meanwhile", async () => {
    await l.open(`<button onclick="t.textContent='Saved';setTimeout(()=>t.textContent='',600)">Save</button><p id=t></p><p>Draft</p>`);
    const why = async (step: object) => (await l.session.steps([{ do: "click", on: 'btn "Save"', ...step }], 1500)).failed!.why;
    expect(await why({ expect: ["Saved", "Published"] })).toBe("not true after 1.5 s: Published");
    expect(await why({ expect: ["Saved"], gone: ["Draft"] })).toBe("still on the page after 1.5 s: Draft");
    expect(await why({ expect: ["Saved"], url: "/elsewhere" })).toMatch(/did not come to contain \/elsewhere/);
  }, T);
  it("rejects a malformed plan before doing any of it", async () => {
    await l.open(TODO);
    await expect(l.session.steps([{ do: "click", on: 'btn "Add"' }, { expect: ['btn "Add" [wobbly]'] }])).rejects.toThrow("unknown state");
  }, T);
});

describe("check_ui", () => {
  const css = `<style>body{font:16px sans-serif;margin:16px;background:#fff;color:#111}button{padding:8px 14px}</style>`;
  it("finds each planted bug and names the element", async () => {
    await l.open(`${css}
      <div class="price" style="width:60px;overflow:hidden;white-space:nowrap">A very long price label</div>
      <div class="badge" style="width:50px;background:#eee;white-space:nowrap">Overflowing badge text</div>
      <p class="pale" style="color:#bbb">Hard to read</p>
      <div style="position:relative;height:40px"><button class="one" style="position:absolute;left:0">First</button><button class="two" style="position:absolute;left:30px">Second</button></div>
      <div style="position:relative;height:40px"><span class="t1" style="position:absolute;top:0;left:0">Total 100</span><span class="t2" style="position:absolute;top:4px;left:10px">Shipping</span></div>
      <img class="logo" src="/missing.png" alt="Logo" width=40 height=40>
      <button class="bare"></button><div class="wide" style="width:3000px;height:4px;background:#ccc"></div>`);
    const { issues } = await l.session.check();
    for (const want of [/text cut off: div\.price/, /text overflows its box: div\.badge/, /low contrast: p\.pale/, /controls overlap: button\.one "First" #\w+ and button\.two "Second" #\w+/, /text on top of text: span\.t1.*span\.t2/, /broken image: img\.logo/, /no accessible name: btn/, /page scrolls sideways: div\.wide/]) expect(issues).toMatch(want);
  }, T);
  it("stays quiet on a sound page, menus and dialogs included", async () => {
    await l.open(`${css}<header style="position:sticky;top:0;background:#fff"><nav><a href=#>Home</a> <a href=#>Docs</a></nav></header>
      <h1>Orders</h1><p>Read the <a href=#>guide</a> first.</p><label>Name <input></label><label><input type=checkbox> Agree to it</label>
      <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Skip to content please</span>
      <table><tr><th>Id<th>Total</tr><tr><td>1<td>9</tr></table><div style="overflow:auto;width:200px"><div style="width:600px">wide but scrollable content in here</div></div>
      <div style="width:300px"><div style="float:right;width:120px;height:60px">Floated note</div><p>Some text that wraps around the floated note and <a href=#>a link that is itself long enough to wrap</a> then <a href=#>another one</a> right after it.</p></div>
      <button>Save</button><dialog id=d><p>Sure?</p><button>Yes</button></dialog>`);
    expect((await l.session.check()).issues).toBe("none found");
  }, T);
  it("reports which widths are broken and puts the size back", async () => {
    await l.open(`${css}<meta name=viewport content="width=device-width"><p id=w>x</p><div style="width:600px;background:#eee">Fixed width card</div><script>w.textContent=innerWidth</script>`);
    const { issues } = await l.session.check({ widths: [375, 1280] });
    expect(issues).toMatch(/^at 375px: page scrolls sideways/m);
    expect(issues).not.toMatch(/1280/);
  }, T);
});

describe("describe_element", () => {
  it("names the component and file that rendered an element", async () => {
    const ir = await l.open(`<button id=b>Save</button><script>function SaveButton(){}b.__reactFiber$x={type:"button",_debugSource:{fileName:"/src/SaveButton.tsx",lineNumber:12},return:{type:SaveButton}}</script>`);
    const id = /#(\w+)$/m.exec(ir.split("\n").find((x) => x.includes("Save"))!)![1]!;
    expect((await l.session.describe(id)).source).toEqual({ framework: "react", component: "SaveButton", file: "/src/SaveButton.tsx:12" });
  }, T);
});

describe("text as a person reads it", () => {
  it("names a removed row by its text, and takes check as a step", async () => {
    await l.open(`<button onclick="r.remove()">Drop</button><table><tr id=r><td>Ada</td><td>Paid</td></tr><tr><td>Bob</td><td>Due</td></tr><tr><td>Eve</td><td>Due</td></tr></table>`);
    const r = await l.session.steps([{ do: "click", on: 'btn "Drop"' }, { do: "check", gone: ["Ada"] }]);
    expect(r).toMatchObject({ ok: true, changes: expect.stringContaining('- row "Ada"') });
    expect((await l.session.steps([{ do: "check", on: 'btn "Nope"' }], 0)).ok).toBe(false);
    await expect(l.session.steps([{ do: "check" }])).rejects.toThrow("step 1 neither");
    await expect(l.session.steps([{ on: 'btn "Drop"', text: "x" }])).rejects.toThrow("no action");
  }, T);
  it("reads a sentence of several texts in a wrapper that Chrome leaves out", async () => {
    // Added later, as a framework does: only then does Chrome keep the wrapper, as an ignored node.
    await l.open(`<footer id=o></footer><button onclick="const s = document.createElement('span'); s.style.float = 'left'; s.append('2', ' ', 'items', ' left'); o.append(s)">Go</button>`);
    expect((await l.session.steps([{ do: "click", on: 'btn "Go"', expect: ["2 items left"] }], 500)).ok).toBe(true);
  }, T);

  it("joins text a framework split, and does not repeat a field's value", async () => {
    const ir = await l.open(`<p id=p></p><label>Find <input value=ada></label><script>p.append("0"," orders")</script>`);
    expect(ir).toMatch(/^\s*0 orders$/m);
    expect(ir.match(/ada/g)).toHaveLength(1);
    expect((await l.session.steps([{ expect: ["0 orders"] }])).ok).toBe(true);
  }, T);
  it("checks and describes text beyond what a snapshot line shows", async () => {
    const long = "word ".repeat(40) + "needle";
    const ir = await l.open(`<a href=#>${long}</a>`);
    expect(ir).not.toContain("needle");
    expect((await l.session.steps([{ expect: ["needle"] }])).ok).toBe(true);
    expect((await l.session.describe(/#(\w+)$/m.exec(ir)![1]!)).node.name).toBe(long);
  }, T);
});

describe("checks go by what a person can see", () => {
  const hidden: [string, string][] = [
    ["a transparent part", `<div style="opacity:0;pointer-events:none"><p>Saved</p></div>`],
    ["a transparent text", `<p style="opacity:0">Saved</p>`],
    ["a panel without height", `<div style="overflow:hidden;height:0">Saved</div>`],
    ["a panel without width", `<div style="overflow:hidden;width:0;white-space:nowrap">Saved</div>`],
    ["something placed in a closed panel", `<div style="overflow:hidden;height:0;position:relative"><p style="position:absolute;top:0">Saved</p></div>`],
    ["what is fixed to the window by a closed box that holds it", `<div style="overflow:hidden;height:0;transform:translateX(0)"><p style="position:fixed;top:0">Saved</p></div>`],
    ["the text of a closed box fixed to the window", `<div style="position:fixed;top:0;overflow:hidden;height:0">Saved</div>`],
    ["a transparent part of a sentence", `<p>Page two <span style="opacity:0">Saved</span></p>`],
    ["what only spins while it is transparent", `<style>@keyframes s{to{rotate:1turn}}</style><p style="opacity:0;animation:s 1s infinite">Saved</p>`],
    ["what has faded out for good", `<style>@keyframes o{to{opacity:0}}</style><p style="animation:o 1ms forwards">Saved</p>`],
    ["a frame in a transparent part", `<div style="opacity:0"><iframe srcdoc="<p>Saved</p>"></iframe></div>`],
  ];
  it.each(hidden)("not %s", async (_, html) => {
    await l.open(`<h1>Page</h1><button>Other</button>${html}`);
    const r = await l.session.steps([{ expect: ["Page"], gone: ["Saved"] }, { expect: ["Saved"] }], 0);
    expect(r).toMatchObject({ ok: false, ran: 1, failed: { step: 2, why: expect.stringContaining("nobody can see it") } });
  }, T);

  const shown: [string, string, string][] = [
    ["a field that something else is drawn for", `<label><input type=checkbox checked style="opacity:0">Agree</label>`, 'chk "Agree" [x]'],
    ["the same in a wrapper of its own", `<label><span style="opacity:0"><input type=checkbox checked></span>Agree</label>`, 'chk "Agree" [x]'],
    ["an open dialog in a transparent part", `<div style="opacity:0"><dialog id=d>Saved</dialog></div><script>d.showModal()</script>`, "Saved"],
    ["an open popover in a closed box", `<div style="overflow:hidden;height:0;position:relative"><div popover id=d style="position:absolute">Saved</div></div><script>d.showPopover()</script>`, "Saved"],
    ["text after a transparent one", `<p id=p><span style="opacity:0">x </span>Saved</p>`, "Saved"],
    ["what is about to appear", `<style>@keyframes f{from{opacity:0}}</style><p style="animation:f .3s 20s both">Saved</p>`, "Saved"],
    ["what a script is about to let appear", `<p id=p>Saved</p><script>p.animate([{opacity:0},{opacity:1}],{delay:20000,duration:300,fill:"both"})</script>`, "Saved"],
    ["what blinks a number of times", `<style>@keyframes b{to{opacity:0}}</style><p style="opacity:0;animation:b 1s steps(1) 200">Saved</p>`, "Saved"],
    ["a message fixed to the window from a box without height", `<div style="overflow:hidden;height:0"><p style="position:fixed;top:0">Saved</p></div>`, "Saved"],
    ["a message placed outside a box that does not hold it", `<div style="overflow:hidden;height:0"><p style="position:absolute;top:0">Saved</p></div>`, "Saved"],
    ["what sticks out of a box without height", `<div style="height:0">Saved</div>`, "Saved"],
    ["what blinks, also while it is dark", `<style>@keyframes b{to{opacity:0}}</style><p style="opacity:0;animation:b 1s steps(1) infinite">Saved</p>`, "Saved"],
    ["text for a screen reader", `<p style="position:absolute;width:1px;height:1px;overflow:hidden">Saved</p>`, "Saved"],
    ["a page whose body has no height", `<style>body{height:0;overflow:hidden}</style><p>Saved</p>`, "Saved"],
  ];
  it.each(shown)("but %s", async (_, html, want) => {
    await l.open(html);
    expect(await l.session.steps([{ expect: [want] }], 0)).toMatchObject({ ok: true });
    expect((await l.session.steps([{ gone: [want] }], 0)).ok).toBe(false);
  }, T);

  // More faint things than are asked about one by one.
  const many = `<style>.f{opacity:0;transition:opacity .2s}</style><ul>${"<li>Row <button class=f>Edit</button></li>".repeat(250)}</ul>`;
  const fade = (el: string) => `${el}.animate([{opacity:0},{opacity:1}],{delay:20000,duration:300,fill:"both"})`;
  it.each([
    ["in the page", `<p id=p>Saved</p><script>${fade("p")}</script>`],
    ["in a closed shadow root", `<div id=h></div><script>const s=h.attachShadow({mode:"closed"});s.innerHTML="<p>Saved</p>";${fade("s.firstChild")}</script>`],
    ["in open shadow roots", `<div id=h></div><script>const s=h.attachShadow({mode:"open"});s.innerHTML="<div></div>";const u=s.firstChild.attachShadow({mode:"open"});u.innerHTML="<p>Saved</p>";${fade("u.firstChild")}</script>`],
    ["in a frame", `<iframe srcdoc='<p id=p>Saved</p><script>${fade("p")}</script>'></iframe>`],
    ["by a script beside many that pulse", `<style>@keyframes u{to{opacity:.5}}.u{animation:u 1s infinite alternate}</style>${"<i class=u>.</i>".repeat(250)}<p id=p>Saved</p><script>${fade("p")}</script>`],
    ["beside many that pulse", `<style>@keyframes u{to{opacity:.5}}.u{animation:u 1s infinite alternate}@keyframes f{from{opacity:0}}</style>${"<i class=u>.</i>".repeat(250)}<p style="animation:f .3s 20s both">Saved</p>`],
  ])("sees what is about to appear %s, on a page with many faint buttons", async (_, html) => {
    await l.open(many + html);
    expect(await l.session.steps([{ expect: ["Saved"] }], 0)).toMatchObject({ ok: true });
    expect((await l.session.steps([{ gone: ["Saved"] }], 0)).ok).toBe(false);
  }, T);

  it("does not see the rest there", async () => {
    await l.open(`${many}<p style="opacity:0">Saved</p><p id=p>Left</p><script>p.animate([{opacity:1},{opacity:0}],{duration:50,fill:"both"})</script>`);
    expect(await l.session.steps([{ expect: ["Row"], gone: ["Saved", "Left"] }], 1000)).toMatchObject({ ok: true });
  }, T);

  it("sees a dialog close and open that only fades", async () => {
    await l.open(`<style>.closed{opacity:0;pointer-events:none}</style><button onclick="d.className='closed'">Close</button><button onclick="d.className=''">Open</button><div role=dialog aria-label=Notice id=d>Paid</div>`);
    const r = await l.session.steps([{ do: "click", on: 'btn "Close"', gone: ['dlg "Notice"', "Paid"] }, { do: "click", on: 'btn "Open"', expect: ['dlg "Notice"', "Paid"] }], 1000);
    expect(r.ok).toBe(true);
    expect(r.already).toBeUndefined();
  }, T);
});

describe("nothing is taken for something like it", () => {
  it("does not find an amount in its negative", async () => {
    await l.open(`<p>Balance -$5</p><p>Change \u22127</p><p>Items 3-9</p><p>pre-$4 deal</p><p>10%-20%</p><p>10€-20€</p><h2>Loss</h2><p>-$ 6</p>`);
    for (const [want, ok] of [["$5", false], ["5", false], ["-$5", true], ["7", false], ["\u22127", true], ["9", true], ["$4", true], ["$5*", false], ["20%", true], ["$ 6", false], ["20€", true]] as const) {
      expect([want, (await l.session.steps([{ expect: [want] }], 0)).ok]).toEqual([want, ok]);
    }
  }, T);

  it("does not press what has the words in it when a text is called exactly that", async () => {
    await l.open(`<button onclick="o.textContent='deleted'">Delete Trim bowls</button> <span ondblclick="o.textContent='renamed'">Trim bowls</span><p id=o>idle</p><a href=#a><b>Oak tray</b><i>new</i></a>`);
    const r = await l.session.steps([{ do: "click", on: "Trim bowls" }], 0);
    expect(r).toMatchObject({ ok: false, failed: { why: expect.stringContaining("2 elements fit") } });
    expect(r.failed!.fit!.join()).toContain("Delete Trim bowls");
    expect((await l.session.steps([{ do: "dblclick", on: '"Trim bowls"', expect: ["renamed"] }], 500)).ok).toBe(true);
    // A text in the only thing to press is no reason to doubt.
    expect((await l.session.steps([{ do: "click", on: "Oak tray", url: "#a" }], 500)).ok).toBe(true);
  }, T);

  it("still takes a control by the words it begins with, or that stand beside it", async () => {
    await l.open(`<label for=e>Email<span>*</span></label><input id=e><h2>Inbox</h2><button onclick="o.textContent='open'">Inbox 3</button><p id=o>idle</p><label for=n>Get the <b>Newsletter</b></label><input type=checkbox id=n>`);
    const r = await l.session.steps([{ do: "type", on: "Email", text: "a@b.co" }, { do: "click", on: "Inbox", expect: ["open"] }, { do: "click", on: "Newsletter", expect: ['chk "*Newsletter" [x]'] }], 500);
    expect(r).toMatchObject({ ok: true, ran: 3 });
  }, T);

  it("says when an answer to a dialog was not asked for", async () => {
    await l.open(`<button onclick="o.textContent='gone'">Quiet</button><button onclick="o.textContent=confirm('Sure?')?'yes':'no'">Asks</button><p id=o>idle</p>`);
    const r = await l.session.steps([{ do: "click", on: 'btn "Asks"', dialog: "accept", expect: ["yes"] }, { do: "click", on: 'btn "Quiet"', dialog: "accept", expect: ["gone"] }], 500);
    expect(r).toMatchObject({ ok: true, unasked: ["step 2: no dialog opened to answer"] });
  }, T);
});
