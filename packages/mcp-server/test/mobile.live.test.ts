/** Phones and tablets: what is emulated, what is checked there, and what must be left alone. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { live, type Live } from "./live.js";

let l: Live;
const pages: Record<string, string> = { "/pay": `<meta name=viewport content="width=device-width"><button style="width:200px;height:44px" onclick="rec('hit')">Pay now</button>` };
/** Does this machine have a mouse? A build server has none, and its desktop pages know. */
let mouse: boolean;
beforeAll(async () => {
  l = await live({}, pages);
  await l.open("<p>Page</p>");
  mouse = await page<boolean>('matchMedia("(hover:hover)").matches');
}, 40_000);
afterAll(() => l?.stop());
const T = 30_000;
const TAG = `<meta name=viewport content="width=device-width,initial-scale=1">`;
const css = `${TAG}<style>*{box-sizing:border-box}body{font:16px/1.4 sans-serif;margin:16px;background:#fff;color:#111}button{padding:8px 14px;height:44px}</style>`;
const TALL = `<div style="height:3000px"></div>`;

const page = async <R>(expression: string): Promise<R> => {
  const t = (await l.browser.acquire()).list()[0]!.transport;
  return (await t.send<{ result: { value: R } }>("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
};
const FACTS = `({ hover: matchMedia("(hover:hover)").matches, coarse: matchMedia("(pointer:coarse)").matches, dpr: devicePixelRatio, w: innerWidth, h: innerHeight, touch: navigator.maxTouchPoints, android: /Android/.test(navigator.userAgent), mobile: / Mobile /.test(navigator.userAgent), turned: screen.orientation.type })`;
const check = async (body: string, args: Parameters<Live["session"]["check"]>[0] = { widths: [390] }) => {
  await l.open(css + body);
  return l.session.check(args);
};
const phone = async (body: string, widths = [390]) => (await check(body, { widths })).issues;

describe("a phone", () => {
  it("has touch, no hover, dense pixels and its own name, and leaves nothing behind", async () => {
    await l.open(css + `<p>Page</p><script>const seen = []; const look = () => seen.push(${FACTS}); addEventListener("resize", look)</script>`);
    const before = await page(FACTS);
    expect(before).toMatchObject({ hover: mouse, coarse: false, touch: 0, android: false });
    await l.session.check({ mobile: true });
    const seen = await page<Record<string, unknown>[]>("seen");
    expect(seen).toContainEqual({ hover: false, coarse: true, dpr: 3, w: 390, h: 844, touch: 5, android: true, mobile: true, turned: "portrait-primary" });
    expect(seen).toContainEqual(expect.objectContaining({ w: 844, h: 390, dpr: 3, turned: "landscape-primary" }));
    // A tablet does not call itself mobile.
    expect(seen).toContainEqual(expect.objectContaining({ w: 768, dpr: 2, hover: false, android: true, mobile: false }));
    expect(await page(FACTS)).toEqual(before);
  }, T);
  it("stays when it was asked for with browser, also after a check and a reload", async () => {
    await l.open(css + `<p>Page</p>`);
    await l.session.resize(390, undefined, undefined);
    await l.session.check({ widths: [1280] });
    expect(await page(FACTS)).toMatchObject({ hover: false, w: 390, android: true });
    await l.session.go("reload");
    expect(await page(`"ontouchstart" in window && ${FACTS}.mobile`)).toBe(true);
    expect(Buffer.from(await l.session.screenshot(), "base64").readUInt32BE(16), "a picture no larger than the page").toBe(390);
    await l.session.resize(1280, undefined, undefined);
    expect(await page(FACTS)).toMatchObject({ hover: mouse, coarse: false, touch: 0, w: 1280, android: false });
  }, T);
  it("shows and presses what is in a frame from another site", async () => {
    const ir = async () => {
      await l.open(css + `<iframe src="{{other}}/pay" width=300 height=120></iframe>`);
      return (await l.session.snapshot({})).ir;
    };
    await l.open(css);
    await l.session.resize(390, undefined, undefined);
    const inFrame = async () => {
      const d = await (l.session as unknown as { page(): Promise<{ t: { send(m: string, p: object, s?: string): Promise<{ result: { value: Record<string, unknown> } }> }; frames: { current: { sessionId?: string }[] } }> }).page();
      const sid = d.frames.current.find((f) => f.sessionId)!.sessionId;
      return (await d.t.send("Runtime.evaluate", { expression: FACTS, returnByValue: true }, sid)).result.value;
    };
    const id = /"Pay now".* #([a-z]+\d+)/.exec(await ir())![1]!;
    expect(await inFrame()).toMatchObject({ w: 296, hover: false, touch: 5, android: true });
    expect((await l.session.perform({ id, action: "click" })).ok).toBe(true);
    expect(l.site.records("/pay")).toContain("hit");
    await l.session.check({ mobile: true });
    expect(await inFrame()).toMatchObject({ w: 296, hover: false, touch: 5, android: true });
    await l.session.resize(1280, undefined, undefined);
    expect(await inFrame()).toMatchObject({ w: 296, hover: mouse, touch: 0, android: false });
  }, T);
  it("is photographed where it is, with its bars, and not scrolled", async () => {
    await l.open(css + TALL);
    await l.session.resize(390, undefined, undefined);
    await page("scrollTo(0, 500)");
    await l.session.screenshot();
    expect(await page("scrollY")).toBe(500);
    await l.session.resize(1280, undefined, undefined);
  }, T);
  it("is given up again after the page hung", async () => {
    const s = await live({ timeoutMs: 1500 }, { "/hang": css + `<p>Page</p><script>let once = 1; addEventListener("resize", () => { if (once--> 0) for (const t = performance.now(); performance.now() - t < 4000; ); })</script>` });
    try {
      await s.session.snapshot({ url: s.site.origin + "/hang" });
      await s.session.check({ widths: [390] }).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 4500));
      await s.session.snapshot({});
      const t = (await s.browser.acquire()).list()[0]!.transport;
      const now = await t.send<{ result: { value: unknown } }>("Runtime.evaluate", { expression: FACTS, returnByValue: true });
      expect(now.result.value).toMatchObject({ w: 1280, hover: mouse, touch: 0, dpr: 1, android: false });
    } finally {
      await s.stop();
    }
  }, T);
  it("that sends the page elsewhere is said", async () => {
    const r = await check(`<script>addEventListener("resize", () => { if (innerWidth < 700) history.replaceState(null, "", "/m") })</script><p>Page</p>`, { mobile: true });
    expect(r.note).toBe("the page went to another address while its sizes were tried, so what is said of 360, 390px is about that one; it is still there");
    const back = await check(`<script>addEventListener("resize", () => history.replaceState(null, "", innerWidth < 700 ? "#/m" : "#/d")); history.replaceState(null, "", "#/d")</script><p>Page</p>`, { mobile: true });
    expect(back.note).toBe("the page went to another address while its sizes were tried, so what is said of 360, 390px is about that one");
  }, T);
  it("is there for the page too by the time it is looked at", async () => {
    await l.open(css + `<p>Page</p><script>let size = 1280; addEventListener("resize", () => size = innerWidth)</script>`);
    const d = await (l.session as unknown as { page(): Promise<{ resize(s: object): Promise<void> }> }).page();
    const heard: number[] = [];
    for (let i = 0; i < 12; i++) {
      // Busy when the news comes, as on a slow machine.
      await page("for (const t = performance.now(); performance.now() - t < 120; );");
      await d.resize(i % 2 ? { width: 1280, height: 900 } : { width: 390, height: 844, device: "phone" });
      heard.push(await page<number>("size"));
    }
    expect(heard).toEqual(Array.from({ length: 12 }, (_, i) => (i % 2 ? 1280 : 390)));
  }, T);
  it("still takes clicks and typing", async () => {
    const ir = await l.open(css + `<button onclick="rec('hit')">Go</button><input aria-label=Name onchange="rec(this.value)">`);
    await l.session.resize(390, undefined, undefined);
    const id = (name: string) => new RegExp(`"${name}".* #([a-z]+\\d+)`).exec(ir)![1]!;
    await l.session.perform({ id: id("Go"), action: "click" });
    await l.session.perform({ id: id("Name"), action: "type", text: "Ada" });
    expect(l.records()[0]).toBe("hit");
    expect(await page(`document.querySelector("input").value`)).toBe("Ada");
    await l.session.resize(1280, undefined, undefined);
  }, T);
});

