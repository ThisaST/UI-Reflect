/**
 * Functions that run inside the page, always in an isolated world: they share
 * the DOM with the page but not its JavaScript, so a page that replaces
 * `setTimeout` or `Element.prototype.click` cannot mislead them.
 *
 * Kept as strings because they are sent to Chrome, not called here.
 */

/**
 * Listen for presses. Safe to run again: the same function is only added once,
 * and `document.open()` takes listeners away without making a new window.
 */
const HEAR = `globalThis.__uirHear ||= (e) => { const u = globalThis.__uir; if (u && u.seen) u.seen(e); }; addEventListener("pointerdown", globalThis.__uirHear, true);`;

/** Shared helpers, prepended to the functions that need them. */
const HELPERS = `
const elementOf = (n) => n.nodeType === 1 ? n : n.parentElement;
const up = (n) => n.parentNode || n.host || null;
const inside = (outer, n) => { for (; n; n = up(n)) if (n === outer) return true; return false; };
const tick = () => new Promise((r) => { let d = false; const go = () => { if (!d) { d = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 40); });
const hitAt = (el, x, y) => {
  let h = el.getRootNode().elementFromPoint(x, y);
  while (h && h.shadowRoot) { const n = h.shadowRoot.elementFromPoint(x, y); if (!n || n === h) break; h = n; }
  return h;
};
const TAKES_CLICKS = 'a[href],button,select,summary,input[type=checkbox],input[type=radio],input[type=submit],input[type=button],input[type=file],[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=menuitem],[role=tab]';
/** A different control sitting between \`outer\` and what is under the pointer. */
const other = (outer, n) => {
  for (; n && n !== outer; n = up(n)) if (n.nodeType === 1 && n.matches(TAKES_CLICKS) && !n.closest('[aria-hidden="true"]')) return n;
  return null;
};
const isDisabled = (el) => el.matches(":disabled") || !!el.closest('[aria-disabled="true"]') || !!el.closest("[inert]");
`;

/**
 * Find where to put the pointer so that it lands on \`this\`.
 *
 * Scrolls the element into view, waits for it to stop moving, and only accepts
 * a point where the browser itself says this element is on top. A form control
 * that is visually hidden is reached through its label, as a person would.
 * Leaves a listener behind so \`LANDED\` can tell where the press really went.
 */
