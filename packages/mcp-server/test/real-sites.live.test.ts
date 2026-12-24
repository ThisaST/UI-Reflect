/** What real sites do that the tidy fixtures did not. Each case was found on a live site. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { live, refFor, type Live } from "./live.js";

let l: Live;
beforeAll(async () => void (l = await live()), 40_000);
afterAll(() => l?.stop());
const T = 25_000;
const lineOf = (ir: string, text: string) => ir.split("\n").findLast((x) => x.includes(text)) ?? "";

describe("things to press without a role", () => {
  it("gives an id to what a script, the hand cursor or draggable makes usable", async () => {
    const ir = await l.open(`
      <table><tr><td>Ada</td><td><a onclick="rec('deleted')">Delete</a></td></tr></table>
      <div id=late>Listener</div><script>late.addEventListener('click',()=>rec('late'))</script>
      <div><div style="cursor:pointer"><span>Delegated</span></div></div>
      <div draggable=true>Card</div><p onclick="rec('para')">Paragraph</p>`);
    for (const t of ["Delete", "Listener", "Delegated", "Card", "Paragraph"]) expect(lineOf(ir, t), t).toMatch(/#[a-z]+\d+$/);
    await l.session.perform({ id: refFor(ir, "Delete"), action: "click" });
    await l.session.perform({ id: refFor(ir, "Listener"), action: "click" });
    expect(l.records()).toEqual(["deleted", "late"]);
  }, T);
  it("gives none to plain text, regions that only listen, or parts of a control", async () => {
    const ir = await l.open(`
      <div id=app><h1>Title</h1><p>Plain text</p><button style="cursor:pointer"><span style="cursor:pointer">Save</span></button>
      <a href="/x"><b>Link text</b> more</a><label style="cursor:pointer">Name <input></label></div>
      <script>app.addEventListener('click',()=>{});document.body.addEventListener('click',()=>{})</script>`);
    expect(ir.match(/#[a-z]+\d+/g), ir).toHaveLength(3);
  }, T);
  it("tells a row from the control in it", async () => {
    const ir = await l.open(`<table><tr style="cursor:pointer" onclick="rec('row')"><td>Ada Lovelace, London</td><td><button onclick="event.stopPropagation();rec('edit')">Edit</button></td></tr><tr><td>x</td><td>y</td></tr></table>`);
    const row = /row.*#([a-z]+\d+)/.exec(ir)![1]!;
    await l.session.perform({ id: row, action: "click" });
    await l.session.perform({ id: refFor(ir, "Edit"), action: "click" });
    expect(l.records()).toEqual(["row", "edit"]);
  }, T);
  it("offers the label when its own field is not drawn", async () => {
    const ir = await l.open(`<label for=c>Accept terms</label><input id=c type=checkbox style="display:none" onchange="rec(this.checked)">`);
    await l.session.perform({ id: refFor(ir, "Accept terms"), action: "click" });
    expect(l.records()).toEqual(["true"]);
  }, T);
  it("leaves out what is hidden behind a dialog", async () => {
    const ir = await l.open(`<div onclick="rec(1)" style="cursor:pointer">Behind</div><div aria-hidden=true><div onclick="rec(2)">Hidden</div></div><dialog id=d><p>Hi</p></dialog><script>d.showModal()</script>`);
    expect(ir).not.toMatch(/Behind|Hidden/);
  }, T);
  it("finds them in frames, also from another site", async () => {
    await l.open(`<div onclick="o.textContent='pressed'">Press me</div><p id=o></p>`);
    const url = new URL((await l.session.listTabs()).tabs[0]!.url).pathname;
    for (const host of ["", "{{other}}"]) {
      const ir = await l.open(`<iframe src="${host}${url}" width=300 height=90></iframe>`);
      const r = await l.session.perform({ id: refFor(ir, "Press me"), action: "click" });
      expect(r.changes).toContain("pressed");
    }
  }, T);
});

describe("fields", () => {
  it("shows an editor without a role as a field, and only once", async () => {
    const ir = await l.open(`<div contenteditable>Hello <b>you</b></div>`);
    expect(ir.match(/#[a-z]+\d+/g)).toHaveLength(1);
    const r = await l.session.steps([{ do: "type", on: "inp", text: "Bye", expect: ["Bye"], gone: ["Hello"] }]);
    expect(r.failed).toBeUndefined();
  }, T);
  it("still knows a field by `inp` when it turned into a combobox", async () => {
    await l.open(`<input aria-label=Search oninput="this.setAttribute('role','combobox')" onkeydown="event.key==='Enter'&&rec(this.value)">`);
    const r = await l.session.steps([{ do: "type", on: 'inp "Search"', text: "Turing" }, { do: "submit", on: 'inp "Search"' }]);
    expect(r.failed).toBeUndefined();
    expect(l.records()).toEqual(["Turing"]);
    expect((await l.session.steps([{ expect: ['inp "Search"'] }, { gone: ['inp "Search"'] }], 200)).failed?.step).toBe(2);
  }, T);
  const select = (cover: string) => `<div style="position:relative;width:200px;height:30px;border:1px solid" onmousedown="event.preventDefault();this.querySelector('input').focus();o.textContent='opened'"><span>Pick a colour</span>
      <input role=combobox aria-label=Colour style="opacity:0;width:1px;height:1px;border:0;padding:0;transform:scale(.01)">${cover}</div><p id=o></p>`;
  it("presses the box around a field that is too small to see", async () => {
    const ir = await l.open(select(""));
    const r = await l.session.perform({ id: refFor(ir, "Colour"), action: "click" });
    expect(r.changes).toContain("opened");
    expect(r.note).toBeUndefined();
  }, T);
  // As in Vuetify and Element Plus: the placeholder lies over the field.
  const under = (focus: string, height = 40) => `<div onmousedown="event.preventDefault();${focus}" style="position:relative;width:200px;height:${height}px"><input role=combobox aria-label=Size style="width:100%;height:24px;box-sizing:border-box" onfocus="o.textContent='focused'"><span style="position:absolute;inset:0">Select</span></div><p id=o></p>`;
  it("presses a field through its own placeholder", async () => {
    const ir = await l.open(under("this.firstChild.focus()"));
    const r = await l.session.perform({ id: refFor(ir, "Size"), action: "click" });
    expect(r.changes).toContain("focused");
    expect(r.note).toBeUndefined();
  }, T);
  it("does so when the field has a wrapper of its own beside the placeholder, and a label", async () => {
    const ir = await l.open(`<label for=z>Zone</label><div onmousedown="event.preventDefault();z.focus()" style="position:relative;width:200px;height:32px"><div style="height:24px"><input id=z role=combobox style="width:90%" onfocus="o.textContent='focused'"></div><div style="position:absolute;inset:0">Select</div></div><p id=o></p>`);
    const r = await l.session.perform({ id: refFor(ir, "sel \"Zone"), action: "click" });
    expect(r.changes).toContain("focused");
  }, T);
  it("says so when the field did not react, and leaves a large mask alone", async () => {
    const ir = await l.open(under(""));
    expect((await l.session.perform({ id: refFor(ir, "Size"), action: "click" })).note).toContain("did not react");
    const big = await l.open(under("", 300));
    await expect(l.session.perform({ id: refFor(big, "Size"), action: "click" })).rejects.toThrow("covered");
  }, T);
  it("blames what is really in the way, not the header the page scrolls under", async () => {
    const ir = await l.open(`<header style="position:fixed;top:0;left:0;right:0;height:60px;background:#eee;z-index:9"><a href="/x">Banner</a></header><div style="height:1500px"></div>
      <div style="position:relative;width:200px"><button>Save</button><div tabindex=0 aria-label=Spinner style="position:absolute;inset:0;background:#fff"></div></div><div style="height:1500px"></div>`);
    const spinner = refFor(ir, "Spinner");
    await expect(l.session.perform({ id: refFor(ir, "Save"), action: "click" })).rejects.toThrow(`covered by #${spinner}`);
  }, T);
  it("does not press that box when something lies over it", async () => {
    const ir = await l.open(select("") + `<div style="position:fixed;inset:0;background:#fff">Overlay</div>`);
    await expect(l.session.perform({ id: refFor(ir, "Colour"), action: "click" })).rejects.toThrow("covered");
  }, T);
});

describe("patterns", () => {
  it("reads * in plain words as a wildcard, so gone cannot pass by accident", async () => {
    await l.open(`<p>Loading 5 items</p><p>Showing 1 to 5 of 57 entries</p>`);
    const bad = await l.session.steps([{ gone: ["Loading*"] }], 200);
    expect(bad.ok).toBe(false);
    const copied = await l.session.steps([{ gone: ["Showing 1 to 5 of…"] }], 200);
    expect(copied.ok).toBe(false);
    expect((await l.session.steps([{ expect: ["Showing * of 57 entries"] }], 200)).ok).toBe(true);
    expect((await l.session.steps([{ expect: ["Showing * of 5"] }], 200)).ok).toBe(false);
    expect((await l.session.steps([{ expect: ["Loading*entries"] }], 200)).ok).toBe(false);
  }, T);
  it("finds a row by what stands in several of its cells, and in no other row's", async () => {
    await l.open(`<table><tr><td><input type=checkbox aria-label=Pick></td><td>Ada Lovelace</td><td>Admin</td><td><button onclick="rec('ada')">Edit</button></td></tr>
      <tr><td><input type=checkbox aria-label=Pick></td><td>Bob Stone</td><td>Member</td><td><button onclick="rec('bob')">Edit</button></td></tr></table><ul><li><b>Milk</b> <i>2 litres</i></li><li><b>Eggs</b> <i>12</i></li></ul>`);
    const ok = async (...expect: string[]) => (await l.session.steps([{ expect }], 100)).ok;
    for (const yes of ['row "*Ada*Admin*"', 'row "Ada*Admin"', 'row "*ada*admin*"', 'row "*Lovelace*Edit*" x1', 'itm "Milk*litres"']) expect(await ok(yes), yes).toBe(true);
    // Another row's cell, the wrong order, a word across two cells, one text used twice, a whole table.
    for (const no of ['row "*Ada*Member*"', 'row "*Admin*Ada*"', 'row "*LovelaceAdmin*x*"', 'row "*Lovelace Admin*"', 'row "*Ada Lovelace*Ada*"', 'row "da*Admin"', 'row "Ada*Adm"', 'table "*Ada*Member*"', 'itm "Milk*12"']) expect(await ok(no), no).toBe(false);
    expect((await l.session.steps([{ gone: ['row "*Bob*Member*"'] }], 100)).ok).toBe(false);
    expect((await l.session.steps([{ do: "click", on: 'row "*Bob*Member*" > btn "Edit"' }])).ok).toBe(true);
    expect(l.records()).toEqual(["bob"]);
  }, T);
  it("shows what each of several like elements belongs to, but not in the error text", async () => {
    await l.open(`<table><tr><td>Ada Lovelace</td><td>Admin</td><td><button>Edit</button></td></tr><tr><td>Bob Stone</td><td>Member</td><td><button>Edit</button></td></tr></table>
      <div><h3>Billing</h3><p>Card on file</p><button>Edit</button></div>`);
    const { failed } = await l.session.steps([{ do: "click", on: 'btn "Edit"' }], 100);
    expect(failed!.why).toMatch(/^3 elements fit: #\w+, #\w+, #\w+\./);
    expect(failed!.why).not.toMatch(/Lovelace|Billing/);
    expect(failed!.fit).toEqual([expect.stringMatching(/^btn "Edit" #\w+ in row "Ada Lovelace · Admin"$/), expect.stringMatching(/^btn "Edit" #\w+ in row "Bob Stone · Member"$/), expect.stringMatching(/^btn "Edit" #\w+ after hdg "Billing"$/)]);
  }, T);
  it("takes * for any role", async () => {
    await l.open(`<div role=menuitem tabindex=0 onclick="rec('hit')">More Tools</div>`);
    expect((await l.session.steps([{ gone: ['* "More Tools"'] }], 200)).ok).toBe(false);
    expect((await l.session.steps([{ do: "click", on: '* "More Tools"' }])).ok).toBe(true);
    expect(l.records()).toEqual(["hit"]);
  }, T);
  it("takes a control in a control of the same name for one thing", async () => {
    await l.open(`<ul role=menu><li role=menuitem><a href="#x" onclick="rec('one')">Enabled</a></li></ul><button>Two</button><button>Two</button>`);
    expect((await l.session.steps([{ do: "click", on: '* "Enabled"' }])).failed).toBeUndefined();
    expect(l.records()).toEqual(["one"]);
    expect((await l.session.steps([{ do: "click", on: '* "Two"' }], 200)).failed?.why).toContain("2 elements fit");
  }, T);
  it("names the field that may have been meant when it has no name", async () => {
    await l.open(`<h1>Date picker</h1><p>Pick a date here</p><p>Date: <input></p>`);
    const r = await l.session.steps([{ do: "click", on: 'inp "Date:"' }], 200);
    expect(r.failed?.closest?.join("\n")).toMatch(/^inp #/m);
  }, T);
});

describe("keys the page does not use", () => {
  it("do nothing to the browser", async () => {
    await l.open(`<h1>Plain page</h1>`);
    for (const text of ["Escape", "F1", "Delete", "ArrowDown", "Home"]) {
      const r = await l.session.perform({ action: "key", text });
      expect(r.note, text).toBeUndefined();
      expect(r.changes, text).toBe("none");
    }
    expect((await l.session.listTabs()).tabs).toHaveLength(1);
  }, T);
  it("still edit text", async () => {
    await l.open(`<input aria-label=Name value="one two">`);
    const r = await l.session.steps([
      { do: "click", on: 'inp "Name"' }, { do: "key", text: "End" }, { do: "key", text: "Backspace" }, { do: "key", text: "Home" }, { do: "key", text: "Delete", expect: ['inp "Name": ne tw'] },
    ]);
    expect(r.failed).toBeUndefined();
  }, T);
});

describe("what is sent back", () => {
  const rows = Array.from({ length: 80 }, (_, i) => `<h3>Article number ${i}</h3><a href="#${i}">Read number ${i}</a>`).join("");
  it("does not send a page again when a dialog over it closes", async () => {
    const ir = await l.open(`<h1>News</h1><button onclick="d.showModal()">Subscribe</button><p id=o>Not yet</p>${rows}<dialog id=d><button onclick="o.textContent='Thanks';d.close()">OK</button></dialog>`);
    const open = await l.session.perform({ id: refFor(ir, "Subscribe"), action: "click" });
    const shown = (open.changes ?? open.page)!;
    expect(shown).toContain('btn "OK"');
    const shut = await l.session.perform({ id: refFor(shown, "OK"), action: "click" });
    expect(shut.page).toBeUndefined();
    expect(shut.changes).toContain("Thanks");
    expect(shut.changes!.length).toBeLessThan(300);
    expect(shut.note).toContain("back as you read it");
    // Its ids are good again.
    expect((await l.session.perform({ id: refFor(ir, "Subscribe"), action: "click" })).ok).toBe(true);
  }, T);
  it("lists many small changes rather than a much longer page", async () => {
    const parts = Array.from({ length: 45 }, (_, i) => `<h3>Section ${i} with a rather long heading to read</h3><p>Text ${i} ${"word ".repeat(12)}</p><p>More ${i} ${"word ".repeat(12)}</p><button>B${i}</button><a href="#${i}">Link ${i} to somewhere else</a><b class=m></b>`).join("");
    const ir = await l.open(`<button onclick="document.querySelectorAll('.m').forEach((e,i)=>i<35&&(e.textContent='n'+i))">Mark</button>${parts}`);
    const r = await l.session.perform({ id: refFor(ir, "Mark"), action: "click" });
    expect(r.page).toBeUndefined();
    for (let i = 0; i < 35; i++) if (!/…×/.test(r.changes!)) expect(r.changes).toContain(`n${i}`);
  }, T);
  it("cuts the tail of long addresses and counts repeats", async () => {
    const ir = await l.open(`<button onclick="for(let i=0;i<4;i++)fetch('/fail?a=${"x".repeat(90)}'+i)">Go</button>`);
    const r = await l.session.perform({ id: refFor(ir, "Go"), action: "click" });
    const line = r.events!.find((e) => e.includes("/fail"))!;
    expect(line).toMatch(/…→ 500 \(×4\)|… → 500 \(×4\)/);
  }, T);
  it("shows no icon-font characters", async () => {
    const ir = await l.open(`<button>\uf007</button><button>\uf007 Profile</button><i>\uf0c9</i>`);
    expect(ir).not.toMatch(/\p{Co}/u);
    expect(ir).toMatch(/^\s*btn #/m);
    expect(ir).toContain('btn "Profile"');
  }, T);
});
