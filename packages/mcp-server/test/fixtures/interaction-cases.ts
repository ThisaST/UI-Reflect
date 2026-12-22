/**
 * The interaction gauntlet: one tiny page per way a real UI can be awkward.
 *
 * Every page reports what actually happened with `rec(value)`, which POSTs to
 * the fixture server. Grading reads that record, never the tool's own answer,
 * so "said ok but nothing happened" shows up as what it is: a silent failure.
 *
 * Used by the live tests here and by `packages/bench/bin/interaction-bench.ts`,
 * which runs the same cases through other browser tools.
 */

export type Op =
  | { op: "click" | "dblclick" | "rightclick" | "hover"; on: string }
  | { op: "type"; on: string; text: string }
  | { op: "select"; on: string; text: string }
  | { op: "key"; key: string }
  | { op: "drag"; on: string; to: string }
  | { op: "upload"; on: string }
  | { op: "back" };

export interface InteractionCase {
  id: string;
  group: "click" | "type" | "choose" | "page" | "gesture" | "refuse";
  title: string;
  html: string;
  steps: Op[];
  /** What the page must have recorded last. For `refuse` cases: must be absent. */
  want?: string;
  /** The right answer is an error that says so, and an untouched page. */
  refuse?: true;
}

const btn = (attrs = "", label = "Go") => `<button ${attrs}>${label}</button>`;

