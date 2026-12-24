/** Dropdowns a library draws itself: a button that opens a list elsewhere on the page. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { live, refFor, type Live } from "./live.js";

let l: Live;
beforeAll(async () => void (l = await live()), 40_000);
afterAll(() => l?.stop());
const T = 25_000;

/** Opens on pointerdown and hides the page behind it, as Radix does. */
const page = (o: { options?: string; owns?: boolean; attrs?: string; pick?: string; before?: string; hides?: boolean } = {}) => `<main id=m>${o.before ?? ""}
  <button id=t role=combobox aria-expanded=false aria-label=Role ${o.attrs ?? ""}><span id=v>Pick a role</span></button></main>
  <template id=opts><div role=listbox id=lb style="position:absolute;top:80px;left:10px;width:200px;background:#fff">${o.options ?? `<div role=option>Admin</div><div role=option>Cashier</div><div role=option aria-disabled=true>Owner</div>`}</div></template>
  <script>
    t.addEventListener('pointerdown', () => { if (t.ariaExpanded === 'true') return; setTimeout(() => {
      document.body.append(opts.content.cloneNode(true)); t.ariaExpanded = 'true'; ${o.hides === false ? "" : "m.ariaHidden = 'true';"} ${o.owns === false ? "" : "t.setAttribute('aria-controls','lb');"}
      lb.addEventListener('click', (e) => { const x = e.target.closest('[role=option]'); if (!x) return; rec(x.textContent.trim()); ${o.pick ?? "v.textContent = x.innerText; lb.remove(); t.ariaExpanded = 'false'; m.removeAttribute('aria-hidden')"} });
    }, 120) });
  </script>`;
const type = async (ir: string, text: string) => l.session.perform({ id: refFor(ir, 'sel "Role"'), action: "type", text });

describe("type on a dropdown drawn by a library", () => {
  it("opens it and chooses the option with that label", async () => {
    for (const owns of [true, false]) {
      const r = await type(await l.open(page({ owns })), "Cashier");
      expect(r.changes).toContain("Cashier");
      expect(r.note).toBeUndefined();
      expect(l.records()).toEqual(["Cashier"]);
    }
  }, T);
  it("ignores case, and takes the first line of an option that says more", async () => {
    await type(await l.open(page()), "admin");
    expect(l.records()).toEqual(["Admin"]);
    await type(await l.open(page({ options: `<div role=option><div>Admin</div><small>May do all</small></div>`, pick: "v.textContent = 'Admin'" })), "Admin");
    expect(l.records()).toHaveLength(1);
  }, T);
  it("works on a list that is open already, and does nothing when it is chosen already", async () => {
    const ir = await l.open(page({ hides: false }));
    await l.session.perform({ id: refFor(ir, 'sel "Role"'), action: "click" });
    await type(ir, "Admin");
    expect(l.records()).toEqual(["Admin"]);
    const again = await l.open(page());
    await type(again, "Admin");
    await type(again, "Admin");
    expect(l.records()).toEqual(["Admin"]);
  }, T);
  it.each<[string, Parameters<typeof page>[0], string, RegExp]>([
    ["an option that is not there", {}, "Admins", /no option with that label/],
    ["a part of a label", {}, "Cash", /no option with that label/],
    ["a disabled option", {}, "Owner", /option is disabled/],
    ["two options alike", { options: `<div role=option>Admin</div><div role=option>Admin</div>` }, "Admin", /several options/],
    ["a disabled dropdown", { attrs: "disabled" }, "Admin", /disabled/],
    ["no text", {}, "", /cannot be cleared by typing/],
    ["an option of another list", { options: "", owns: false, before: `<div role=listbox aria-label=Other><div role=option tabindex=0 onclick="rec('WRONG')">Admin</div></div>` }, "Admin", /no list of options was seen/],
  ])("refuses %s and chooses nothing", async (_n, o, text, why) => {
    await expect(type(await l.open(page(o)), text)).rejects.toThrow(why);
    expect(l.records()).toEqual([]);
  }, T);
  it("says so when the dropdown does not show what was pressed", async () => {
    expect((await type(await l.open(page({ pick: "" })), "Admin")).note).toContain("does not show it");
  }, T);
  it("chooses where the options with a role are not the ones drawn", async () => {
    const r = await type(await l.open(`<div onmousedown="if (event.target !== t) event.preventDefault(); lb.hidden = false; t.setAttribute('aria-controls', 'ax')" style="width:200px;height:32px;border:1px solid"><div><span id=v>Pick</span><input id=t readonly role=combobox aria-label=Role style="width:20px"></div></div>
      <div id=lb hidden style="position:absolute;top:80px;width:200px"><div role=listbox id=ax style="width:0;height:0;overflow:hidden"><div role=option>Admin</div></div>
      <div onclick="v.textContent = event.target.textContent; rec(v.textContent)"><div>Admin</div><div>Cashier</div></div></div>`), "Cashier");
    expect(l.records()).toEqual(["Cashier"]);
    expect(r.note).toBeUndefined();
  }, T);
  it("waits for a list that is still moving into place", async () => {
    await type(await l.open(page({ options: `<div role=option>Admin</div><div role=option>Cashier</div><style>#lb{animation:in .4s .1s both}@keyframes in{from{transform:translateY(200px)}}</style>` })), "Cashier");
    expect(l.records()).toEqual(["Cashier"]);
    await type(await l.open(page({ options: `<div role=option>Admin</div><div role=option>Cashier</div><style>#lb{margin-left:-900px}</style><script>setTimeout(() => lb.style.marginLeft = 0, 90)</script>` })), "Cashier");
    expect(l.records()).toEqual(["Cashier"]);
  }, T);
  it("treats a field that wants no keyboard as a dropdown, and others as fields", async () => {
    const field = (mode: string) => `<div><span id=v></span><input id=t role=combobox aria-label=Role inputmode=${mode} oninput="rec('typed')" onclick="lb.hidden = false"></div><div role=listbox id=lb hidden><div role=option onclick="v.textContent = 'Admin'; rec('chosen')">Admin</div></div><script>t.setAttribute('aria-controls', 'lb')</script>`;
    await type(await l.open(field("none")), "Admin");
    expect(l.records()).toEqual(["chosen"]);
    await type(await l.open(field("text")), "Admin");
    expect(l.records()).toEqual(["typed"]);
  }, T);
  it("still refuses a plain button", async () => {
    const ir = await l.open(`<button aria-haspopup=menu>Role</button>`);
    await expect(l.session.perform({ id: refFor(ir, "Role"), action: "type", text: "x" })).rejects.toThrow("not a text field");
  }, T);
});