export const LOCATE = `async function(needEnabled, patience, strict){${HELPERS}
  const el = elementOf(this);
  const limit = performance.now() + patience;
  let why = "nobox", cover = null;
  globalThis.__uir = { cover: null, landed: null, seen: null };
  ${HEAR}
  // The one control in here when it has all the words, as in a padded <li role=menuitem><a>: it is what this is for.
  const sole = (e) => {
    const c = strict && !e.hasAttribute("aria-label") && !e.hasAttribute("aria-labelledby") ? e.querySelectorAll(TAKES_CLICKS) : [];
    const words = e.textContent.trim();
    return c.length === 1 && words && c[0].textContent.trim() === words ? [c[0]] : [];
  };
  // A field that is there for the keyboard only (react-select), or lies under its
  // own placeholder or wrapper (Element Plus, Vuetify): a person presses the box
  // drawn around it, which holds no other control.
  const FIELD = "input,textarea,select,[role=combobox],[role=listbox],[contenteditable]";
  const around = () => {
    const out = [];
    if (!el.matches(FIELD)) return out;
    for (let n = up(el), i = 0; n && n.nodeType === 1 && n !== document.body && i < 5; n = up(n), i++) {
      if ([...n.querySelectorAll(TAKES_CLICKS + "," + FIELD)].some((c) => !inside(el, c) && !inside(c, el) && c.type !== "hidden")) break;
      const r = n.getBoundingClientRect();
      if (r.width >= 8 && r.height >= 8) out.push(n);
    }
    return out;
  };
  for (;;) {
    // Other controls that sit where this element is, with a point on each.
    const within = new Map();
    let outside = null;
    if (!el || !el.isConnected) return { s: "gone" };
    if (needEnabled && isDisabled(el)) why = "disabled";
    else for (const t of [...sole(el), el, ...(el.labels || []), ...around()]) {
      const boxOf = t !== el && inside(t, el) && !(el.labels && [...el.labels].includes(t)) ? t : null;
      // A box much larger than its field may hold a mask or a panel over it.
      if (boxOf && why === "covered" && boxOf.getBoundingClientRect().height > Math.max(80, 3 * el.getBoundingClientRect().height)) break;
      const labels = [...(el.labels || [])];
      // Under the pointer: this element, or its label, and not another control within them.
      const go = (x, y, own, inner) => {
        __uir.seen = (e) => {
          const at = e.composedPath()[0];
          // From inside a closed shadow root only its host is visible out here.
          const hosted = at.getRootNode && at.getRootNode() !== el.getRootNode() && inside(at, el);
          __uir.seen = null;
          __uir.landed = !!own(at) || !!hosted;
          if (!__uir.landed) __uir.cover = at;
        };
        if (inner) __uir.cover = inner;
        return { s: "ok", x, y, w: innerWidth, h: innerHeight, drag: !!el.closest('[draggable="true"],a[href],img'), filled: !!inner, boxed: !!boxOf };
      };
      const mine = (h) => { if (!h) return false; if (boxOf) return inside(boxOf, h); if (inside(el, h)) return !(strict && other(el, h)); const l = labels.find((x) => inside(x, h)); return !!l && !other(l, h); };
      for (const block of ["nearest", "center", "end", "start"]) {
        t.scrollIntoView({ block, inline: block, behavior: "instant" });
        let a = t.getBoundingClientRect();
        const calm = performance.now() + 1500;
        for (let same = 0; same < 2 && performance.now() < calm; ) {
          await tick();
          const b = t.getBoundingClientRect();
          same = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height) < 0.5 ? same + 1 : 0;
          a = b;
        }
        let rects = [...t.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        // A box-less wrapper (display:contents, or an anchor around a block): aim at what it shows.
        if (!rects.length) rects = [...t.querySelectorAll("*")].slice(0, 50).map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
        for (const r of rects) {
          const x0 = Math.max(0, r.left), x1 = Math.min(innerWidth, r.right), y0 = Math.max(0, r.top), y1 = Math.min(innerHeight, r.bottom);
          if (x1 - x0 < 1 || y1 - y0 < 1) continue;
          for (const [fx, fy] of [[.5, .5], [.25, .5], [.75, .5], [.5, .25], [.5, .75], [.06, .5], [.94, .5], [.1, .1], [.9, .1], [.1, .9], [.9, .9]]) {
            const x = x0 + (x1 - x0) * fx, y = y0 + (y1 - y0) * fy, h = hitAt(t, x, y);
            if (mine(h)) return go(x, y, mine);
            const o = h && inside(el, h) && other(el, h);
            if (o && sole(el)[0] === o) return go(x, y, (n) => inside(o, n), o);
            if (o) within.set(o, [x, y]);
            else if (h) outside = h;
            // In the middle of the screen no header or footer is in the way, so what is there is to blame.
            if (h) { why = "covered"; if (!cover || block === "center") cover = outside || h; }
          }
        }
        // One control fills this one, as in <li role=tab><a>…</a></li>: pressing it is pressing this.
        // Judged by size, since the rest of a card may just be out of view or under a header.
        if (within.size === 1) for (const [o, [x, y]] of within) {
          const i = o.getBoundingClientRect(), w = Math.min(a.right, i.right) - Math.max(a.left, i.left), h = Math.min(a.bottom, i.bottom) - Math.max(a.top, i.top);
          if (w * h >= 0.8 * a.width * a.height && inside(o, hitAt(t, x, y))) return go(x, y, (n) => inside(o, n), o);
        }
      }
    }
    if (performance.now() > limit) break;
    await new Promise((r) => setTimeout(r, 80));
  }
  __uir.cover = cover;
  if (why === "covered" && el && inside(el, cover)) why = "several";
  return { s: why };
}`;

/**
 * Runs before any script of a page, so that our listener hears a press even if
 * the page stops the event first.
 */
export const EARLY = HEAR;

/** Is the element still part of the page? */
export const CONNECTED = `function(){ return this.isConnected; }`;

/** Watch for a drop, which only fires where the page accepts what is dragged. */
export const WATCH_DROP = `function(){ globalThis.__uirDropped = false; addEventListener("drop", () => { globalThis.__uirDropped = true; }, { capture: true, once: true }); }`;
export const DROPPED = `function(){ return globalThis.__uirDropped; }`;

/** Did the press that followed \`LOCATE\` reach its element? null = the page never got one. */
export const LANDED = `function(){ return globalThis.__uir ? __uir.landed : null; }`;

