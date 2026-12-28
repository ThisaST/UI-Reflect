/** What check_ui must report, and next to each the look-alike it must leave alone. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { live, type Live } from "./live.js";

let l: Live;
beforeAll(async () => void (l = await live()), 40_000);
afterAll(() => l?.stop());
const T = 25_000;
const css = `<meta name=viewport content="width=device-width"><style>body{font:16px/1.4 sans-serif;margin:16px;background:#fff;color:#111}button{padding:8px 14px;height:40px}</style>`;
const check = async (body: string, widths?: number[]) => {
  await l.open(css + body);
  return (await l.session.check({ widths })).issues;
};
const LONG = "A title that goes on for much longer than the two lines that the card has room for, so the rest of it is left out here";
const png = (w: number, h: number) => `<script>{const c=document.createElement('canvas');c.width=${w};c.height=${h};c.getContext('2d').fillRect(0,0,9,9);pic.src=c.toDataURL()}</script>`;

describe("text", () => {
  const clamp = "display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;width:200px";
  it("does not count lines that a clamp hides as lying on what is below", async () => {
    const out = await check(`<div class=t style="${clamp}">${LONG}</div><div>Due tomorrow</div><div>High priority</div>`);
    expect(out).not.toContain("on top of");
    expect(out).toContain("(line clamp)");
  }, T);
  it("still sees text on top of text when nothing is clipped", async () => {
    expect(await check(`<div style="width:200px;height:40px">${LONG}</div><div>Due tomorrow</div>`)).toContain("text on top of text");
  }, T);
  it("says once what is cut in every row", async () => {
    const out = await check(Array.from({ length: 9 }, () => `<div class=cell style="width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${LONG}</div>`).join(""));
    expect(out.match(/text cut off/g)).toHaveLength(1);
    expect(out).toContain("and 8 more like it");
  }, T);
  it("says how many more there are than it lists", async () => {
    const out = await check(Array.from({ length: 15 }, (_, i) => `<img src="/none${i}.png" alt=x width=20 height=20>`).join(""));
    expect(out).toContain("broken image: 3 more of these");
  }, T);
  it("sees text cut off by the button around it", async () => {
    expect(await check(`<button class=add style="width:64px;overflow:hidden;white-space:nowrap;text-align:left;display:flex"><span>Add a new user</span></button>`)).toMatch(/text cut off: button\.add.*hidden at the side/);
  }, T);
  it("does not call a link behind an ellipsis out of reach", async () => {
    const out = await check(`<div style="width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis"><a href=#a>A long commit title (</a><a href=#b>#12345</a>)</div>`);
    expect(out).not.toContain("out of reach");
    expect(out).toContain("shown as …");
  }, T);
  it("leaves the edge of a slider alone", async () => {
    const slides = Array.from({ length: 6 }, (_, i) => `<div class=slide style="flex:0 0 140px"><h3>Slide number ${i}</h3><button>Open ${i}</button></div>`).join("");
    expect(await check(`<div style="width:330px;overflow:hidden"><div style="display:flex">${slides}</div></div>`)).toBe("none found");
  }, T);
});

describe("the page behind a dialog", () => {
  const page = `<p style="color:#ccc">Pale text behind</p><button></button>`;
  it("is left out when the library only hides it from screen readers", async () => {
    const out = await check(`<div id=root><div aria-hidden=true>${page}</div><section aria-live=polite></section></div><div role=dialog style="position:fixed;top:90px;left:60px;width:300px;background:#fff"><p class=in style="color:#ccc">Pale in front</p><button>Close</button></div>`);
    expect(out).toContain("p.in");
    expect(out).not.toContain("behind");
  }, T);
  it("is not left out for a dialog that is closed", async () => {
    expect(await check(`<div>${page}</div><div role=dialog aria-modal=true style="display:none"><button>Close</button></div>`)).toContain("Pale text behind");
    expect(await check(`<div>${page}</div><div role=dialog aria-modal=true style="position:fixed;top:0;width:300px;transform:translateX(-400px)"><button>Close</button></div>`)).toContain("Pale text behind");
  }, T);
  it("may lie under an open menu that leaves the page usable", async () => {
    expect(await check(`<button>Columns</button><br><button>First row</button><button>Second row</button><div role=menu aria-label=Columns style="position:absolute;top:50px;left:16px;width:200px;height:60px;background:#fff"><div role=menuitem tabindex=0>Email</div></div>`)).toBe("none found");
  }, T);
  it("covers a menu when the menu is painted under it", async () => {
    const menu = (z: number) => `<div aria-hidden=true style="position:relative;background:#fff;height:300px"><button>Page</button><p>Rows of the table</p></div><div role=menu aria-label=Columns style="position:absolute;top:20px;left:20px;z-index:${z};background:#eee;pointer-events:auto;width:200px"><div role=menuitemcheckbox tabindex=0>Email</div><div role=menuitemcheckbox tabindex=0>Phone</div></div><style>body{pointer-events:none}</style>`;
    expect(await check(menu(-1))).toMatch(/popup is behind the page: div/);
    expect(await check(menu(5))).toBe("none found");
    // Nothing of the test stays behind in the page.
    expect(await l.browser.acquire().then((t) => t.list()[0]!.transport.send<{ result: { value: number } }>("Runtime.evaluate", { expression: "document.adoptedStyleSheets.length" })).then((r) => r.result.value)).toBe(0);
  }, T);
});

describe("what cannot be reached", () => {
  it("is reported when the page hides its overflow", async () => {
    const wide = `<div style="width:900px"><button style="float:right">Add user</button><p>Users</p></div>`;
    const out = await check(`<style>html{overflow-x:hidden}</style>${wide}`, [375, 1280]);
    expect(out).toMatch(/^at 375px: out of reach: button "Add user"/m);
    expect(out).not.toMatch(/^out of reach|1280px: out of reach/m);
    // It can be scrolled to in a box of its own.
    expect(await check(`<style>html{overflow-x:hidden}</style><div style="overflow-x:auto">${wide}</div>`, [375])).not.toContain("out of reach");
  }, T);
  it("is reported when a box cuts it away", async () => {
    expect(await check(`<main style="overflow:hidden"><button style="position:relative;left:3000px">Add user</button></main>`)).toMatch(/out of reach: button "Add user".*all of it/);
  }, T);
  it("is reported next to a neighbour of the same kind, once", async () => {
    const out = await check(`<main style="overflow:hidden;display:flex"><button class=b>Invite</button><button class=b style="position:relative;left:3000px"><span>Add user</span></button></main>`);
    expect(out.match(/out of reach/g)).toHaveLength(1);
    expect(out).toContain('button.b "Add user"');
  }, T);
  it("is reported once when a whole column is cut by the same bit", async () => {
    const out = await check(`<style>html{overflow-x:hidden}</style>${`<div><a class=face href=#a style="display:inline-block;width:80px;margin-left:-30px">Ada</a></div>`.repeat(4)}`);
    expect(out).toMatch(/^out of reach: a\.face.*14px lies.*and 3 more like it/);
    expect(out.match(/out of reach/g)).toHaveLength(1);
  }, T);
  it("is not what was put aside on purpose", async () => {
    expect(await check(`<style>html{overflow-x:hidden}</style>
      <a href=#m style="position:absolute;left:-9999px">Skip to content</a>
      <nav style="position:fixed;top:0;right:0;width:200px;transform:translateX(100%)"><a href=#a>Drawer link</a></nav>
      <nav style="position:fixed;top:0;right:-220px;width:200px"><a href=#b>Other drawer</a></nav><p id=m>Body</p>`)).toBe("none found");
  }, T);
});

describe("buttons", () => {
  it("that nobody can see are reported", async () => {
    expect(await check(`<button class=add style="opacity:0">Add user</button>`)).toMatch(/invisible control: button\.add/);
  }, T);
  it("that show on hover, or stand behind a drawn one, are not", async () => {
    expect(await check(`<style>.row button{opacity:0}.row:hover button{opacity:1}@media (min-width:1px){.g{opacity:0;&:is(:where(.group):focus-within *){opacity:1}}}</style>
      <div class=row>Ada <button>Delete</button></div><div class=group>Bob <button class=g>Remove</button></div>
      <label><input type=checkbox style="opacity:0"> Agree to the terms</label>
      <button style="opacity:0;pointer-events:none">Back to top</button><section style="opacity:0"><button>Fades in later</button></section>`)).toBe("none found");
  }, T);
  it("inside a field are part of it, others over a field are not", async () => {
    const field = (at: string, w = 32) => `<div style="position:relative;width:300px"><input aria-label=Password style="width:300px;height:40px;box-sizing:border-box"><button aria-label=Show style="position:absolute;width:${w}px;padding:0;height:32px;top:4px;${at}"></button></div>`;
    expect(await check(field("right:4px"))).toBe("none found");
    expect(await check(field("right:-10px", 60))).toContain("controls overlap");
  }, T);
  it("under one banner are one problem", async () => {
    const out = await check(`${"<button>Go</button> ".repeat(5)}<div class=bar style="position:fixed;inset:0 0 auto 0;height:90px;background:#eee"><p>Cookies</p></div>`);
    expect(out.match(/control is covered/g)).toHaveLength(1);
    expect(out).toContain("and 4 more like it");
  }, T);
  it("out of line with their neighbour are reported", async () => {
    const row = (more: string) => `<div style="display:flex;gap:8px"><button>Invite</button><button class=add style="${more}">Add user</button></div>`;
    expect(await check(row("position:relative;top:14px"))).toMatch(/controls out of line: button "Invite".*button\.add/);
    expect(await check(row(""))).toBe("none found");
    expect(await check(`<div style="width:150px"><button>One thing</button> <button>Another</button> <button>Third</button></div><p>See <a href=#a>this</a> and <a href=#b style="vertical-align:super">that</a></p>`)).toBe("none found");
  }, T);
});

describe("images", () => {
  it("out of proportion are reported, cropped or fitted ones are not", async () => {
    expect(await check(`<img id=pic alt=Preview style="width:300px;height:40px">${png(400, 300)}`)).toMatch(/squashed image: img#pic.*300px × 40px, the file is 400 × 300/);
    for (const ok of ["width:300px;height:40px;object-fit:cover", "width:200px", "width:200px;height:150px;padding:20px"]) expect(await check(`<img id=pic alt=Preview style="${ok}">${png(400, 300)}`), ok).toBe("none found");
  }, T);
});

describe("boxes", () => {
  const card = (text: string, more = "") => `<div class=card style="flex:0 0 200px;box-sizing:border-box;border:1px solid #999;background:#fff;padding:12px;${more}">${text}</div>`;
  const row = (...cards: string[]) => `<div style="display:flex;gap:12px;width:800px">${cards.join("")}</div>`;
  const revenue = "<div>Total revenue</div><div>+20.1% from last month</div>";
  it("over the text or the picture of the one next to them are reported, once", async () => {
    const out = await check(row(card(revenue), card("Sales", "margin-left:-60px"), card("Active")));
    expect(out).toMatch(/^covered by its neighbour: div "\+20\.1% from last month".* and div\.card/m);
    expect(out.match(/covered by/g)).toHaveLength(1);
    const icon = `<svg width=16 height=16 style="float:right"><rect width=16 height=16 /></svg>`;
    expect(await check(row(card(`${icon}Revenue`, "margin-right:-60px"), card("Sales")))).toContain("covered by its neighbour: svg");
  }, T);
  it("that only touch, float, or overlap nothing written are not", async () => {
    expect(await check(row(card(revenue), card("Sales"), card("Active")))).toBe("none found");
    // A card pulled up over a banner, and a stack of faces.
    expect(await check(`<section style="background:#dde;height:200px"><h1>Welcome</h1></section>${card("Sign in", "margin:-60px 40px 0;position:relative")}`)).toBe("none found");
    const face = `<img alt=Ada width=40 height=40 style="border-radius:50%;margin-left:-10px" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=">`;
    expect(await check(`<div style="padding:20px">${face.repeat(3)}</div>`)).not.toContain("on top of");
    expect(await check(`<p>Some text under a menu</p><div style="position:absolute;top:10px;left:10px;width:120px;height:60px;background:#eee">Menu</div>`)).not.toContain("covered by its neighbour");
    expect(await check(`<div style="position:sticky;top:0;background:#fff;height:60px;margin-bottom:-40px">Header</div><p>Under the header</p>`)).not.toContain("covered by its neighbour");
  }, T);
  it("that run off a page that cannot scroll are reported, a strip of slides is not", async () => {
    const hidden = "<style>html{overflow-x:hidden}</style>";
    const out = await check(`${hidden}<div style="display:grid;gap:12px">${card("Revenue", "width:640px").repeat(3)}</div>`, [375, 1280]);
    expect(out).toMatch(/^at 375px: out of reach: div\.card.*\(.*and 2 more like it/m);
    expect(out).not.toContain("1280px");
    expect(await check(`${hidden}<div style="overflow:hidden"><div style="display:flex;gap:12px">${card("Slide").repeat(4)}</div></div>`, [375])).toBe("none found");
    expect(await check(`<div style="overflow-x:auto">${card("Revenue", "width:640px")}</div>`, [375])).toBe("none found");
  }, T);
});

describe("a panel that scrolls", () => {
  const panel = (body: string) => `<main style="overflow:auto;width:340px;height:300px">${body}</main>`;
  it("sideways for one field or line of text is reported", async () => {
    expect(await check(panel(`<label>Name <input style="width:900px"></label>`))).toMatch(/panel scrolls sideways: input.* and main .*the first is 9\d\dpx wide, the second shows only 3\d\dpx/);
    // The box right around the field grew with it.
    expect(await check(panel(`<div style="overflow:auto;width:920px"><input aria-label=Name style="width:900px"></div>`))).toContain("panel scrolls sideways: input");
    expect(await check(panel(`<p style="width:700px">${LONG}</p><p style="width:700px">${LONG}</p><div style="height:400px"></div>`)).then((o) => o.match(/panel scrolls sideways/g))).toHaveLength(1);
  }, T);
  it("sideways for a table, code, a board or tabs is not", async () => {
    const wide = `<div style="display:flex">${`<section style="flex:0 0 200px"><h3>Column</h3><input aria-label=Add style="width:150px"></section>`.repeat(4)}</div>`;
    const cells = Array.from({ length: 9 }, (_, i) => `<td style="min-width:100px">Cell ${i}</td>`).join("");
    for (const ok of [wide, `<p style="width:700px">${LONG}</p>`, `<pre>${LONG}</pre>`, `<table><tr>${cells}</tr><tr><td colspan=9>${LONG}</td></tr></table>`, `<div style="white-space:nowrap">${"<a href=#a>One tab</a> ".repeat(12)}</div>`, `<input aria-label=Name style="width:200px">`]) expect(await check(panel(ok)), ok).toBe("none found");
  }, T);
});

describe("small things", () => {
  it("nobody can read or hit are reported", async () => {
    const out = await check(`<a href=#a style="font-size:8px">Terms</a><p style="font-size:7px">Fine print</p><p><button aria-label=Pick style="width:10px;height:10px;padding:0"></button></p>`);
    expect(out).toMatch(/text too small: a "Terms".*8px letters \(and 1 more like it/);
    expect(out).toContain("small target: button \"Pick\"");
  }, T);
  it("that are small for a reason are not", async () => {
    expect(await check(`<p>Water<sub style="font-size:8px">ab</sub>, <span style="font-size:10px">NEW</span></p><p style="font-size:6px">•</p><label><input type=checkbox> Agree to all of the terms</label>`)).toBe("none found");
  }, T);
});
