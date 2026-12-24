import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { live, refFor, type Live } from "./live.js";

let l: Live;
beforeAll(async () => void (l = await live()), 40_000);
afterAll(() => l?.stop());
const T = 25_000;

describe("dialogs", () => {
  const page = `<button onclick="rec(confirm('Delete Ada?'));o.textContent='done'">Delete</button><button onclick="rec(prompt('New name?','x'))">Rename</button><p id=o></p>`;
  it("declines a confirm unless told to accept, and says what was asked", async () => {
    const ir = await l.open(page);
    const id = refFor(ir, "Delete");
    const no = await l.session.perform({ id, action: "click" });
    expect(no.events?.join()).toMatch(/confirm \(dismissed.*Delete Ada\?/);
    const yes = await l.session.perform({ id, action: "click", dialog: "accept" });
    expect(yes.events?.join()).toMatch(/confirm \(accepted\): Delete Ada\?/);
    expect(yes.trust).toBe("untrusted-page-content");
  }, T);
  it("types into a prompt", async () => {
    const ir = await l.open(page);
    await l.session.perform({ id: refFor(ir, "Rename"), action: "click", dialog: "Grace" });
    const path = new URL((await l.session.listTabs()).tabs[0]!.url).pathname;
    expect(l.site.records(path)).toEqual(["Grace"]);
  }, T);
});

describe("tabs", () => {
  it("follows a tab the page opens, and comes back when it closes", async () => {
    const ir = await l.open(`<h1>Shop</h1><button onclick="w=window.open('/inner?case=pop')">Pay</button>`);
    const r = await l.session.perform({ id: refFor(ir, "Pay"), action: "click" });
    expect(r.note).toContain("new tab");
    expect(r.page).toContain('btn "Go"');
    expect((await l.session.listTabs()).tabs).toHaveLength(2);
    const back = await l.session.closeTab(undefined);
    expect(back.page).toContain('hdg "Shop"');
    expect((await l.session.listTabs()).tabs).toHaveLength(1);
  }, T);
  it("survives a tab that closes itself", async () => {
    const ir = await l.open(`<h1>Opener</h1><button onclick="window.open('/p-self')">Sign in</button>`);
    const pop = await l.session.perform({ id: refFor(ir, "Sign in"), action: "click" });
    // The popup is a 404 page; close it from its own script.
    expect(pop.note).toContain("new tab");
    const back = await l.session.closeTab(undefined);
    expect(back.page).toContain("Opener");
  }, T);
  it("switches tabs without ever reusing an id", async () => {
    const first = await l.open(`<button>One</button><a href="/inner?case=x" target=_blank>More</a>`);
    const one = refFor(first, "One");
    await l.session.perform({ id: refFor(first, "More"), action: "click" });
    await expect(l.session.perform({ id: one, action: "click" })).rejects.toThrow("not present");
    const again = await l.session.selectTab(1);
    expect(again.page).toContain('btn "One"');
    await l.session.closeTab(2);
  }, T);
});

describe("frames", () => {
  it("types into and clicks in a cross-site frame, reporting the change", async () => {
    l.site;
    const inner = `<label>Card <input oninput="o.textContent='len '+this.value.length"></label><p id=o></p>`;
    await l.open(inner);
    const url = new URL((await l.session.listTabs()).tabs[0]!.url).pathname;
    const ir = await l.open(`<div style="height:1500px"></div><iframe src="{{other}}${url}" width=400 height=150></iframe>`);
    const r = await l.session.perform({ id: refFor(ir, "Card"), action: "type", text: "4242" });
    expect(r.changes).toContain("len 4");
  }, T);
  it("reaches a button in a frame in a frame, even scaled, across sites", async () => {
    await l.open(`<iframe src="/inner?case=deep" width=300 height=90></iframe>`);
    const mid = new URL((await l.session.listTabs()).tabs[0]!.url).pathname;
    const ir = await l.open(`<div style="transform:scale(.7) translate(60px,40px)"><iframe src="{{other}}${mid}" style="border:7px solid;padding:11px" width=400 height=150></iframe></div>`);
    await l.session.perform({ id: refFor(ir, 'btn "Go"'), action: "click" });
    expect(l.site.records("deep")).toEqual(["hit"]);
  }, T);
  // Chrome's word that such a frame has loaded may come before we listen there.
  it("does not wait for a frame from another site that has loaded, and does for one that has not", async () => {
    for (let i = 0; i < 4; i++) {
      const start = Date.now();
      expect(await l.open(`<h1>Shop</h1><iframe src="{{other}}/inner?case=x" width=300 height=90></iframe>`)).toContain('btn "Go"');
      expect(Date.now() - start).toBeLessThan(2000);
    }
    await l.open(`<script src="/slow?ms=1200"></script><button>Pay</button>`);
    const late = new URL((await l.session.listTabs()).tabs[0]!.url).pathname;
    expect(await l.open(`<h1>Shop</h1><iframe src="{{other}}${late}" width=300 height=90></iframe>`)).toContain('btn "Pay"');
  }, T);
  it("notices when the page covers the frame", async () => {
    const ir = await l.open(`<iframe src="{{other}}/inner?case=under" width=300 height=90></iframe><div role=dialog aria-label=Wall style="position:fixed;inset:0;background:#0008"><button>Close</button></div>`);
    await expect(l.session.perform({ id: refFor(ir, 'btn "Go"'), action: "click" })).rejects.toThrow(/covered by #\w+/);
    expect(l.site.records("under")).toEqual([]);
  }, T);
  it("refuses an id from a frame that has been removed", async () => {
    const ir = await l.open(`<button onclick="f.remove()">Drop</button><iframe id=f src="/inner?case=x" width=300 height=90></iframe>`);
    const go = refFor(ir, 'btn "Go"');
    const r = await l.session.perform({ id: refFor(ir, "Drop"), action: "click" });
    expect(r.changes).toContain("- Iframe");
    await expect(l.session.perform({ id: go, action: "click" })).rejects.toThrow("not present");
  }, T);
});

describe("what an action reports", () => {
  it("says none when nothing happened", async () => {
    const ir = await l.open(`<button>Dead</button>`);
    expect((await l.session.perform({ id: refFor(ir, "Dead"), action: "click" })).changes).toBe("none");
  }, T);
  it("waits for a slow request and a late timer", async () => {
    const ir = await l.open(`<button onclick="fetch('/slow?ms=1200').then(()=>o.textContent='Loaded')">Load</button><button onclick="setTimeout(()=>o.textContent='Later',350)">Later</button><p id=o></p>`);
    expect((await l.session.perform({ id: refFor(ir, "Load"), action: "click" })).changes).toContain("+ Loaded");
    expect((await l.session.perform({ id: refFor(ir, "Later"), action: "click" })).changes).toContain("Later");
  }, T);
  it("says so when a request is still running", async () => {
    const ir = await l.open(`<button onclick="fetch('/never')">Hang</button>`);
    expect((await l.session.perform({ id: refFor(ir, "Hang"), action: "click" })).stillLoading).toBe(1);
  }, T);
  it("reports a state that was switched off", async () => {
    const ir = await l.open(`<label><input type=checkbox checked>News</label>`);
    expect((await l.session.perform({ id: refFor(ir, "News"), action: "click" })).changes).toContain('~ chk "News" #');
    expect((await l.session.perform({ id: refFor(ir, "News"), action: "click" })).changes).toContain("[x]");
  }, T);
  it("sees a change inside the folded part of a long list", async () => {
    const rows = Array.from({ length: 40 }, (_, i) => `<li><span id=s${i}>item ${i}</span></li>`).join("");
    const ir = await l.open(`<button onclick="s33.textContent='renamed'">Rename</button><button onclick="u.insertAdjacentHTML('beforeend','<li><a href=#>brand new</a></li>')">Add</button><ul id=u>${rows}</ul>`);
    expect(ir).toContain("more");
    expect((await l.session.perform({ id: refFor(ir, "Rename"), action: "click" })).changes).toContain("renamed");
    const added = await l.session.perform({ id: refFor(ir, "Add"), action: "click" });
    expect(added.changes).toContain('lnk "brand new" #');
    // An id seen only in a change report is usable.
    await l.session.perform({ id: refFor(added.changes!, "brand new"), action: "click" });
  }, T);
  it("reports console errors, exceptions and failed requests", async () => {
    const ir = await l.open(`<button onclick="console.error('bad',7);fetch('/fail');setTimeout(()=>{throw new Error('boom')})">Break</button>`);
    const e = (await l.session.perform({ id: refFor(ir, "Break"), action: "click" })).events!.join("\n");
    expect(e).toContain("console.error: bad 7");
    expect(e).toContain("/fail → 500");
    expect(e).toContain("boom");
  }, T);
  it("reports an in-page route change as changes, keeping ids", async () => {
    const ir = await l.open(`<button onclick="history.pushState({},'','/next');h.textContent='Next'">Go on</button><h1 id=h>First</h1>`);
    const id = refFor(ir, "Go on");
    const r = await l.session.perform({ id, action: "click" });
    expect(r.url).toContain("/next");
    expect(r.changes).toContain('hdg "Next"');
    await l.session.perform({ id, action: "click" });
  }, T);
  it("says when a field kept something else", async () => {
    const ir = await l.open(`<label>Code <input maxlength=3></label>`);
    const r = await l.session.perform({ id: refFor(ir, "Code"), action: "type", text: "abcdef" });
    expect(r.note).toContain("does not hold exactly");
    expect(r.changes ?? r.page).toContain(": abc");
  }, T);
  it("tells where Tab went", async () => {
    const ir = await l.open(`<button>A</button><button>B</button>`);
    await l.session.perform({ id: refFor(ir, 'btn "A"'), action: "click" });
    expect((await l.session.perform({ action: "key", text: "Tab" })).focus).toBe(`#${refFor(ir, 'btn "B"')}`);
  }, T);
});

describe("pages that never finish loading", () => {
  it("reads a page whose image never arrives", async () => {
    const started = Date.now();
    expect(await l.open(`<h1>Ready</h1><img src="/never">`)).toContain("Ready");
    expect(Date.now() - started).toBeLessThan(9000);
  }, T);
  it("is not held up by an event stream", async () => {
    const ir = await l.open(`<button onclick="new EventSource('/never')">Listen</button>`);
    const started = Date.now();
    await l.session.perform({ id: refFor(ir, "Listen"), action: "click" });
    expect(Date.now() - started).toBeLessThan(2500);
  }, T);
});

describe("scrolling", () => {
  it("scrolls the box around an id, and says when it is at the end", async () => {
    const ir = await l.open(`<div role=list aria-label=Feed style="height:150px;overflow:auto" onscroll="if(!this.n){this.n=1;this.insertAdjacentHTML('beforeend','<button>Fresh</button>')}"><div style="height:900px"><button>Old</button></div></div>`);
    const r = await l.session.perform({ id: refFor(ir, "Old"), action: "scroll", text: "bottom" });
    expect(r.changes).toContain("Fresh");
    await l.session.perform({ id: refFor(ir, "Old"), action: "scroll", text: "bottom" });
    expect((await l.session.perform({ id: refFor(ir, "Old"), action: "scroll", text: "bottom" })).note).toContain("already at the end");
  }, T);
});