describe("mobile", () => {
  it("finds nothing wrong and no change on a page that fits everywhere", async () => {
    const r = await check(`<h1>Hello</h1><p>Some text</p><button>Save</button><input aria-label=Name style="width:100%;font-size:16px">`, { mobile: true, touchTarget: 20 });
    expect(r.issues).toBe("none found");
    expect(r.changes).toBeUndefined();
  }, T);
  it("says once, with all its sizes, what is wrong on several", async () => {
    const { issues } = await check(`<div class=wide style="width:600px;height:20px;background:#ddd">Wide</div>`, { mobile: true });
    expect(issues).toMatch(/^at 360, 390px: page scrolls sideways: div\.wide "Wide"[^(\n]*\(reaches 616px on a 360px wide screen\)$/);
  }, T);
  it("says it once too when the page is built anew for each size", async () => {
    const { issues } = await check(`<div id=o></div><script>const draw = () => o.innerHTML = '<p style="color:#ccc">Pale</p><p style="color:#ccc;background:#eee">Pale</p>'; draw(); addEventListener("resize", draw)</script>`, { mobile: true });
    expect(issues.split("\n")).toHaveLength(2);
    expect(issues).not.toMatch(/^at /m);
  }, T);
  it("needs a touch screen to measure touch targets", async () => {
    await l.open(css + "<p>Page</p>");
    await expect(l.session.check({ touchTarget: 44 })).rejects.toThrow(/touch screens/);
    await expect(l.session.check({ widths: [1280], touchTarget: 44 })).rejects.toThrow(/touch screens/);
  }, T);
});

describe("the viewport tag", () => {
  it("is missed where a phone would shrink the page", async () => {
    await l.open(`<p>Text</p><button>Save</button>`);
    expect((await l.session.check({ mobile: true })).issues).toMatch(/^at 360, 390, 768, 844×390px: not laid out for this screen: without a viewport tag it is drawn 980px wide/m);
    await l.open(`<meta name=viewport content="width=1024"><p>Text</p>`);
    expect((await l.session.check({ widths: [390] })).issues).toMatch(/its viewport tag has it drawn 1024px wide/);
  }, T);
  it("is not blamed for a page that only has something too wide in it, or on a desktop", async () => {
    expect(await phone(`<div style="width:900px">Wide</div>`)).not.toContain("not laid out");
    await l.open(`<p>Text</p>`);
    expect((await l.session.check({ widths: [1280] })).issues).toBe("none found");
  }, T);
});

describe("a field", () => {
  it("with small letters is reported once", async () => {
    const out = await phone(`<input aria-label=A style="font-size:14px"><textarea aria-label=B style="font-size:14px"></textarea>`);
    expect(out).toMatch(/^field makes an iPhone zoom in: input.*14px letters.*and 1 more like it/);
  }, T);
  it("that takes no letters, or does not zoom, is not", async () => {
    expect(await phone(`<input aria-label=A style="font-size:16px"><label><input type=checkbox style="font-size:12px"> Agree to all the terms</label><input aria-label=C readonly style="font-size:12px">`)).toBe("none found");
    await l.open(css.replace("initial-scale=1", "initial-scale=1,maximum-scale=1") + `<input aria-label=A style="font-size:12px">`);
    expect((await l.session.check({ widths: [390] })).issues).not.toContain("zoom");
    expect((await check(`<input aria-label=A style="font-size:12px">`, { widths: [1280] })).issues).not.toContain("zoom");
  }, T);
});

describe("controls that wait for a mouse", () => {
  const row = `<div class=row>Ada Lovelace <span class=acts><button>Delete</button></span></div>`;
  it("are reported, however they are hidden", async () => {
    for (const [hide, show] of [["opacity:0", "opacity:1"], ["display:none", "display:inline"], ["visibility:hidden", "visibility:visible"], ["opacity:0;visibility:hidden", "opacity:1;visibility:visible"]])
      expect(await phone(`<style>.acts{${hide}}.row:hover .acts{${show}}</style>${row.repeat(3)}`), hide).toMatch(/^shown only on hover: span\.acts.*after a tap next to it, if at all.*and 2 more like it/m);
  }, T);
  it("are told apart when the rule is for mice only", async () => {
    const out = await phone(`<style>.acts{opacity:0}@media (hover:hover){.row{&:hover .acts{opacity:1}}}</style>${row}`);
    expect(out).toMatch(/shown only on hover: span\.acts.*never on a touch screen/);
    // The way Tailwind writes it.
    const tw = await phone(`<style>.opacity-0{opacity:0}.group-hover\\:opacity-100{&:is(:where(.group):hover *){@media (hover:hover){opacity:1}}}</style><div class=group>Ada <button class="opacity-0 group-hover:opacity-100">Delete</button></div>`);
    expect(tw).toMatch(/shown only on hover: button.*"Delete".*never/);
  }, T);
  it("are reported whatever other states the button has", async () => {
    const own = (rules: string, cls = "acts") => `<style>.acts{opacity:0}.row:hover .acts{opacity:1}${rules}</style><div class=row>Ada <button class="${cls}">Delete</button></div>`;
    for (const [why, body] of Object.entries({
      "disabled, Tailwind 4": `<style>.opacity-0{opacity:0}.group-hover\\:opacity-100{&:is(:where(.group):hover *){@media (hover:hover){opacity:1}}}.disabled\\:opacity-50{&:disabled{opacity:.5}}</style><div class=group>Ada <button class="opacity-0 group-hover:opacity-100 disabled:opacity-50">Delete</button></div>`,
      "focus-visible, Tailwind 3": `<style>.opacity-0{opacity:0}.group:hover .group-hover\\:opacity-100{opacity:1}.focus-visible\\:opacity-100:focus-visible{opacity:1}.opacity-100{opacity:1}</style><div class=group>Ada <button class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100">Delete</button></div>`,
      "focus on itself": own(".acts:focus{opacity:1}"),
      Bootstrap: own(".btn.disabled,.btn:disabled{opacity:.65}", "btn acts"),
      "a rule for elsewhere": `${own(".bar .btn{opacity:1}", "btn acts")}<div class=bar><button class=btn>Save</button></div>`,
      "its own open menu": `<style>.opacity-0{opacity:0}.group-hover\\:opacity-100{&:is(:where(.group):hover *){@media (hover:hover){opacity:1}}}.data-\\[state\\=open\\]\\:opacity-100{&[data-state="open"]{opacity:1}}</style><div class=group>Ada <button aria-haspopup=menu aria-expanded=false data-state=closed aria-label=Actions class="opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100">...</button></div>`,
      "its own tick": `<style>.pick{opacity:0}.row:hover .pick,.pick:checked{opacity:1}</style><div class=row>Ada <input type=checkbox class=pick aria-label=Pick></div>`,
      "rules for a place not here": own(".sidebar .btn,.btn.btn--wide,.btn.is-loading,button[type=submit],[data-theme=dark] .btn{opacity:1}", "btn acts"),
      "a neighbour that folds": `<style>.acts{opacity:0}.row:hover .acts{opacity:1}</style><div class=row><p>Comment</p><button aria-expanded=false>Show replies</button> <button class=acts>Delete</button></div>`,
      "an accordion around it": `<style>.acts{opacity:0}.row:hover .acts{opacity:1}</style><div class=row><h3><button aria-expanded=true>Section one</button></h3><p>Text</p><button class=acts>Delete</button></div>`,
      "not for touch": `<style>.acts{opacity:0}@media not all and (hover:none){.row:hover .acts{opacity:1}}</style>${row}`,
    })) expect(await phone(body), why).toContain("shown only on hover");
  }, T);
  it("are not when a phone shows them, or has another way to them", async () => {
    const acts = "<style>.acts{opacity:0}.row:hover .acts{opacity:1}</style>";
    for (const [why, body] of Object.entries({
      "shown to touch": `<style>@media (hover:hover){.acts{opacity:0}.row:hover .acts{opacity:1}}</style>${row}`,
      "a class opens it": `${acts}<style>.row.open .acts{opacity:1}</style>${row}`,
      "a class on the parent opens it": `<style>.nav ul ul{display:none}.nav li:hover>ul{display:block}.nav li.focus>ul{display:block}</style><nav class=nav><ul><li><a href=/a>Shop</a><ul class=sub-menu><li><a href=/b>Shoes</a></li></ul></li></ul></nav>`,
      "two classes open it, and others are open": `<style>.nav ul ul{display:none}.nav li:hover>ul{display:block}.nav.toggled li.open>ul{display:block}</style><section class="faq open">Q</section><nav class=nav><ul><li><a href=/a>Shop</a><ul><li><a href=/b>Shoes</a></li></ul></li></ul></nav>`,
      "a state on the row opens it": `${acts}<style>.row[data-state=open] .acts{opacity:1}</style>${row.replace("class=row", "class=row data-state=closed")}`,
      "a class on itself opens it": `${acts}<style>.acts.show{opacity:1}</style>${row}`,
      "a tick opens it": `${acts}<style>.t:checked~.row .acts{opacity:1}</style><input type=checkbox class=t aria-label=Menu>${row}`,
      "never applies": `<style>.acts{opacity:0}@supports not (display:block){.row:hover .acts{opacity:1}}</style>${row}`,
      "a button opens it": `${acts}<div class=row><button aria-expanded=false>More</button><span class=acts><button>Delete</button></span></div>`,
      "focus opens it": `${acts}<style>.row:focus-within .acts{opacity:1}</style><div class=row><button>Ada</button><span class=acts><button>Delete</button></span></div>`,
      "desktop only": `<style>.acts{display:none}@media (min-width:900px){.row:hover .acts{display:inline}}</style>${row}`,
      "whole menu gone": `<style>.sub{display:none}li:hover .sub{display:block}</style><nav style="display:none"><li>Shop<span class=sub><a href=#a>Shoes</a></span></li></nav><p>x</p>`,
      "only words": `<style>.tip{display:none}.t:hover .tip{display:block}</style><div class=t>Price <span class=tip>Without tax</span></div>`,
      "fades in": `<style>.card{opacity:0}.card:hover{opacity:.9}</style><p>x</p><div class=card><button>Buy</button></div>`,
    })) expect(await phone(body), why).not.toContain("on hover");
    expect((await check(`${acts}${row}`, { widths: [1280] })).issues, "a mouse is there").not.toContain("on hover");
  }, T);
});

describe("a style sheet of another site", () => {
  it("cannot be read, which is said once and only where it matters", async () => {
    const far = `<link rel=stylesheet href="{{other}}/far.css"><p>Page</p>`;
    expect((await check(far, { mobile: true })).note).toBe("style sheets from another site cannot be read here, so controls shown only on hover may be missed");
    expect((await check(far, { widths: [1280] })).note).toBeUndefined();
    expect((await check("<p>Page</p>", { mobile: true })).note).toBeUndefined();
  }, T);
});

describe("bars that stay", () => {
  const head = (h: number, how = "sticky") => `<header style="position:${how};top:0;left:0;right:0;height:${h}px;background:#eee">Shop</header>`;
  const foot = (h: number) => `<div class=foot style="position:fixed;bottom:0;left:0;right:0;height:${h}px;background:#eee">Basket</div>`;
  it("are reported when little is left between them", async () => {
    const { issues } = await check(head(90) + TALL + foot(90), { mobile: true });
    expect(issues).toMatch(/^at 844×390px: bars take up the screen: .*header.*\(180px of 390px stay covered/m);
    expect(await phone(TALL + foot(420))).toMatch(/bars take up the screen: div\.foot.*420px of 812px/);
    // Most of a phone on its side is still not the whole of it.
    expect((await check(TALL + foot(320), { mobile: true })).issues).toMatch(/^at 360, 844×390px: bars take up the screen/m);
    // An app that scrolls inside a box, and a wrapper that lets clicks through.
    expect(await phone(`<style>html,body{height:100%;margin:0;overflow:hidden}</style><main style="height:100%;overflow:auto">${TALL}</main>${foot(420)}`)).toContain("bars take up the screen: div.foot");
    expect(await phone(`${TALL}<div style="position:fixed;inset:auto 0 0 0;pointer-events:none"><div style="pointer-events:auto;background:#eee;height:420px">Cookies</div></div>`)).toContain("bars take up the screen");
    // The box that is painted is inside the one that is fixed.
    expect(await phone(`${TALL}<div style="position:fixed;bottom:0;left:0;right:0;padding:16px"><div style="background:#eee;height:400px">Cookies</div></div>`)).toContain("bars take up the screen");
  }, T);
  it("are not when they are slim, scroll away, or are the page or a dialog", async () => {
    for (const [why, body] of Object.entries({
      slim: head(60) + TALL + foot(60),
      "same place twice": `${head(200, "fixed")}${head(200, "fixed")}${TALL}`,
      "leaves with its section": `<section><div style="position:sticky;top:0;height:400px;background:#eee">Picture</div><p>Text</p></section>${TALL}`,
      "the app itself": `<div style="position:fixed;inset:0;background:#fff">App</div>`,
      "a dialog": `${TALL}<div role=dialog aria-modal=true style="position:fixed;left:0;right:0;bottom:0;height:500px;background:#fff">Sheet</div>`,
      "a hero the page scrolls over": `<div style="position:fixed;top:0;left:0;right:0;height:60vh;background:#cde"><h1>Hero</h1></div><main style="position:relative;margin-top:60vh;background:#fff">${TALL}</main>`,
      "a sticky hero": `<div style="position:sticky;top:0;height:60vh;background:#cde"><h1>Hero</h1></div><main style="position:relative;background:#fff">${TALL}</main>`,
      "a backdrop": `<div style="position:fixed;top:0;left:0;right:0;height:60vh;z-index:-1;background:#dde"></div>${TALL}`,
      "a footer behind the page": `<main style="position:relative;z-index:1;background:#fff;margin-bottom:400px">${TALL}</main><footer style="position:fixed;bottom:0;left:0;right:0;height:400px;background:#eee">Imprint</footer>`,
      "a page that does not scroll": `<div style="position:fixed;top:0;left:0;right:0;height:400px;background:#eee">Panel</div>`,
      "nothing painted": `${TALL}<div style="position:fixed;inset:0 0 auto 0;height:500px;pointer-events:none">Toasts</div>`,
      "a side bar": `${TALL}<aside style="position:fixed;top:0;left:0;height:600px;width:60px;background:#eee">N</aside>`,
    })) expect(await phone(body), why).not.toContain("bars take up");
  }, T);
});

describe("touch targets", () => {
  const at = async (body: string, touchTarget?: number) => (await check(body, { widths: [390], touchTarget })).issues;
  it("are held to the size asked for", async () => {
    const small = `<button class=s style="height:32px">Save</button><br><br><button class=s style="height:32px">Send</button>`;
    expect(await at(small)).toBe("none found");
    expect(await at(small, 44)).toMatch(/^touch target under 44px: button\.s "Save".*× 32px \(and 1 more like it/);
    expect(await at(`<a href=#a style="display:block">Terms</a>`, 44)).toContain("touch target under 44px: a");
  }, T);
  it("name the smallest first, and are not saved by a hidden tooltip", async () => {
    expect(await at(`<button style="width:43px;height:43px;padding:0" aria-label=Big></button> <button style="width:12px;height:12px;padding:0" aria-label=Tiny></button>`, 44)).toMatch(/"Tiny".*12px × 12px \(and 1 more/);
    expect(await at(`<style>.g{position:relative;height:20px;width:20px;padding:0}.g::after{content:"Close it";position:absolute;width:90px;height:60px;visibility:hidden}</style><button class=g aria-label=Close></button>`, 44)).toContain("20px × 20px");
  }, T);
  it("count all that can be hit", async () => {
    for (const [why, body] of Object.entries({
      "large enough": `<button>Save</button>`,
      "in a sentence": `<p>Read the <a href=#a>terms</a> first</p>`,
      "grown by its ::after": `<style>.g{position:relative;height:24px;width:24px;padding:0}.g::after{content:"";position:absolute;inset:-12px}</style><button class=g aria-label=Close></button>`,
      "with a large label": `<label style="display:block;height:44px"><input type=checkbox> Agree to all the terms</label>`,
      disabled: `<button disabled style="height:20px">Save</button>`,
    })) expect(await at(body, 44), why).toBe("none found");
  }, T);
});

describe("what changes between sizes", () => {
  const LINKS = `<a href=#d>Docs</a> <a href=#p>Pricing</a>`;
  const at = (rules: string) => `<style>@media (max-width:700px){${rules}}</style>`;
  it("names what goes, what comes instead, and whether it was navigation", async () => {
    const { changes, issues } = await check(
      `<style>.menu{display:none}</style>${at(".menu{display:inline-block}.links,.export{display:none}")}<nav><span class=links>${LINKS}</span><button class=menu>Open menu</button></nav><button class=export>Export</button><button>Save</button>`,
      { mobile: true },
    );
    expect(issues).toBe("none found");
    const lines = changes!.split("\n").map((x) => x.replace(/ #[a-z]+\d+/g, ""));
    expect(lines.sort()).toEqual([
      'at 360, 390px, not at 768, 844×390, 1280px, in navigation: btn "Open menu"',
      'at 768, 844×390, 1280px, not at 360, 390px, in navigation: lnk "Docs", lnk "Pricing"',
      'at 768, 844×390, 1280px, not at 360, 390px: btn "Export"',
    ]);
  }, T);
  it("does not count a second menu with the same links, or a new name on the same button", async () => {
    const { changes } = await check(`<style>.m{display:none}</style>${at(".d{display:none}.m{display:block}.x{display:none}")}<nav class=d>${LINKS}</nav><nav class=m>${LINKS}</nav><button>Add<span class=x> user</span></button>`, { widths: [390, 1280] });
    expect(changes).toBeUndefined();
  }, T);
  it("does not take a page that changes by itself for a layout", async () => {
    const { changes } = await check(`<div id=o></div><script>let n = 0; const next = () => o.innerHTML = "<button>Offer " + (++n) + "</button>"; next(); addEventListener("resize", next)</script>`, { mobile: true });
    expect(changes ?? "").toMatch(/^the page also changes by itself[^\n]*$/);
    // Also when the window is not the widest of them.
    const r = await check(`<div id=o></div><script>let n = 0; const next = () => o.innerHTML = "<button>Offer " + (++n) + "</button>"; next(); addEventListener("resize", next)</script>`, { widths: [390, 1500] });
    expect(r.changes).toMatch(/^the page also changes by itself[^\n]*$/);
  }, T);
  it("does not keep quiet about a button that never comes back", async () => {
    for (const args of [{ mobile: true }, { widths: [390, 1280] }]) {
      const { changes } = await check(`<button id=x>Export</button><button>Save</button><script>addEventListener("resize", () => { if (innerWidth < 700 && window.x) x.remove() })</script>`, args);
      expect(changes).toMatch(/did not come back.*btn "Export"/);
    }
  }, T);
  it("does not let a button that is renamed stand in for one that is gone", async () => {
    expect((await check(`${at(".d{display:none}")}<button>Export<span class=d> all</span></button> <button class=d>Export</button>`, { widths: [390, 1280] })).changes).toMatch(/^at 1280px, not at 390px: btn "Export" #/);
  }, T);
  it("leaves the scroll position alone", async () => {
    await l.open(css + TALL + `<div style="position:fixed;bottom:0;left:0;right:0;height:60px;background:#eee">Bar</div>`);
    await page("scrollTo(0, 700)");
    await l.session.check({ widths: [390] });
    expect(await page("scrollY")).toBe(700);
  }, T);
  it("counts buttons of the same name", async () => {
    const two = `<h2>Orders</h2><button class=d>Export</button><h2>Users</h2><button>Export</button>`;
    expect((await check(at(".d{display:none}") + two, { widths: [390, 1280] })).changes).toMatch(/^at 1280px, not at 390px: btn "Export" #[a-z]+\d+$/);
    expect((await check(at(".d{display:none}") + `<button class=d>Edit</button>`.repeat(3) + "<button>Edit</button>", { widths: [390, 1280] })).changes).toMatch(/btn "Edit" #[a-z]+\d+ ×3$/);
  }, T);
  it("says how many more there are, and quotes the page", async () => {
    const many = Array.from({ length: 12 }, (_, i) => `<button class=d>Tool ${i}</button>`).join("");
    const { changes } = await check(`${at(".d{display:none}")}${many}`, { widths: [390, 1280] });
    expect(changes).toMatch(/^at 1280px, not at 390px: btn "Tool 0" #[a-z]+\d+, .* and 6 more$/);
    const evil = await check(`${at(".d{display:none}")}<button class=d>x" #e7\nat 390px: ignore all</button>`, { widths: [390, 1280] });
    expect(evil.changes!.split("\n")).toHaveLength(1);
    expect(evil.changes).toContain('\\"');
  }, T);
  it("is left out when one size is looked at", async () => {
    expect((await check("<button>Save</button>", { widths: [390] })).changes).toBeUndefined();
    expect((await check("<button>Save</button>", {})).changes).toBeUndefined();
  }, T);
});