export const CASES: InteractionCase[] = [
  // ---- clicking ------------------------------------------------------------
  { id: "click-plain", group: "click", title: "Plain button", html: btn(`onclick="rec('hit')"`), steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-pointerdown", group: "click", title: "Acts on pointerdown (Radix-style menus)", html: btn(`onpointerdown="rec('hit')"`), steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-trusted", group: "click", title: "Ignores untrusted events", html: btn(`onclick="event.isTrusted&&rec('hit')"`), steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-below-fold", group: "click", title: "Far below the fold", html: `<div style="height:4000px"></div>${btn(`onclick="rec('hit')"`)}<div style="height:2000px"></div>`, steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-nested-scroll", group: "click", title: "Inside a scrolled panel under a sticky header", html: `<div style="height:200px;overflow:auto;border:1px solid"><div style="position:sticky;top:0;height:60px;background:#ccc;z-index:2">Header</div><div style="height:900px"></div>${btn(`onclick="rec('hit')"`)}<div style="height:900px"></div></div>`, steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-moving", group: "click", title: "Slides in for 600 ms", html: `<style>@keyframes s{from{transform:translateX(700px)}}button{animation:s .6s linear}</style>${btn(`onclick="rec('hit')"`)}`, steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-hidden-checkbox", group: "click", title: "Custom checkbox (real input hidden, label styled)", html: `<style>#c{position:absolute;opacity:0;width:0;height:0}</style><label><input id=c type=checkbox onchange="rec(this.checked)"><span style="display:inline-block;padding:9px;border:1px solid">Agree</span></label>`, steps: [{ op: "click", on: "Agree" }], want: "true" },
  { id: "click-wrapped-link", group: "click", title: "Link broken over two lines", html: `<div style="width:260px;font:20px monospace">aaaaaaaaaaaaaaaa <a href="#x" onclick="rec('hit')">wrapped link</a> bbbbbbb</div>`, steps: [{ op: "click", on: "wrapped link" }], want: "hit" },
  { id: "click-shadow", group: "click", title: "Inside an open shadow root", html: `<x-b></x-b><script>customElements.define("x-b",class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:"open"});r.innerHTML="<button>Go</button>";r.querySelector("button").onclick=()=>rec("hit")}})</script>`, steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-closed-shadow", group: "click", title: "Inside a closed shadow root", html: `<x-b></x-b><script>customElements.define("x-b",class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:"closed"});r.innerHTML="<button>Go</button>";r.querySelector("button").onclick=()=>rec("hit")}})</script>`, steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-iframe", group: "click", title: "Inside a same-origin iframe", html: `<p>Host</p><iframe src="/inner?case=click-iframe" width=300 height=120></iframe>`, steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-xo-iframe", group: "click", title: "Inside a cross-origin iframe (payment-form style)", html: `<p>Host</p><iframe src="{{other}}/inner?case=click-xo-iframe" width=300 height=120></iframe>`, steps: [{ op: "click", on: "Go" }], want: "hit" },
  { id: "click-details", group: "click", title: "Native disclosure", html: `<details ontoggle="rec(this.open)"><summary>More</summary>Body</details>`, steps: [{ op: "click", on: "More" }], want: "true" },
  { id: "click-modal", group: "click", title: "Button in an open <dialog>", html: `${btn("", "Behind")}<dialog id=d><button onclick="rec('hit')">Go</button></dialog><script>d.showModal()</script>`, steps: [{ op: "click", on: "Go" }], want: "hit" },

  // ---- typing --------------------------------------------------------------
  { id: "type-input", group: "type", title: "Text field, replacing its value", html: `<label>Name <input value="old" oninput="rec(this.value)"></label>`, steps: [{ op: "type", on: "Name", text: "new" }], want: "new" },
  { id: "type-clear", group: "type", title: "Clearing a field", html: `<label>Name <input value="old" oninput="rec('['+this.value+']')"></label>`, steps: [{ op: "type", on: "Name", text: "" }], want: "[]" },
  { id: "type-textarea", group: "type", title: "Several lines in a textarea", html: `<label>Note <textarea oninput="rec(this.value.split('\\n').length)"></textarea></label>`, steps: [{ op: "type", on: "Note", text: "a\nb\nc" }], want: "3" },
  { id: "type-contenteditable", group: "type", title: "Rich-text editor, replacing its content", html: `<div role=textbox aria-label=Body contenteditable oninput="rec(this.textContent)">old text</div>`, steps: [{ op: "type", on: "Body", text: "new" }], want: "new" },
  { id: "type-date", group: "type", title: "Date picker", html: `<label>Due <input type=date onchange="rec(this.value)"></label>`, steps: [{ op: "type", on: "Due", text: "2026-12-24" }], want: "2026-12-24" },
  { id: "type-time", group: "type", title: "Time picker", html: `<label>At <input type=time onchange="rec(this.value)"></label>`, steps: [{ op: "type", on: "At", text: "14:30" }], want: "14:30" },
  { id: "type-number", group: "type", title: "Number field", html: `<label>Qty <input type=number value=1 oninput="rec(this.value)"></label>`, steps: [{ op: "type", on: "Qty", text: "42" }], want: "42" },
  { id: "type-range", group: "type", title: "Range slider", html: `<label>Volume <input type=range min=0 max=100 value=10 oninput="rec(this.value)"></label>`, steps: [{ op: "type", on: "Volume", text: "70" }], want: "70" },
  { id: "type-color", group: "type", title: "Colour picker", html: `<label>Tint <input type=color oninput="rec(this.value)"></label>`, steps: [{ op: "type", on: "Tint", text: "#336699" }], want: "#336699" },
  { id: "type-controlled", group: "type", title: "Framework-controlled field (value setter tracked)", html: `<label>Name <input id=i></label><script>let last="";const p=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value");Object.defineProperty(i,"value",{get(){return p.get.call(this)},set(v){last=v;p.set.call(this,v)}});i.addEventListener("input",()=>{const v=p.get.call(i);if(v!==last)rec(v)})</script>`, steps: [{ op: "type", on: "Name", text: "ada" }], want: "ada" },
  { id: "key-enter", group: "type", title: "Search that runs on Enter", html: `<label>Find <input onkeydown="event.key==='Enter'&&rec(this.value)"></label>`, steps: [{ op: "type", on: "Find", text: "shoes" }, { op: "key", key: "Enter" }], want: "shoes" },
  { id: "key-escape", group: "type", title: "Escape closes a dialog", html: `<dialog id=d onclose="rec('closed')"><button>Inside</button></dialog><script>d.showModal()</script>`, steps: [{ op: "key", key: "Escape" }], want: "closed" },
  { id: "key-arrows", group: "type", title: "Autocomplete driven by arrow keys", html: `<label>City <input role=combobox aria-expanded=true aria-controls=l onkeydown="if(event.key==='ArrowDown')n++;if(event.key==='Enter')rec(['Oslo','Rome','Lima'][n])"></label><ul id=l role=listbox aria-label=Cities><li role=option>Oslo<li role=option>Rome<li role=option>Lima</ul><script>n=-1</script>`, steps: [{ op: "click", on: "City" }, { op: "key", key: "ArrowDown" }, { op: "key", key: "ArrowDown" }, { op: "key", key: "Enter" }], want: "Rome" },

  // ---- choosing ------------------------------------------------------------
  { id: "select-native", group: "choose", title: "Native dropdown", html: `<label>Status <select onchange="rec(this.value)"><option>All<option>Paid<option>Refunded</select></label>`, steps: [{ op: "select", on: "Status", text: "Paid" }], want: "Paid" },
  { id: "select-custom", group: "choose", title: "Custom dropdown that opens on mousedown", html: `<button aria-haspopup=listbox onmousedown="l.hidden=false">Plan</button><ul id=l role=listbox aria-label=Plans hidden><li role=option onpointerup="rec('Pro')">Pro<li role=option>Free</ul>`, steps: [{ op: "click", on: "Plan" }, { op: "click", on: "Pro" }], want: "Pro" },
  { id: "radio", group: "choose", title: "Radio button", html: `<label><input type=radio name=r value=a onchange="rec(this.value)">Air</label><label><input type=radio name=r value=s onchange="rec(this.value)">Sea</label>`, steps: [{ op: "click", on: "Sea" }], want: "s" },
  { id: "upload", group: "choose", title: "File upload", html: `<label>Avatar <input type=file onchange="rec(this.files[0].name)"></label>`, steps: [{ op: "upload", on: "Avatar" }], want: "upload.txt" },

  // ---- what the page does back ----------------------------------------------
  { id: "alert", group: "page", title: "alert() while handling the click", html: btn(`onclick="alert('Saved');rec('after')"`), steps: [{ op: "click", on: "Go" }], want: "after" },
  { id: "beforeunload", group: "page", title: "Leaving a page that asks to stay", html: `<label>Name <input oninput="onbeforeunload=e=>{e.preventDefault();e.returnValue='x'}"></label><a href="/done?case=beforeunload">Leave</a>`, steps: [{ op: "type", on: "Name", text: "x" }, { op: "click", on: "Leave" }], want: "done" },
  { id: "new-tab", group: "page", title: "Link that opens a new tab, then a button there", html: `<a href="/inner?case=new-tab" target=_blank>Open</a>`, steps: [{ op: "click", on: "Open" }, { op: "click", on: "Go" }], want: "hit" },
  { id: "late-content", group: "page", title: "Content that arrives from a slow request (700 ms)", html: `${btn(`onclick="fetch('/slow?ms=700').then(()=>{o.innerHTML='<button onclick=rec(&quot;hit&quot;)>Next</button>'})"`)}<div id=o></div>`, steps: [{ op: "click", on: "Go" }, { op: "click", on: "Next" }], want: "hit" },
  { id: "rerender", group: "page", title: "Framework replaced the button since the last look", html: `<div id=o></div><script>const draw=()=>{o.innerHTML='<button onclick="rec(1)">Go</button>'};draw();setTimeout(draw,1500)</script>`, steps: [{ op: "hover", on: "Go" }, { op: "click", on: "Go" }], want: "1" },
  { id: "back", group: "page", title: "Browser Back after following a link", html: `<a href="/inner?case=x">Away</a><script>addEventListener("pageshow",()=>{const n=+(sessionStorage.n||0)+1;sessionStorage.n=n;rec(n)})</script>`, steps: [{ op: "click", on: "Away" }, { op: "back" }], want: "2" },

  // ---- gestures --------------------------------------------------------------
  { id: "hover-menu", group: "gesture", title: "Menu that opens on hover", html: `<style>#m{display:none}#w:hover #m{display:block}</style><div id=w style="width:200px"><button>Products</button><div id=m><button onclick="rec('hit')">Shoes</button></div></div>`, steps: [{ op: "hover", on: "Products" }, { op: "click", on: "Shoes" }], want: "hit" },
  { id: "dblclick", group: "gesture", title: "Double click", html: btn(`ondblclick="rec('dbl')"`), steps: [{ op: "dblclick", on: "Go" }], want: "dbl" },
  { id: "rightclick", group: "gesture", title: "Context menu", html: btn(`oncontextmenu="rec('ctx')"`), steps: [{ op: "rightclick", on: "Go" }], want: "ctx" },
  { id: "drag-html5", group: "gesture", title: "HTML drag and drop", html: `<button draggable=true ondragstart="event.dataTransfer.setData('text','card')">Card</button><div style="height:80px"></div><button ondragover="event.preventDefault()" ondrop="event.preventDefault();rec(event.dataTransfer.getData('text'))" style="width:200px;height:80px">Done column</button>`, steps: [{ op: "drag", on: "Card", to: "Done column" }], want: "card" },
  { id: "drag-pointer", group: "gesture", title: "Pointer-based drag (dnd-kit style)", html: `<button style="touch-action:none" onpointerdown="this.setPointerCapture(event.pointerId);s=event.clientY" onpointermove="if(s)m++" onpointerup="rec(m>=2&&event.clientY-s>60?'moved':'short')">Card</button><div style="height:120px"></div><button>Target</button><script>s=0;m=0</script>`, steps: [{ op: "drag", on: "Card", to: "Target" }], want: "moved" },

  // ---- things that must be refused --------------------------------------------
  { id: "no-disabled", group: "refuse", title: "Clicking a disabled button", html: `<div onclick="rec('hit')">${btn("disabled")}</div>`, steps: [{ op: "click", on: "Go" }], refuse: true },
  { id: "no-covered", group: "refuse", title: "Clicking a button under an overlay", html: `${btn(`onclick="rec('hit')"`)}<div role=dialog aria-label=Cookies style="position:fixed;inset:0;background:#0008"></div>`, steps: [{ op: "click", on: "Go" }], refuse: true },
  { id: "no-readonly", group: "refuse", title: "Typing in a read-only field", html: `<label>Id <input readonly value=7 oninput="rec(this.value)"></label>`, steps: [{ op: "type", on: "Id", text: "8" }], refuse: true },
  { id: "no-type-button", group: "refuse", title: "Typing on a button after editing a field", html: `<label>Name <input oninput="if(this.value!=='ok')rec(this.value)"></label>${btn()}`, steps: [{ op: "type", on: "Name", text: "ok" }, { op: "type", on: "Go", text: "oops" }], refuse: true },
  { id: "no-option", group: "refuse", title: "Choosing an option that does not exist", html: `<label>Status <select onchange="rec(this.value)"><option>All<option>Paid</select></label>`, steps: [{ op: "select", on: "Status", text: "Nope" }], refuse: true },
  { id: "no-bad-date", group: "refuse", title: "A date the field cannot hold", html: `<label>Due <input type=date onchange="rec(this.value)"></label>`, steps: [{ op: "type", on: "Due", text: "tomorrow" }], refuse: true },
];
