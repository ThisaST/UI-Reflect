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
}

/** One finding from the page: which element(s), and measurements only. */
export interface RawIssue {
  kind: string;
  detail: string;
  /** Indexes into the page-side element list. */
  at: number[];
}

/** Runs in the isolated world. Leaves the elements in `__uirIssues`. */
export const CHECK_UI = `function(){
  const issues = [], els = [];
  const ref = (e) => { let i = els.indexOf(e); if (i < 0) i = els.push(e) - 1; return i; };
  const add = (kind, detail, ...at) => { if (issues.filter((i) => i.kind === kind).length < 12) issues.push({ kind, detail, at: at.map(ref) }); };
  const px = (n) => Math.round(n) + "px";
  const vw = document.documentElement.clientWidth;
  const modal = document.querySelector("dialog:modal,[aria-modal=true]");
  // A form answers for its fields' names (form.matches may be an <input>), so leave forms out.
  const all = [...document.querySelectorAll("body *")].filter((e) => !(e instanceof HTMLFormElement)).slice(0, 6000);
  const css = new Map(), style = (e) => { let s = css.get(e); if (!s) css.set(e, s = getComputedStyle(e)); return s; };
  const shown = (e) => (!modal || modal.contains(e)) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest("svg *");
  // Screen-reader-only text is hidden on purpose.
  const srOnly = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const s = style(n); if ((s.clip !== "auto" && s.position === "absolute") || s.clipPath === "inset(50%)" || (n.offsetWidth <= 1 && n.offsetHeight <= 1 && s.overflow === "hidden")) return true; } return false; };
  // The part of a box its scrolling and clipping ancestors let through.
  const visible = (e, r) => { let b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
    const fixed = style(e).position === "fixed";
    for (let n = e.parentElement; !fixed && n && n !== document.body && n !== document.documentElement; n = n.parentElement) { const s = style(n);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") { const c = n.getBoundingClientRect(); b = { l: Math.max(b.l, c.left), t: Math.max(b.t, c.top), r: Math.min(b.r, c.right), b: Math.min(b.b, c.bottom) }; }
      if (s.position === "fixed") break; }
    return b.r - b.l > 1 && b.b - b.t > 1 ? b : null; };
  // The glyphs' share of a line box; tight line spacing makes the boxes themselves touch.
  const clip = (q, box) => { const pad = q.height * 0.2, c = { l: Math.max(box.l, q.left), t: Math.max(box.t, q.top + pad), r: Math.min(box.r, q.right), b: Math.min(box.b, q.bottom - pad) };
    return c.r - c.l > 1 && c.b - c.t > 1 && c.r + scrollX > 0 && c.b + scrollY > 0 ? c : null; };
  const area = (b) => (b.r - b.l) * (b.b - b.t);
  const meet = (a, b) => { const i = { l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) }; return i.r - i.l > 2 && i.b - i.t > 2 ? area(i) : 0; };
  const ownText = (e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());

  // 1. Sideways scrolling: the page is wider than the screen.
  const wide = document.documentElement.scrollWidth - vw;
  if (wide > 1 && !/hidden|clip/.test(getComputedStyle(document.documentElement).overflowX + getComputedStyle(document.body).overflowX)) {
    const out = all.filter((e) => shown(e) && (() => { const b = visible(e, e.getBoundingClientRect()); return b && b.r + scrollX > vw + 1; })());
    const top = out.filter((e) => ![...e.children].some((c) => out.includes(c)));
    for (const e of top.slice(0, 5)) add("page scrolls sideways", "reaches " + px(e.getBoundingClientRect().right + scrollX) + " on a " + px(vw) + " wide screen", e);
    if (!top.length) add("page scrolls sideways", px(wide) + " wider than the screen", document.body);
  }

  const texts = [], controls = [];
  for (const e of all) {
    if (!shown(e)) continue;
    const s = style(e), r = e.getBoundingClientRect(), own = ownText(e);
    if (own.length && !srOnly(e)) {
      const range = document.createRange(); range.selectNodeContents(own[0]); if (own.length > 1) range.setEndAfter(own[own.length - 1]);
      const t = range.getBoundingClientRect(), box = visible(e, t);
      // Line by line: the outline of a wrapped or floated-around text covers its neighbours.
      if (box && !e.closest("[aria-hidden=true]")) { const lines = own.flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()]; }).map((q) => clip(q, box)).filter(Boolean);
        if (lines.length) texts.push({ e, lines, box }); }
      // 2. Text cut off by its own box.
      const hidX = /hidden|clip/.test(s.overflowX), hidY = /hidden|clip/.test(s.overflowY);
      const dx = e.scrollWidth - e.clientWidth, dy = e.scrollHeight - e.clientHeight;
      if (hidX && dx > 1) add("text cut off", px(dx) + " hidden at the side" + (s.textOverflow === "ellipsis" ? " (shown as …)" : ""), e);
      else if (hidY && dy > 3 && e.clientHeight > 0) add("text cut off", px(dy) + " hidden at the bottom" + (s.webkitLineClamp !== "none" ? " (line clamp)" : ""), e);
      // 3. Text running out of the box drawn around it.
      const drawn = s.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(s.borderRightWidth) > 0;
      if (drawn && s.overflowX === "visible" && s.display !== "inline" && (t.right > r.right + 2 || t.bottom > r.bottom + parseFloat(s.fontSize) * 0.4))
        add("text overflows its box", "by " + px(Math.max(t.right - r.right, t.bottom - r.bottom)), e);
    }
    const isControl = e.matches("button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],[role=menuitem]");
    if (isControl && !srOnly(e)) { const b = visible(e, r), lines = b && [...e.getClientRects()].map((q) => clip(q, b)).filter(Boolean); if (b && lines.length) controls.push({ e, box: b, r, lines }); }
    // 7. Broken images.
    if (e.localName === "img" && e.complete && e.naturalWidth === 0 && (e.getAttribute("src") || e.srcset)) add("broken image", "did not load", e);
    if (e.localName === "label" && e.htmlFor && !document.getElementById(e.htmlFor)) add("label for nothing", "its for= names no element", e);
  }

  // 4. Things on top of each other. Both must really be painted there.
  const apart = (a, b) => !a.contains(b) && !b.contains(a);
  const pairs = (list, kind, min) => { const sorted = [...list].sort((a, b) => a.box.t - b.box.t);
    for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length && sorted[j].box.t < sorted[i].box.b; j++) {
      const a = sorted[i], b = sorted[j];
      if (!meet(a.box, b.box) || !apart(a.e, b.e)) continue;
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
      add(kind, Math.round(share * 100) + "% of the smaller one", a.e, b.e);
    } };
  pairs(texts.slice(0, 1500), "text on top of text", 0.2);
  pairs(controls.slice(0, 800), "controls overlap", 0.15);

  // 5. Controls that cannot be pressed because something else is in front.
  for (const { e, box } of controls) {
    const x = (box.l + box.r) / 2, y = (box.t + box.b) / 2;
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight || e.matches(":disabled")) continue;
    let h = document.elementFromPoint(x, y);
    if (!h || h === e || e.contains(h) || h.contains(e) || h.closest("label")?.control === e || (e.labels && [...e.labels].some((l) => l.contains(h))) || e.getRootNode() !== document) continue;
    if (style(e).pointerEvents === "none") continue;
    // Scrolled under a sticky header: one more scroll and it is free.
    let stuck = h; while (stuck && style(stuck).position !== "sticky") stuck = stuck.parentElement;
    if (stuck) continue;
    if (!issues.some((i) => i.kind === "controls overlap" && i.at.includes(els.indexOf(e)))) add("control is covered", "a click on it lands on the second one", e, h);
  }

  // 6. Hard to read. Any CSS colour is turned into numbers by painting it.
  const ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true }), seen = new Map();
  const rgba = (c) => { let v = seen.get(c); if (!v) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); v = [...ctx.getImageData(0, 0, 1, 1).data]; v[3] /= 255; seen.set(c, v); } return v; };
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
  for (const { e, r } of controls) {
    if (r.width >= 24 && r.height >= 24) continue;
    // A line of words is easy enough to hit; this is about icons and dots.
    const inText = r.width > 40 && ownText(e).length > 0 || (style(e).display === "inline" && ownText(e.parentElement).length > 0);
    const label = e.labels && [...e.labels].some((l) => { const b = l.getBoundingClientRect(); return b.width >= 24 && b.height >= 24; });
    const near = controls.some((o) => o.e !== e && Math.hypot((o.r.left + o.r.right - r.left - r.right) / 2, (o.r.top + o.r.bottom - r.top - r.bottom) / 2) < 24);
    if (!inText && !label && near) add("small target", px(r.width) + " × " + px(r.height) + " with another control right next to it", e);
  }
  globalThis.__uirIssues = els;
  // Name each element the way its author would look for it in the code.
  const names = els.map((e) => { const text = (ownText(e).map((n) => n.data).join(" ") || e.getAttribute("aria-label") || e.getAttribute("alt") || (e.matches("button,a") && e.textContent) || "").replace(/\\s+/g, " ").trim();
    return { css: e.localName + (/^[\\w-]{1,60}$/.test(e.id) ? "#" + e.id : "") + [...e.classList].filter((c) => /^[\\w-]{1,80}$/.test(c)).slice(0, 2).map((c) => "." + c).join(""), text: text.slice(0, 40) + (text.length > 40 ? "…" : "") }; });
  return { issues, names };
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