/** After a press on the box around a field: did the field notice? */
export const FIELD_TOOK_PRESS = `function(){${HELPERS} const el = elementOf(this), a = el && el.getRootNode().activeElement; return !el || !el.isConnected || (!!a && inside(el, a)) || el.getAttribute("aria-expanded") === "true"; }`;

/** The element in the way, or one of its ancestors. */
export const COVER = `function(depth){ let n = globalThis.__uir && __uir.cover; for (; n && depth > 0; depth--) { n = n.parentNode || n.host; } return n && n.nodeType === 1 ? n : null; }`;

/** Is \`this\` (an iframe) what the page shows at this point? */
export const SHOWN_AT = `function(x, y){${HELPERS} const h = hitAt(this, x, y); if (h === this) return true; (globalThis.__uir ||= {}).cover = h; return false; }`;

/** Script click, for an element that has no box anywhere to press. */
export const SCRIPT_CLICK = `function(){ const el = this.nodeType === 1 ? this : this.parentElement; el.click(); }`;

/** Move keyboard focus to \`this\`; says whether it got there. */
export const FOCUS = `function(){${HELPERS}
  const el = elementOf(this);
  if (!el || !el.isConnected) return "gone";
  el.scrollIntoView({ block: "nearest", behavior: "instant" });
  el.focus({ preventScroll: true });
  return inside(el, el.getRootNode().activeElement) ? "ok" : "no-focus";
}`;

/**
 * Get a field ready for text. Returns "insert" once it is focused with its old
 * content selected; "set" when the value was written directly (pickers and
 * sliders take no typing); otherwise why it cannot take this text.
 */
export const FILL = `function(text){${HELPERS}
  let el = elementOf(this);
  if (!el || !el.isConnected) return "gone";
  if (el.localName === "label" && el.control) el = el.control;
  const input = el.localName === "input", area = el.localName === "textarea";
  if (!input && !area && !el.isContentEditable) {
    // A widget wrapped around one real field, such as a combobox.
    const inner = el.querySelectorAll('input:not([type=hidden]),textarea,[contenteditable=""],[contenteditable="true"]');
    if (inner.length !== 1) return "not-text";
    el = inner[0];
  }
  // A dropdown built on a field that wants no keyboard (Vuetify) takes no text either.
  if (el.matches("[role=combobox][inputmode=none]")) return "not-text";
  const type = el.localName === "input" ? el.type : "text";
  if (["checkbox", "radio", "file", "button", "submit", "reset", "image", "hidden"].includes(type)) return type === "file" ? "file" : "not-text";
  if (isDisabled(el)) return "disabled";
  if (el.readOnly || el.getAttribute("aria-readonly") === "true") return "readonly";
  el.scrollIntoView({ block: "nearest", behavior: "instant" });
  globalThis.__uirField = el;
  globalThis.__uirBefore = "value" in el ? el.value : el.innerText;
  // Did the page hear of the text, or take it away before the field got it?
  globalThis.__uirInput = globalThis.__uirStopped = false;
  el.addEventListener("input", () => { globalThis.__uirInput = true; }, { capture: true, once: true });
  addEventListener("beforeinput", (e) => { if (e.defaultPrevented) globalThis.__uirStopped = true; }, { once: true });
  if (["date", "time", "month", "week", "datetime-local", "range", "color"].includes(type)) {
    const set = (v) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
    const old = el.value, want = type === "color" ? text.trim().toLowerCase() : text.trim();
    el.focus();
    set(want);
    const good = type === "range" ? want !== "" && Number(el.value) === Number(want)
      : type === "datetime-local" ? el.value === want.replace(" ", "T") || new Date(el.value).getTime() === new Date(want).getTime() : el.value === want;
    if (!good) { set(old); return "bad-" + type; }
    if (el.value !== old) {
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return "set";
  }
  el.focus({ preventScroll: true });
  // Focus may be on the editor around the element, but on nothing else.
  const has = el.getRootNode().activeElement;
  if (!has || !(inside(el, has) || (has.isContentEditable && inside(has, el)))) return "no-focus";
  if (el.select) el.select();
  else { const s = getSelection(), r = document.createRange(); r.selectNodeContents(el); s.removeAllRanges(); s.addRange(r); }
  return "insert";
}`;

/** Does the field prepared by \`FILL\` still have the keyboard? */
export const FIELD_FOCUSED = `function(){ const el = globalThis.__uirField, r = el && el.getRootNode(), a = r && r.activeElement; return !!a && (a === el || el.contains(a) || (a.isContentEditable && a.contains(el))); }`;

