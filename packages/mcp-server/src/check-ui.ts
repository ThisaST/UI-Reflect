/**
 * Layout and visual bugs as text.
 *
 * What a person sees at a glance and an accessibility tree cannot show: text
 * cut off or running over its neighbour, a button under a banner, a page wider
 * than the phone, grey on grey. Measured in the page, so no screenshot and no
 * vision model is needed.
 */

import { serializeNode, type UITree } from "@ui-reflect/schema";

export interface RawFindings {
  issues: RawIssue[];
  /** One per element, in the order `RawIssue.at` counts them. */
  names: { css: string; text: string }[];
  /** Style sheets of other sites that the page may not read, on a phone or tablet. */
  unread: number;
}

/** One finding from the page: which element(s), and measurements only. */
export interface RawIssue {
  kind: string;
  detail: string;
  /** Indexes into the page-side element list. */
  at: number[];
}

/**
 * Runs in the isolated world. Leaves the elements in `__uirIssues`.
 * `screen` is the phone or tablet being emulated, or null: its size, its
 * `device`, and as `touchTarget` the size a finger should get, if asked for.
 */
export const CHECK_UI = `function(screen){
  const issues = [], els = [];
  const ref = (e) => { let i = els.indexOf(e); if (i < 0) i = els.push(e) - 1; return i; };
  // Every row of a list has the same trouble: say it once. No kind may drown the others.
  const like = new Map(), counts = new Map();
  const add = (kind, detail, ...at) => addOnce("", kind, detail, ...at);
  const addOnce = (group, kind, detail, ...at) => {
    const key = group ? kind + group : /^(text|small|invisible|squashed)/.test(kind) && at.length === 1 && at[0].getAttribute("class") ? [kind, at[0].localName, at[0].getAttribute("class"), detail.replace(/[\\d.]+/g, "")].join() : "";
    const same = key && like.get(key);
    if (same) { same.more = (same.more || 0) + 1; return; }
    const n = (counts.get(kind) || 0) + 1; counts.set(kind, n);
    if (n > 12) return;
    const issue = { kind, detail, at: at.map(ref) }; issues.push(issue); if (key) like.set(key, issue); };
  const px = (n) => Math.round(n) + "px";
  const vw = document.documentElement.clientWidth;
  // A form answers for its fields' names (form.matches may be an <input>), so leave forms out.
  const all = [...document.querySelectorAll("body *")].filter((e) => !(e instanceof HTMLFormElement)).slice(0, 6000);
  const css = new Map(), style = (e) => { let s = css.get(e); if (!s) css.set(e, s = getComputedStyle(e)); return s; };
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const CONTROL = "button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=option],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]";
  const onScreen = (e) => { const r = e.getBoundingClientRect(); return seen(e) && r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight; };
  const floats = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) if (/fixed|absolute/.test(style(n).position)) return true; return false; };
  // A dialog or menu that is open, and the page behind it. Not every library
  // says aria-modal: many hide the rest of the page from screen readers instead.
  const modals = [...document.querySelectorAll("dialog:modal,[aria-modal=true]")].filter(onScreen);
  const popups = [...document.querySelectorAll("[role=dialog],[role=alertdialog],[role=menu],[role=listbox]")].filter((e) => onScreen(e) && floats(e) && !e.closest("[aria-hidden=true],[inert]"));
  const menuOf = (e) => popups.find((p) => /^(menu|listbox)$/.test(p.getAttribute("role")) && p.contains(e));
  const behind = new Set();
  if (popups.length) for (const o of document.querySelectorAll("[aria-hidden=true],[inert]")) if (o.querySelector(CONTROL) && !popups.some((p) => o.contains(p))) behind.add(o);
  const front = (e) => (!modals.length || modals.some((m) => m.contains(e)) || popups.some((p) => p.contains(e))) && ![...behind].some((b) => b.contains(e));
  const shown = (e) => front(e) && seen(e) && !e.closest("svg *");
  // Screen-reader-only text is hidden on purpose.
  const srOnly = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const s = style(n); if ((s.clip !== "auto" && s.position === "absolute") || s.clipPath === "inset(50%)" || (n.offsetWidth <= 1 && n.offsetHeight <= 1 && s.overflow === "hidden")) return true; } return false; };
  // The part of a box its scrolling and clipping ancestors let through.
  // For the text in a box, that box is the first of them.
  const visible = (e, r, inner) => { let b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    const fixed = style(e).position === "fixed", own = inner && style(e).display !== "inline";
    for (let n = own ? e : e.parentElement; (!fixed || n === e) && n && n !== document.body && n !== document.documentElement; n = n.parentElement) { const s = style(n);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") { const c = n.getBoundingClientRect(); b = { l: Math.max(b.l, c.left), t: Math.max(b.t, c.top), r: Math.min(b.r, c.right), b: Math.min(b.b, c.bottom) }; }
      if (s.position === "fixed") break; }
    return b.r - b.l > 1 && b.b - b.t > 1 ? b : null; };
  // The glyphs' share of a line box; tight line spacing makes the boxes themselves touch.
  const clip = (q, box) => { const pad = q.height * 0.2, c = { l: Math.max(box.l, q.left), t: Math.max(box.t, q.top + pad), r: Math.min(box.r, q.right), b: Math.min(box.b, q.bottom - pad) };
    return c.r - c.l > 1 && c.b - c.t > 1 && c.r + scrollX > 0 && c.b + scrollY > 0 && !(noSideways && c.l >= vw) ? c : null; };
  const area = (b) => (b.r - b.l) * (b.b - b.t);
  const meet = (a, b) => { const i = { l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) }; return i.r - i.l > 2 && i.b - i.t > 2 ? area(i) : 0; };
  const ownText = (e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());

  const moving = (e) => e.getAnimations().some((a) => a.playState === "running");
  const noSideways = /hidden|clip/.test(getComputedStyle(document.documentElement).overflowX + getComputedStyle(document.body).overflowX);
  /**
   * How much of a box is cut off at the side with no way to scroll to it.
   * What is parked there on purpose does not count: a closed drawer, a slide
   * of a carousel, a skip link.
   */
  const beside = (a, b) => { const gap = b.getBoundingClientRect().left - a.getBoundingClientRect().right; return gap > -20 && gap < 100; };
  const lost = (e, r) => {
    let parked = false, peers = false;
    const cut = (l, right, page) => { const by = Math.max(r.right - right, l - r.left), all = r.left >= right - 2 || r.right <= l + 2; return by > 4 && !(all && parked) ? { by, all, page } : null; };
    for (let n = e; n && n !== document.body && n !== document.documentElement; n = n.parentElement) { const s = style(n);
      if (n !== e) {
        if (/auto|scroll/.test(s.overflowX)) return null;
        if (/hidden|clip/.test(s.overflowX)) { const c = n.getBoundingClientRect(); if (c.width < 8) return null; const x = cut(c.left, c.right); if (x) return peers || s.textOverflow === "ellipsis" ? null : x; }
      }
      if (s.transform !== "none" || s.translate !== "none" || moving(n)) return null;
      if (/fixed|absolute/.test(s.position)) parked = true;
      if (s.position === "fixed") return cut(0, vw, true);
      // A slide: right after one like it, with the first of them in view.
      const alike = (o) => o && o !== n && o.localName === n.localName && o.classList.length && o.classList[0] === n.classList[0], last = n.previousElementSibling;
      if (n !== e && !/^t[dhr]$/.test(n.localName) && alike(last) && beside(last, n) && [...n.parentElement.children].some((o) => alike(o) && onScreen(o))) peers = true;
    }
    return cut(-scrollX, noSideways ? vw : Infinity, true);
  };

  // 1. Sideways scrolling: the page is wider than the screen.
  const wide = document.documentElement.scrollWidth - vw;
  if (wide > 1 && !noSideways) {
    const out = all.filter((e) => shown(e) && (() => { const b = visible(e, e.getBoundingClientRect()); return b && b.r + scrollX > vw + 1; })());
    const top = out.filter((e) => ![...e.children].some((c) => out.includes(c)));
    for (const e of top.slice(0, 5)) add("page scrolls sideways", "reaches " + px(e.getBoundingClientRect().right + scrollX) + " on a " + px(vw) + " wide screen", e);
    if (!top.length) add("page scrolls sideways", px(wide) + " wider than the screen", document.body);
  }

  const textBox = (own) => { const range = document.createRange(); range.selectNodeContents(own[0]); if (own.length > 1) range.setEndAfter(own[own.length - 1]); return range.getBoundingClientRect(); };
  // Text cut off by a box further out, such as a button around a span.
  const cutByParent = (e, t, s) => {
    for (let n = e.parentElement, i = 0; n && n !== document.body && i < 5; n = n.parentElement, i++) { const p = style(n);
      if (/auto|scroll/.test(p.overflowX + p.overflowY) || p.transform !== "none" || moving(n)) return;
      if (!/hidden|clip/.test(p.overflowX + p.overflowY)) continue;
      const c = n.getBoundingClientRect(), dx = t.right - c.right, dy = t.bottom - c.bottom;
      const x = /hidden|clip/.test(p.overflowX) && dx > 2 && t.left < c.right - 4, y = /hidden|clip/.test(p.overflowY) && dy > parseFloat(s.fontSize) * 0.4 && t.top < c.bottom - 4;
      // A box with much in it is a slider or a folded section, cut on purpose.
      if ((x || y) && (n.matches(CONTROL) || [...n.querySelectorAll("*")].filter((o) => ownText(o).length).length <= 3) && !reported.has(n)) { reported.add(n);
        add("text cut off", x ? px(dx) + " hidden at the side" + (p.textOverflow === "ellipsis" ? " (shown as …)" : "") : px(dy) + " hidden at the bottom" + (p.webkitLineClamp !== "none" ? " (line clamp)" : ""), n.matches(CONTROL) ? n : e); }
      if (x || y) return; } };
  // Does a style rule bring it back on hover or focus? Then hiding it is the design.
  let reveals;
  const revealed = (e) => {
    if (!reveals) { reveals = [];
      const walk = (rules, outer) => { for (const r of rules) { let sel = outer;
        if (r.selectorText) { sel = r.selectorText.includes("&") ? r.selectorText.replaceAll("&", ":is(" + (outer || "*") + ")") : outer ? ":is(" + outer + ") :is(" + r.selectorText + ")" : r.selectorText; }
        if (r.style && r.style.opacity && r.style.opacity !== "0" && sel && /(^|[^\\\\]):(hover|focus|active)/.test(sel)) reveals.push(sel.replace(/(^|[^\\\\]):(hover|focus-within|focus-visible|focus|active)/g, "$1:is(*)"));
        if (r.cssRules) walk(r.cssRules, sel); } };
      for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) try { walk(sheet.cssRules, ""); } catch {} }
    return reveals.some((sel) => { try { return e.matches(sel); } catch { return false; } }); };
  // A button nobody can see that still takes clicks. A field may be drawn by something else.
  const unseen = (e) => {
    if (e.matches("input,select,textarea,:disabled,[tabindex='-1']") || e.closest("[aria-hidden=true],[inert],label") || !e.checkVisibility({ visibilityProperty: true }) || srOnly(e)) return;
    const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return;
    if (style(e).pointerEvents === "none") return;
    // Only its own doing: a whole section at 0 is waiting to be scrolled to.
    if (style(e).opacity !== "0" || moving(e) || revealed(e)) return;
    const h = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    if (h && (h === e || e.contains(h))) add("invisible control", "opacity 0, but it still takes clicks", e); };

  const texts = [], controls = [], pictures = [], boxes = [], reported = new Set(), outside = [];
  const inFlow = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const s = style(n); if (/fixed|sticky|absolute/.test(s.position) || s.transform !== "none" || s.translate !== "none" || moving(n)) return false; } return true; };
  // A field, or a line of text, that is wider than the panel around it. A
  // table, a board or a strip of slides may scroll sideways; these should not.
  // Text may, in a box that scrolls no other way: that is what the box is for.
  const tooWide = (e, width, field) => { let n = e.parentElement; while (n && n !== document.body && (!/auto|scroll|hidden|clip/.test(style(n).overflowX) || n.clientWidth >= width - 4)) n = n.parentElement;
    if (!n || n === document.body || !/auto|scroll/.test(style(n).overflowX) || n.clientWidth < 100 || width <= n.clientWidth + 4 || n.scrollWidth <= n.clientWidth + 4 || !(field || n.scrollHeight > n.clientHeight + 4) || !inFlow(e)) return;
    addOnce("in" + ref(n), "panel scrolls sideways", "the first is " + px(width) + " wide, the second shows only " + px(n.clientWidth), e, n); };
  for (const e of all) {
    if (!shown(e)) { if (e.matches(CONTROL) && front(e)) unseen(e); continue; }
    const s = style(e), r = e.getBoundingClientRect(), own = ownText(e);
    if (own.length && !srOnly(e)) {
      const range = document.createRange(); range.selectNodeContents(own[0]); if (own.length > 1) range.setEndAfter(own[own.length - 1]);
      const t = range.getBoundingClientRect(), box = visible(e, t, true);
      // Line by line: the outline of a wrapped or floated-around text covers its neighbours.
      if (box && !e.closest("[aria-hidden=true]")) { const lines = own.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()]; }).map((q) => clip(q, box)).filter(Boolean);
        if (lines.length) texts.push({ e, lines, box }); }
      if (box && s.whiteSpace.startsWith("normal") && !e.closest("table,pre,[role=grid],[role=table]")) tooWide(e, Math.max(...own.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()].map((q) => q.width); })));
      // 2. Text cut off by its own box.
      const hidX = /hidden|clip/.test(s.overflowX), hidY = /hidden|clip/.test(s.overflowY);
      const dx = e.scrollWidth - e.clientWidth, dy = e.scrollHeight - e.clientHeight;
      if (hidX && dx > 1) add("text cut off", px(dx) + " hidden at the side" + (s.textOverflow === "ellipsis" ? " (shown as …)" : ""), e);
      else if (hidY && dy > 3 && e.clientHeight > 0) add("text cut off", px(dy) + " hidden at the bottom" + (s.webkitLineClamp !== "none" ? " (line clamp)" : ""), e);
      else if (box) cutByParent(e, t, s);
      // 3. Text running out of the box drawn around it.
      const drawn = s.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(s.borderRightWidth) > 0;
      if (drawn && s.overflowX === "visible" && s.display !== "inline" && (t.right > r.right + 2 || t.bottom > r.bottom + parseFloat(s.fontSize) * 0.4))
        add("text overflows its box", "by " + px(Math.max(t.right - r.right, t.bottom - r.bottom)), e);
    }
    const isControl = e.matches(CONTROL);
    if ((isControl || own.length) && !srOnly(e) && !e.closest("[aria-hidden=true]")) {
      const box = isControl ? r : textBox(own), x = box.width > 1 && box.height > 1 && lost(e, box);
      // One report for a button, not another for the words in it.
      if (x && (isControl || x.page) && !outside.some((o) => o.contains(e))) { outside.push(e);
        // A wall of faces, each cut by the same bit, is one finding.
        addOnce(x.all || !e.classList.length ? "" : "cut" + e.className + px(x.by), "out of reach", (x.all ? "all of it" : px(x.by)) + " lies beyond the edge and cannot be scrolled to", e); }
    }
    if (isControl && !srOnly(e)) { const b = visible(e, r), lines = b && [...e.getClientRects()].map((q) => clip(q, b)).filter(Boolean); if (b && lines.length) controls.push({ e, box: b, r, lines }); }
    if (e.matches("input,textarea,select,[role=combobox]") && !srOnly(e) && !/^pre/.test(s.whiteSpace.replace("pre-wrap", "")) && !e.closest("table,[role=grid]")) tooWide(e, r.width, true);
    if (/^(svg|img)$/.test(e.localName) && r.width >= 8 && r.height >= 8) { const b = visible(e, r); if (b) pictures.push({ e, lines: [b] }); }
    if ((parseFloat(s.borderRightWidth) > 0 || s.boxShadow !== "none") && r.width > 100 && r.height > 30 && !isControl && e.textContent.trim()) boxes.push(e);
    // 7. Broken images.
    if (e.localName === "img" && e.complete && e.naturalWidth === 0 && (e.getAttribute("src") || e.srcset)) add("broken image", "did not load", e);
    // An SVG keeps its own proportions, and a tiny file is a spacer or a fade.
    if (e.localName === "img" && e.naturalWidth > 8 && e.naturalHeight > 8 && s.objectFit === "fill" && !/^data:image\\/svg|\\.svg([?#]|$)/i.test(e.currentSrc)) {
      const w = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), h = e.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom), k = w / h / (e.naturalWidth / e.naturalHeight);
      if (w >= 16 && h >= 16 && (k > 1.1 || k < 0.9)) add("squashed image", "drawn " + px(w) + " × " + px(h) + ", the file is " + e.naturalWidth + " × " + e.naturalHeight, e);
    }
    if (e.localName === "label" && e.htmlFor && !document.getElementById(e.htmlFor)) add("label for nothing", "its for= names no element", e);
  }

  // A card that runs off the side, though what is written in it still fits.
  if (noSideways) for (const e of boxes.reverse()) { const r = e.getBoundingClientRect();
    if (r.right <= vw + 4 || r.left >= vw - 2 || outside.some((o) => e.contains(o) || o.contains(e)) || !inFlow(e)) continue;
    const last = e.previousElementSibling, next = e.nextElementSibling, x = lost(e, r);
    if (!x || !x.page || [last && [last, e], next && [e, next]].some((p) => p && p[0].localName === p[1].localName && beside(...p))) continue;
    outside.push(e); addOnce("box" + e.className, "out of reach", px(x.by) + " lies beyond the edge and cannot be scrolled to", e); }

  // 4. Things on top of each other. Both must really be painted there.
  const apart = (a, b) => !a.contains(b) && !b.contains(a);
  const pairs = (list, kind, min) => { const sorted = [...list].sort((a, b) => a.box.t - b.box.t);
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length && sorted[j].box.t < sorted[i].box.b; j++) {
      const a = sorted[i], b = sorted[j];
      if (!meet(a.box, b.box) || !apart(a.e, b.e)) continue;
      // An open menu lies over the page; whether it is on top is tested below.
      if (menuOf(a.e) !== menuOf(b.e)) continue;
      const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
      const share = sum(a.lines, (p) => sum(b.lines, (q) => meet(p, q))) / Math.min(sum(a.lines, area), sum(b.lines, area));
      if (share < min) continue;
      // The same words twice in one place is a crossfade or shadow effect.
      if (kind === "text on top of text" && a.e.textContent === b.e.textContent) continue;
      // A menu or toast floating over the page is meant to cover it.
      const layer = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const s = style(n); if (s.position === "fixed" || s.position === "sticky" || (s.position === "absolute" && s.zIndex !== "auto" && +s.zIndex > 0)) return n; } return null; };
      const over = layer(a.e), under = layer(b.e);
      if (over !== under && kind === "text on top of text") { const top = over || under; if (style(top).backgroundColor !== "rgba(0, 0, 0, 0)") continue; }
      if (a.e.labels && [...a.e.labels].some((l) => l.contains(b.e)) || b.e.labels && [...b.e.labels].some((l) => l.contains(a.e))) continue;
      // A button drawn inside a field, such as "show password".
      const inField = (f, o) => f.e.matches("input,textarea,[role=combobox]") && o.r.width < f.r.width / 2 && o.r.left >= f.r.left - 1 && o.r.right <= f.r.right + 1 && o.r.top >= f.r.top - 1 && o.r.bottom <= f.r.bottom + 1;
      if (kind === "controls overlap" && (inField(a, b) || inField(b, a))) continue;
      add(kind, Math.round(share * 100) + "% of the smaller one", a.e, b.e);
    } };
  pairs(texts.slice(0, 1500), "text on top of text", 0.2);
  pairs(controls.slice(0, 800), "controls overlap", 0.15);

  // The same row, the same height, but not the same line.
  const rows = new Map();
  for (const c of controls) if (style(c.e).position !== "absolute" && style(c.e).position !== "fixed") rows.set(c.e.parentElement, (rows.get(c.e.parentElement) || []).concat(c));
  for (const list of rows.values()) for (let i = 1; i < list.length; i++) { const a = list[i - 1], b = list[i], off = Math.abs(a.r.top - b.r.top);
    if (a.r.height >= 16 && Math.abs(a.r.height - b.r.height) <= 1 && off >= 3 && off < a.r.height * 0.8 && (a.r.right <= b.r.left + 1 || b.r.right <= a.r.left + 1) && !moving(a.e) && !moving(b.e)
      && style(a.e).display !== "inline" && style(b.e).display !== "inline") { add("controls out of line", px(off) + " higher or lower than its neighbour", a.e, b.e); break; } }

  // An open menu or dialog painted under the page. The page may ignore the
  // pointer meanwhile, so make everything take it for the moment of the test.
  const buried = new Set(), all4 = new CSSStyleSheet(), sheets = [...document.adoptedStyleSheets];
  if (popups.length) try {
    all4.replaceSync("*{pointer-events:auto!important}"); document.adoptedStyleSheets = [...sheets, all4];
    const paints = (h) => { const s = getComputedStyle(h); return ownText(h).length > 0 || /^(img|video|canvas)$/.test(h.localName) || (s.backgroundColor !== "rgba(0, 0, 0, 0)" && +s.opacity > 0.5); };
    for (const p of popups) { let over = 0, seenOver = null, n = 0;
      for (const o of [...p.querySelectorAll("*")].filter((o) => (o.matches(CONTROL) || ownText(o).length) && seen(o)).slice(0, 12)) { const r = o.getBoundingClientRect(), b = visible(o, r), x = b && (b.l + b.r) / 2, y = b && (b.t + b.b) / 2;
        if (!b || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        n++; const stack = document.elementsFromPoint(x, y), at = stack.findIndex((h) => p.contains(h));
        const before = stack.slice(0, Math.max(at, 0)).filter((h) => !h.contains(p) && !popups.some((q) => q !== p && q.contains(h)) && !modals.some((m) => m.contains(h)));
        if (before.length) { over++; seenOver = seenOver || before.find(paints); } }
      if (over > n / 2 && seenOver) { buried.add(p); add("popup is behind the page", "the second one is painted over it", p, seenOver); } }
  } catch {} finally { document.adoptedStyleSheets = sheets; }

  // 5. Controls that cannot be pressed because something else is in front.
  for (const { e, box } of controls) {
    const x = (box.l + box.r) / 2, y = (box.t + box.b) / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight || e.matches(":disabled") || [...buried].some((p) => p.contains(e))) continue;
    let h = document.elementFromPoint(x, y);
    if (!h || h === e || e.contains(h) || h.contains(e) || h.closest("label")?.control === e || (e.labels && [...e.labels].some((l) => l.contains(h))) || e.getRootNode() !== document) continue;
    if (style(e).pointerEvents === "none") continue;
    // Scrolled under a sticky header: one more scroll and it is free.
    let stuck = h; while (stuck && style(stuck).position !== "sticky") stuck = stuck.parentElement;
    if (stuck || (menuOf(h) && !menuOf(e))) continue;
    if (!issues.some((i) => i.kind === "controls overlap" && i.at.includes(els.indexOf(e)))) {
      // One banner over ten links is one problem.
      let top = h; for (let n = h; n && n !== document.body; n = n.parentElement) if (/fixed|absolute/.test(style(n).position)) top = n;
      addOnce("by" + ref(top), "control is covered", "a click on it lands on the second one", e, h); }
  }

  // Any CSS colour is turned into numbers by painting it.
  const ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true }), known = new Map();
  const rgba = (c) => { let v = known.get(c); if (!v) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); v = [...ctx.getImageData(0, 0, 1, 1).data]; v[3] /= 255; known.set(c, v); } return v; };

  // Text or a picture under the box next to it. A layer that floats may cover
  // the page; a box that is part of the page may not.
  for (const { e, lines } of [...texts, ...pictures].slice(0, 1500)) {
    if (style(e).pointerEvents === "none" || e.closest(CONTROL) || !inFlow(e)) continue;
    let by;
    for (const q of lines) { const y = (q.t + q.b) / 2; for (const x of [q.l + 3, (q.l + q.r) / 2, q.r - 3]) { if (by || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      for (let n = document.elementFromPoint(x, y); n && !n.contains(e) && !e.contains(n); n = n.parentElement) if (/^(img|video|canvas)$/.test(n.localName) || (rgba(style(n).backgroundColor)[3] > 0.9 && +style(n).opacity > 0.9)) { if (inFlow(n)) by = n; break; } } }
    if (by) addOnce("by" + ref(by), "covered by its neighbour", "part of the first lies under the second", e, by);
  }

  // Letters nobody can read.
  for (const { e } of texts) { const size = parseFloat(style(e).fontSize);
    if (size > 0 && size < 9 && !e.closest("sup,sub") && ownText(e).some((n) => /\\p{L}{2}/u.test(n.data)) && inFlow(e)) addOnce("small", "text too small", px(size) + " letters", e); }

  // 6. Hard to read.
  const mix = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const back = (e) => { const layers = []; for (let n = e; n; n = n.parentElement) { const s = style(n); if (s.backgroundImage !== "none" || s.backdropFilter !== "none" || s.mixBlendMode !== "normal" || +s.opacity < 1) return null; const c = rgba(s.backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] === 1) break; if (n !== e && s.position === "absolute" && c[3] === 0) return null; }
    return layers.reverse().reduce((under, c) => mix(c, under), matchMedia("(prefers-color-scheme: dark)").matches && /dark/.test(style(document.documentElement).colorScheme) ? [18, 18, 18, 1] : [255, 255, 255, 1]); };
  const low = new Map();
  for (const { e } of texts) {
    if (e.closest(":disabled,[aria-disabled=true]")) continue;
    const s = style(e), bg = back(e); if (!bg) continue;
    const fg = mix(rgba(s.color), bg), [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(s.fontSize), need = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5;
    if (ratio < need - 0.05) { const k = fg.join() + bg.join(); low.set(k, (low.get(k) || []).concat({ e, d: ratio.toFixed(1) + ":1, needs " + need + ":1" })); }
  }
  for (const list of low.values()) add("low contrast", list[0].d + (list.length > 1 ? " (and " + (list.length - 1) + " more like it)" : ""), list[0].e);

  // 8. Targets too small for a finger, unless they sit in running text.
  const finger = screen && screen.touchTarget;
  // An invisible ::before or ::after often makes the part that can be hit larger.
  const grown = (e, r) => { let w = r.width, h = r.height;
    for (const p of ["::before", "::after"]) { const s = getComputedStyle(e, p); if (s.content !== "none" && s.position === "absolute" && s.pointerEvents !== "none" && s.visibility === "visible" && s.display !== "none") { w = Math.max(w, parseFloat(s.width) || 0); h = Math.max(h, parseFloat(s.height) || 0); } }
    return [w, h]; };
  // The smallest of its kind speaks for the others.
  if (finger) for (const { e, r } of [...controls].sort((a, b) => Math.min(a.r.width, a.r.height) - Math.min(b.r.width, b.r.height))) {
    if (e.matches(":disabled,[aria-disabled=true]") || (style(e).display === "inline" && ownText(e.parentElement).length)) continue;
    const big = ([w, h]) => w >= finger - 0.5 && h >= finger - 0.5, size = grown(e, r);
    if (big(size) || (e.labels && [...e.labels].some((l) => { const b = l.getBoundingClientRect(); return big([b.width, b.height]); }))) continue;
    addOnce("finger" + e.localName + (e.getAttribute("class") || e.getAttribute("role") || ""), "touch target under " + px(finger), px(size[0]) + " × " + px(size[1]), e);
  }
  else for (const { e, r } of controls) {
    if (r.width >= 24 && r.height >= 24) continue;
    // A line of words is easy enough to hit; this is about icons and dots.
    const inText = r.width > 40 && ownText(e).length > 0 || (style(e).display === "inline" && ownText(e.parentElement).length > 0);
    const label = e.labels && [...e.labels].some((l) => { const b = l.getBoundingClientRect(); return b.width >= 24 && b.height >= 24; });
    const near = controls.some((o) => o.e !== e && Math.hypot((o.r.left + o.r.right - r.left - r.right) / 2, (o.r.top + o.r.bottom - r.top - r.bottom) / 2) < 24);
    if (inText || label) continue;
    if (near) add("small target", px(r.width) + " × " + px(r.height) + " with another control right next to it", e);
    else if (r.width < 12 && r.height < 12) add("small target", px(r.width) + " × " + px(r.height), e);
  }
  // 9. What only goes wrong on a phone or tablet.
  let unread = 0;
  if (screen) {
    // Without the tag a phone takes the page for a desktop one and shows it tiny.
    const laidOut = vw <= screen.width + 1, tags = document.querySelectorAll("meta[name=viewport i]"), tag = tags.length ? tags[tags.length - 1].content : "";
    if (!laidOut) add("not laid out for this screen", (tags.length ? "its viewport tag has it" : "without a viewport tag it is") + " drawn " + px(vw) + " wide and shrunk to fit " + px(screen.width) + ", so sizes here are not what a finger or an eye gets");
    // Safari on an iPhone zooms in on a field with small letters, and stays there.
    if (laidOut && screen.device === "phone" && !/maximum-scale\\s*=\\s*(1(\\.0*)?|0?\\.\\d+)\\s*(,|;|$)/i.test(tag))
      for (const e of all) if (e.matches("input:not([type=hidden],[type=checkbox],[type=radio],[type=range],[type=button],[type=submit],[type=reset],[type=file],[type=image],[type=color]),select,textarea") && shown(e) && !srOnly(e) && !e.matches(":disabled,[readonly]") && parseFloat(style(e).fontSize) < 15.9)
        addOnce("zoom", "field makes an iPhone zoom in", px(parseFloat(style(e).fontSize)) + " letters, 16px would not", e);

    // Controls that wait for a mouse to come by.
    const split = (list) => { const out = [""]; let deep = 0; for (const c of list) { if (c === "(" || c === "[") deep++; if (c === ")" || c === "]") deep--; if (c === "," && !deep) out.push(""); else out[out.length - 1] += c; } return out.map((x) => x.trim()); };
    const MOUSE = /\\((any-)?hover(\\s*:\\s*hover)?\\)|\\((any-)?pointer\\s*:\\s*fine\\)/g, FINGER = /\\((any-)?hover\\s*:\\s*none\\)|\\((any-)?pointer\\s*:\\s*coarse\\)/g, STATE = /(^|[^\\\\]):(hover|focus-within|focus-visible|focus|active)(?![\\w-])/g;
    const shows = [], opens = [];
    const walk = (rules, outer, mouse) => { for (const r of rules) {
      let sels = outer, only = mouse;
      if (r.media) { const m = r.media.mediaText; if (m && !matchMedia(m.replace(MOUSE, "(min-width: 0px)").replace(FINGER, "(max-width: 0px)")).matches) { if (!matchMedia(m).matches) continue; } else if (m && !matchMedia(m).matches) only = true; }
      if (r instanceof CSSSupportsRule && !CSS.supports(r.conditionText)) continue;
      if (r.selectorText) sels = split(r.selectorText).flatMap((x) => (outer.length ? outer : [""]).map((o) => x.includes("&") ? x.replaceAll("&", o ? ":is(" + o + ")" : ":root") : o ? o + " " + x : x));
      const d = r.style, sets = d && { display: d.display && d.display !== "none", visibility: d.visibility === "visible", opacity: d.opacity && parseFloat(d.opacity) !== 0 };
      if (sets && (sets.display || sets.visibility || sets.opacity)) for (const x of sels) {
        if (/::|:before|:after|:not\\([^)]*:(hover|focus)/.test(x)) continue;
        const hover = /(^|[^\\\\]):hover/.test(x), loose = x.replace(STATE, "$1:is(*)");
        // Its own hover: then it is seen by other means, such as fading in.
        if (hover) { if (!/(^|[^\\\\]):hover[^\\s>+~]*$/.test(x)) shows.push({ sets, loose, only }); }
        // Bootstrap's .btn.disabled at 65% opens nothing.
        else opens.push({ sets: { ...sets, opacity: sets.opacity && parseFloat(d.opacity) >= 0.9 }, raw: x, loose, focus: loose !== x && !/(^|[^\\\\]):focus[^\\s>+~]*$/.test(x) });
      }
      if (r.styleSheet) { let inner; try { inner = r.styleSheet.cssRules; } catch { unread++; } if (inner) walk(inner, [], only); }
      if (r.cssRules) walk(r.cssRules, sels, only); } };
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) { if (sheet.disabled) continue; let rules; try { rules = sheet.cssRules; } catch { unread++; continue; } walk([{ media: sheet.media, cssRules: rules }], [], false); }
    const is = (e, sel) => { try { return e.matches(sel); } catch { return false; } };
    // Would it match if something were open? Then a script or a tick shows it,
    // such as "li.open > ul". Only what is called like a state counts, or an
    // attribute that is there with another value: ".sidebar .btn" is a rule for
    // another place. What a control says of itself does not count either: nobody
    // ticks a box they cannot see.
    const OPEN = /(^|[-_])(open|opened|show|shown|active|expanded|focus|focused|toggled|visible|hover|hovered)$|^(in|on)$/i;
    const opened = (e, sel) => {
      let deep = 0, own = 0; for (let i = 0; i < sel.length; i++) { const c = sel[i]; if (c === "(" || c === "[") deep++; else if (c === ")" || c === "]") deep--; else if (!deep && /[\\s>+~]/.test(c)) own = i + 1; }
      const self = e.matches(CONTROL); let any = false;
      const rest = sel.replace(/\\.((?:\\\\.|[\\w-]|[^\\x00-\\x7f])+)|\\[\\s*([\\w-]+)[^\\]]*\\]|:(?:checked|target|popover-open|open)(?![\\w-])/g, (t, cls, attr, at) => {
        const before = sel.slice(own, at), itself = self && at >= own && before.split("(").length === before.split(")").length;
        const state = cls !== undefined ? OPEN.test(cls) : itself ? false : attr === undefined || OPEN.test(attr) || (!/theme|mode|color|colour|^dir$|^lang$|^type$/i.test(attr) && !!e.closest("[" + attr + "]"));
        if (state) any = true; return state ? ":is(*)" : t; });
      return any && /[\\w-]/.test(rest.replace(/:is\\(\\*\\)/g, "")) && is(e, rest); };
    if (shows.length) for (const e of all) {
      const s = style(e), needs = [s.display === "none" && "display", s.visibility === "hidden" && "visibility", parseFloat(s.opacity) === 0 && "opacity"].filter(Boolean), home = e.parentElement;
      if (!needs.length || !front(e) || e.closest("[aria-hidden=true],[inert],svg") || moving(e) || !(e.matches(CONTROL) || e.querySelector(CONTROL)) || !seen(home) || srOnly(home)) continue;
      const by = needs.map((n) => shows.filter((x) => x.sets[n] && is(e, x.loose)));
      if (by.some((list) => !list.length)) continue;
      // Is there another way: a button that opens it, a class a script sets?
      const near = [...home.querySelectorAll("button,summary,input,[role=button],[tabindex],a[href^='#']")].filter((o) => !e.contains(o) && seen(o));
      if ((!e.matches(CONTROL) && near.some((o) => o.matches("[aria-expanded=false],[aria-haspopup]:not([aria-haspopup=false]),summary"))) || (e.id && document.querySelector('[aria-controls="' + CSS.escape(e.id) + '"]'))) continue;
      if (opens.some((x) => needs.some((n) => x.sets[n]) && (x.focus ? near.length && is(e, x.loose) : !is(e, x.raw) && opened(e, x.raw)))) continue;
      // A rule for mice only never applies; a plain one also takes a tap for a hover.
      addOnce("hover" + e.localName + (e.getAttribute("class") || ""), "shown only on hover", by.some((list) => list.every((x) => x.only)) ? "never on a touch screen" : "a touch screen shows it after a tap next to it, if at all", e);
    }

    // Bars that stay while the page scrolls under them, together. Scroll and see:
    // it is all put back before the page gets to run, so it does not notice.
    const H = screen.height, painted = (e) => rgba(style(e).backgroundColor)[3] > 0.5 || style(e).backgroundImage !== "none";
    const roll = [document.scrollingElement, ...all.filter((e) => /auto|scroll/.test(style(e).overflowY) && e.clientWidth >= vw * 0.8 && e.clientHeight >= H * 0.5)].find((e) => e && e.scrollHeight > e.clientHeight + 4);
    const stays = laidOut && roll ? all.filter((e) => { const s = style(e); return (s.position === "fixed" || (s.position === "sticky" && (s.top !== "auto" || s.bottom !== "auto"))) && shown(e) && ![...modals, ...popups].some((p) => p.contains(e) || e.contains(p)); })
      .flatMap((e) => (painted(e) ? [e] : [...e.querySelectorAll("*")].slice(0, 60).filter((o) => painted(o) && seen(o))).map((box) => ({ e, box }))) : [];
    if (stays.length) {
      const was = roll.scrollTop, room = roll.scrollHeight - roll.clientHeight, looks = [];
      for (const part of [0.1, 0.5, 0.9]) { roll.scrollTo({ top: room * part, behavior: "instant" });
        const bars = [];
        for (const { e, box } of stays) { const r = box.getBoundingClientRect(), l = Math.max(0, r.left), w = Math.min(vw, r.right) - l, t = Math.max(0, r.top), b = Math.min(H, r.bottom);
          if (w < vw * 0.5 || b - t <= 8 || b - t >= H * 0.97) continue;
          // In front there, and not a backdrop or what waits behind the page?
          let hit = 0; for (const k of [0.1, 0.3, 0.5, 0.7, 0.9]) { const h = document.elementFromPoint(l + w / 2, t + (b - t) * k); if (h && stays.some((o) => o.e.contains(h))) hit++; }
          if (hit >= 3) bars.push({ e, t, b }); }
        let covered = 0, down = 0; for (const x of bars.sort((a, b) => a.t - b.t)) { covered += Math.max(0, x.b - Math.max(x.t, down)); down = Math.max(down, x.b); }
        looks.push({ covered, bars }); }
      roll.scrollTo({ top: was, behavior: "instant" });
      // In the middle of the three: a hero goes, a footer comes, a bar stays.
      const { covered, bars } = looks.sort((a, b) => a.covered - b.covered)[1];
      if (covered > H * 0.4) add("bars take up the screen", px(covered) + " of " + px(H) + " stay covered while the page scrolls", ...[...new Set(bars.sort((a, b) => b.b - b.t - a.b + a.t).map((x) => x.e))].slice(0, 3));
    }
  }
  for (const i of issues) if (i.more) i.detail += " (and " + i.more + " more like it)";
  for (const [kind, n] of counts) if (n > 12) issues.push({ kind, detail: (n - 12) + " more of these", at: [] });
  globalThis.__uirIssues = els;
  // Name each element the way its author would look for it in the code.
  const names = els.map((e) => { const text = (ownText(e).map((n) => n.data).join(" ") || e.getAttribute("aria-label") || e.getAttribute("alt") || (e.matches("button,a") && e.textContent) || "").replace(/\\s+/g, " ").trim();
    return { css: e.localName + (/^[\\w-]{1,60}$/.test(e.id) ? "#" + e.id : "") + [...e.classList].filter((c) => /^[\\w-]{1,80}$/.test(c)).slice(0, 2).map((c) => "." + c).join(""), text: text.slice(0, 40) + (text.length > 40 ? "…" : "") }; });
  return { issues, names, unread };
}`;

/** One of the elements found by {@link CHECK_UI}, or an ancestor of it. */
export const ISSUE_ELEMENT = `function(i, depth){ let n = globalThis.__uirIssues[i]; for (; n && depth > 0; depth--) n = n.parentElement; return n || null; }`;

/** Controls a screen reader (or an agent) cannot tell apart, straight from the tree. */
export function unnamedControls(tree: UITree): string[] {
  const ROLES = new Set(["btn", "lnk", "inp", "chk", "rad", "sel", "tab", "switch", "slider", "menuitem"]);
  return tree.nodes
    .filter((n) => ROLES.has(n.role) && !n.name && !n.state?.dis && n.aff?.length)
    .slice(0, 12)
    .map((n) => `no accessible name: ${serializeNode(n)}`);
}