/**
 * What the field prepared by \`FILL\` holds now, or null when it is gone.
 * \`unchanged\` when the text never reached it; \`stopped\` when that was the
 * page's doing, as in editors that draw the text themselves a moment later.
 */
export const FIELD_VALUE = `async function(text){
  const el = globalThis.__uirField, now = () => "value" in el ? el.value : el.innerText;
  const waiting = () => el && el.isConnected && !globalThis.__uirInput && now() === __uirBefore && __uirBefore.trim() !== text.trim();
  for (const t = performance.now(); waiting() && performance.now() - t < (globalThis.__uirStopped ? 1500 : 300); ) await new Promise((r) => setTimeout(r, 20));
  if (waiting()) return { unchanged: true, stopped: globalThis.__uirStopped };
  return el && el.isConnected ? now() : null;
}`;

/**
 * A native \`<select>\` ignores both \`option.click()\` and inserted text, so set
 * the option directly and fire the events a person's choice would.
 *
 * With \`text\`, picks the option with that label or value. Without it (a click),
 * \`this\` must be the option itself. Returns null for anything else.
 */
export const PICK_OPTION = `function(text){
  const select = this.closest && this.closest("select");
  const byClick = text === undefined || text === null;
  if (!select) return null;
  if (select.matches(":disabled")) return "disabled";
  if (byClick && this.localName !== "option") return this === select ? (select.focus(), "opened") : null;
  let option = this;
  if (!byClick) {
    const want = text.trim(), options = [...select.options];
    const find = (test) => { const hits = options.filter(test); return hits.find((o) => !o.matches(":disabled")) || hits[0]; };
    option = find((o) => o.label.trim() === want) || find((o) => o.value === want) ||
      find((o) => o.label.trim().toLowerCase() === want.toLowerCase());
    if (!option) return "no-match";
  }
  if (option.matches(":disabled")) return "disabled";
  select.scrollIntoView({ block: "nearest", behavior: "instant" });
  select.focus();
  if (select.multiple && byClick) option.selected = !option.selected;
  else if (option.selected && select.selectedOptions.length === 1) return "ok";
  else select.selectedIndex = option.index;
  select.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return "ok";
}`;

/**
 * Is \`this\` a dropdown that a library draws itself: a button, not a field to
 * type in? Remembers which options were on the page before it opens.
 */
export const LIST_TRIGGER = `function(){${HELPERS}
  const el = elementOf(this);
  if (!el || !el.isConnected || !el.matches("[role=combobox],[aria-haspopup=listbox]")) return null;
  if (isDisabled(el)) return "disabled";
  // aria-readonly alone may only mean that it takes no typing (react-select).
  const root = el.getRootNode();
  globalThis.__uirList = { el, before: new Set(root.querySelectorAll("[role=option]")) };
  // A placeholder is not a choice, even when it reads like one.
  return { open: el.getAttribute("aria-expanded") === "true", shows: el.hasAttribute("data-placeholder") ? "" : (el.value || el.innerText || "").replace(/\\s+/g, " ").trim() };
}`;

/**
 * Wait for the list that \`LIST_TRIGGER\` found to open and find the option with
 * this label. Only in the list the dropdown says is its own, or among options
 * that were not there before.
 */
export const LIST_OPTION = `async function(text, wasOpen){${HELPERS}
  const { el, before } = globalThis.__uirList, root = el.getRootNode();
  const tidy = (s) => (s || "").replace(/\\s+/g, " ").trim(), want = tidy(text);
  const drawn = (o) => { const r = o.getBoundingClientRect(); return r.width > 1 && r.height > 1 && o.checkVisibility({ visibilityProperty: true }); };
  const own = () => (el.getAttribute("aria-controls") || el.getAttribute("aria-owns") || "").split(/\\s+/).map((id) => id && root.getElementById(id)).filter(Boolean);
  const options = () => { const lists = own(), all = [...root.querySelectorAll("[role=option]")].filter(drawn);
    const mine = all.filter((o) => lists.some((l) => l.contains(o)));
    // Ant Design keeps the options with a role in a list without size, and draws others beside it.
    if (!mine.length) for (const l of lists) { let box = l; for (let i = 0; i < 3 && box && !drawn(box); i++) box = box.parentElement;
      if (box && box !== l && box !== document.body && drawn(box)) mine.push(...[...box.querySelectorAll("*")].filter((e) => !l.contains(e) && drawn(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))); }
    return lists.length ? mine : wasOpen ? [] : all.filter((o) => !before.has(o)); };
  const labels = (o) => [[o.getAttribute("aria-label"), ...(o.getAttribute("aria-labelledby") || "").split(/\\s+/).map((id) => id && root.getElementById(id)?.textContent), o.innerText].map(tidy), [tidy((o.innerText || "").trim().split("\\n")[0])]];
  globalThis.__uirList.want = want;
  // A list that has just opened slides or grows into place, and may be put elsewhere first.
  const calm = async (o) => {
    let at = "", since = performance.now();
    for (const t = since; performance.now() - t < 1500; await new Promise((r) => setTimeout(r, 30))) {
      const r = o.getBoundingClientRect(), now = [r.x, r.y, r.width, r.height].map(Math.round).join();
      let moves = false;
      for (let n = o; n && n.getAnimations && !moves; n = up(n)) moves = n.getAnimations().some((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity);
      if (now !== at || moves) { at = now; since = performance.now(); }
      else if (performance.now() - since > 120) return;
    }
  };
  const start = performance.now(); let first = 0;
  for (;;) {
    const list = options(), now = performance.now();
    if (list.length && !first) first = now;
    for (const tier of [0, 1]) for (const same of [(a) => a === want, (a) => a.toLowerCase() === want.toLowerCase()]) {
      const hits = want ? list.filter((o) => labels(o)[tier].some(same)) : [];
      if (hits.length > 1) return "several";
      if (hits.length === 1) {
        const o = globalThis.__uirList.option = hits[0];
        if (isDisabled(o) || o.hasAttribute("data-disabled")) return "disabled";
        await calm(o);
        if (!o.isConnected) break;
        globalThis.__uirList.many = !!o.closest("[aria-multiselectable=true]");
        return globalThis.__uirList.many && o.getAttribute("aria-selected") === "true" ? "already" : "found";
      }
    }
    if (first ? now - first > 1000 : now - start > 2500) return first ? "no-match" : "no-list";
    await new Promise((r) => setTimeout(r, 50));
  }
}`;

/** The option itself. */
export const LIST_FOUND = `function(){ return globalThis.__uirList.option; }`;

/** Does the dropdown show the option that was pressed? */
export const LIST_SHOWS = `async function(){
  const { el, option, many, want } = globalThis.__uirList;
  const has = (s) => { const t = " " + (s || "").replace(/\\s+/g, " ").toLowerCase() + " ", w = want.toLowerCase(), i = t.indexOf(w); return i > 0 && !/[\\p{L}\\p{N}]/u.test(t[i - 1]) && !/[\\p{L}\\p{N}]/u.test(t[i + w.length]); };
  for (const t = performance.now(); performance.now() - t < 1000; await new Promise((r) => setTimeout(r, 50))) {
    if (!el.isConnected) return true; // drawn anew with its new value
    // A field keeps its text beside it, in the box they share.
    let box = el; if (el.localName === "input") for (let i = 0; i < 2 && box.parentElement; i++) box = box.parentElement;
    if (has(el.value) || has(box.innerText)) return true;
    if (many && option.isConnected && option.getAttribute("aria-selected") === "true") return true;
  }
  return false;
}`;

/** The file input behind \`this\`, if there is exactly one obvious one. */
export const FILE_INPUT = `function(){
  const el = this.nodeType === 1 ? this : this.parentElement;
  if (!el) return null;
  if (el.localName === "input" && el.type === "file") return el;
  if (el.control && el.control.type === "file") return el.control;
  const inner = el.querySelectorAll("input[type=file]");
  return inner.length === 1 ? inner[0] : null;
}`;

/** What a file input takes. */
export const FILE_RULES = `function(){ return { disabled: this.matches(":disabled"), many: this.multiple || this.webkitdirectory }; }`;

/** Scroll the nearest scrollable box around \`this\` (or the page). True if it moved. */
export const SCROLL_BY = `function(how){
  let el = this.nodeType === 1 ? this : this.parentElement;
  const page = document.scrollingElement || document.documentElement;
  const vertical = how !== "left" && how !== "right";
  const canScroll = (e) => { const s = getComputedStyle(e), o = vertical ? s.overflowY : s.overflowX;
    return /auto|scroll/.test(o) && (vertical ? e.scrollHeight > e.clientHeight : e.scrollWidth > e.clientWidth); };
  // Look inside first: the id an agent holds is often the list's wrapper.
  let box = el && el !== document.body && el !== document.documentElement ? (canScroll(el) ? el : [...el.querySelectorAll("*")].slice(0, 200).find(canScroll)) : null;
  for (let n = el; !box && n; n = n.parentElement) if (n !== document.body && n !== document.documentElement && canScroll(n)) box = n;
  box = box || page;
  const x = box.scrollLeft, y = box.scrollTop, h = box.clientHeight * 0.85, w = box.clientWidth * 0.85;
  const to = { up: [x, y - h], down: [x, y + h], left: [x - w, y], right: [x + w, y], top: [x, 0], bottom: [x, box.scrollHeight] }[how];
  box.scrollTo({ left: to[0], top: to[1], behavior: "instant" });
  return box.scrollLeft !== x || box.scrollTop !== y;
}`;

/** Resolves once the DOM has been still for \`quiet\` ms (or after \`cap\`). */
export const QUIET = `(quiet, cap) => new Promise((done) => {
  let t, seen = false;
  const end = () => { o.disconnect(); clearTimeout(t); clearTimeout(c); done(seen); };
  const o = new MutationObserver(() => { seen = true; clearTimeout(t); t = setTimeout(end, quiet); });
  o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  t = setTimeout(end, quiet);
  const c = setTimeout(end, cap);
})`;

/** Resolves true at the first DOM change, false after \`cap\` ms without one. */
export const NEXT_CHANGE = `(cap) => new Promise((done) => {
  const o = new MutationObserver(() => { o.disconnect(); clearTimeout(c); done(true); });
  o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const c = setTimeout(() => { o.disconnect(); done(false); }, cap);
})`;

/**
 * Which component rendered \`this\`, from the hints React, Vue and Svelte leave in
 * development builds. The one function that must run in the page's own world,
 * because that is where those hints live; its result is page data.
 */
export const COMPONENT = `function(){
  const str = (v) => typeof v === "string" ? v.slice(0, 200) : undefined;
  const path = (f) => str(f && String(f).replace(/^https?:\\/\\/[^/]+\\//, "").replace(/[?#].*$/, ""));
  for (let el = this.nodeType === 1 ? this : this.parentElement; el; el = el.parentElement) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    if (key) {
      let file;
      for (let f = el[key]; f; f = f._debugOwner || f.return) {
        if (!file && f._debugSource) file = path(f._debugSource.fileName) + ":" + f._debugSource.lineNumber;
        if (!file && f._debugStack) {
          const line = String(f._debugStack.stack || "").split("\\n").find((l) => /https?:|file:/.test(l) && !/node_modules|react/i.test(l.replace(/^.*?\\(/, "")));
          const m = line && /((?:https?|file):[^\\s)]+?):\\d+:\\d+/.exec(line);
          if (m) file = path(m[1]);
        }
        const t = f.type, name = typeof t === "function" ? t.displayName || t.name : t && typeof t === "object" ? t.displayName || (t.render || t.type || {}).name : undefined;
        if (name) return { framework: "react", component: str(name), file };
      }
      return null;
    }
    const v = el.__vueParentComponent;
    if (v) return { framework: "vue", component: str(v.type.name || v.type.__name), file: path(v.type.__file) };
    const s = el.__svelte_meta;
    if (s && s.loc) return { framework: "svelte", file: path(s.loc.file) + ":" + (s.loc.line + 1) };
  }
  return null;
}`;

/**
 * Every text of one frame as one, so that no element boundary hides anything,
 * then its fields as one and its attributes, which styles can show. Not the
 * content of password fields, which show dots. With open shadow roots.
 */
export const ALL_TEXT = `(() => {
  let text = "", fields = "", attributes = "";
  const walk = (n) => {
    if (n.nodeType === 3) return void (text += n.data);
    if (n.nodeType !== 1 && n.nodeType !== 11 && n.nodeType !== 9) return;
    if (/^(script|style|noscript|template)$/i.test(n.nodeName)) return;
    const secret = n.type === "password";
    if (/^(input|textarea|select)$/i.test(n.nodeName) && !secret) fields += n.value;
    for (const a of n.attributes || []) if (!secret || a.name !== "value") attributes += "\\0" + a.value;
    if (n.shadowRoot) walk(n.shadowRoot);
    for (const c of n.childNodes) walk(c);
  };
  walk(document);
  return [text, fields, attributes];
})()`;
