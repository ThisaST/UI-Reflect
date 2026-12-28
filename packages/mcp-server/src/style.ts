/**
 * How a page looks, read from its computed styles: what an accessibility tree
 * leaves out on purpose. These run in the isolated world and only read. What
 * they return is put into words by `style-text.ts`.
 *
 * Names a page can make up (fonts, animations, custom properties) are page
 * data. Every other string here is built from what the browser computed, with
 * addresses taken out, so it cannot carry a sentence.
 */

/** A value, how many elements have it, and one of them (an index into `__uirStyled`). */
export interface Used {
  n: number;
  at: number;
}
export interface Shade extends Used {
  hex: string;
  /** A custom property of the page with the same value. */
  name?: string;
}
export interface Value extends Used {
  v: string;
}
export interface Letters extends Used {
  family: string;
  /** size/line height, weight, and spacing or case where not normal */
  v: string;
}
export interface Motion extends Used {
  name: string;
  ms: number;
  delay: number;
  ease: string;
  /** Rounds; -1 is for ever. */
  times: number;
  /** What it changes, such as "opacity 0 → 1". */
  what: string[];
  /** Changes sizes or places, so the page is laid out again for every frame. */
  layout: boolean;
  scroll: boolean;
  paused: boolean;
  /** Does a rule stop or change it for people who asked for less motion? */
  reduced: "yes" | "no" | "unknown";
}
export interface Turn extends Used {
  props: string[];
  ms: number;
  delay: number;
  ease: string;
  layout: boolean;
}

export interface PageStyle {
  width: number;
  dark: boolean;
  page: Shade | null;
  colors: Record<"text" | "background" | "border" | "icon", Shade[]>;
  gradients: Value[];
  type: Letters[];
  /** Elements with plain Latin text in a font, to ask what is drawn. */
  faces: { family: string; at: number[] }[];
  padding: Value[];
  gap: Value[];
  margin: Value[];
  radius: Value[];
  shadow: Value[];
  buttons: Value[];
  fields: Value[];
  /** `v` starts with the level, such as "h2 24/32 600". */
  headings: Value[];
  turns: Turn[];
  motions: Motion[];
  /** Style sheets of other sites that cannot be read. */
  unread: number;
  /** Elements beyond the limit that were not looked at. */
  skipped: number;
  /** Frames, whose styles are their own. */
  frames: number;
}

/** What one element looks like, a line per aspect. Compared between states. */
export type Look = Record<string, string>;

export interface ElementStyle {
  look: Look;
  family: string;
  turns: Turn[];
  motions: Motion[];
  /** Elements inside, in document order: their tag and look. */
  inside: { tag: string; look: Look }[];
  mouse: boolean;
  focusable: boolean;
  /** Something that can be disabled. */
  control: boolean;
  /** Its page has rules for the attribute `[disabled]`, which a forced state does not set. */
  byAttribute: boolean;
  /** It has the focus, but from the mouse, so without what is for the keyboard. */
  clicked: boolean;
  /** Not all that is in it was looked at. */
  more: boolean;
  /** States it is in by itself. */
  now: State[];
  unread: number;
}
export type State = "hover" | "focus" | "active" | "disabled";

/**
 * The parent as it is drawn: a slot before the element that fills it, a host
 * after its shadow root. A form answers for its fields' names, so the getter is
 * asked and not the form.
 */
const UP = `
  const parentOf = Object.getOwnPropertyDescriptor(Node.prototype, "parentElement").get, rootOf = Node.prototype.getRootNode;
  const up = (n) => { if (n.assignedSlot instanceof HTMLSlotElement) return n.assignedSlot; const p = parentOf.call(n); if (p) return p; const r = rootOf.call(n); return r instanceof ShadowRoot ? r.host : null; };
  const chainOf = (n) => { const out = []; for (; n && out.length < 200; n = up(n)) out.push(n); return out; };
  const elementOf = (n) => n.nodeType === 9 ? n.documentElement : n.nodeType === 1 || n instanceof Element ? n : parentOf.call(n);
  const deep = (root, out = [], max = 20000) => { for (const n of root.querySelectorAll("*")) { if (out.length >= max) break; out.push(n); if (n.shadowRoot instanceof ShadowRoot) deep(n.shadowRoot, out, max); } return out; };
  const within = (e, max) => { const out = e.shadowRoot instanceof ShadowRoot ? deep(e.shadowRoot, [], max) : []; return e instanceof HTMLFormElement ? out.concat([...Element.prototype.querySelectorAll.call(e, "*")].slice(0, max)) : deep(e, out, max); };
`;

/** Shared by the functions below. */
const LIB = `${UP}
  const ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true }), shades = new Map();
  // Any CSS colour as #rrggbb, with "/50%" when it lets something through. Null: not there at all.
  const hex = (c) => { if (shades.has(c)) return shades.get(c);
    const m = /\\/\\s*([\\d.]+|none)(%?)\\s*\\)$/.exec(c) || /^rgba\\((?:[^,]+,){3}\\s*([\\d.]+)(%?)\\s*\\)$/.exec(c), a = m ? (m[1] === "none" ? 0 : m[1] / (m[2] ? 100 : 1)) : c === "transparent" ? 0 : 1; let out = null;
    if (a > 0) { ctx.fillStyle = "#000"; ctx.fillStyle = "rgb(from " + c + " r g b / 1)"; ctx.fillRect(0, 0, 1, 1); out = "#" + [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("") + (a < 1 ? "/" + (Math.round(a * 100) || "<1") + "%" : ""); }
    shades.set(c, out); return out; };
  const LATIN = (n) => n.nodeType === 3 && /[A-Za-z]{2}/.test(n.data) && /^[\\x20-\\x7e\\s]*$/.test(n.data);
  const px = (v) => String(Math.round(parseFloat(v) * 10) / 10 || 0);
  const split = (list) => { const out = [""]; let deep = 0; for (const c of list) { if (c === "(" || c === "[") deep++; if (c === ")" || c === "]") deep--; if (c === "," && !deep) out.push(""); else out[out.length - 1] += c; } return out.map((x) => x.trim()); };
  const COLOR = /(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\\([^()]*\\)/g;
  // Values as the browser writes them, colours as above, without addresses.
  const plain = (v) => v.replace(/"(?:[^"\\\\]|\\\\.)*"(?!\\))/g, "text").replace(/url\\((?:"(?:[^"\\\\]|\\\\.)*"|[^)]*)\\)/g, "image").replace(COLOR, (c) => hex(c) || "transparent").replace(/(\\d)px/g, "$1").replace(/(\\d+\\.\\d{2})\\d+/g, "$1").replace(/matrix\\(([\\d.]+), 0, 0, ([\\d.]+), ([-\\d.]+), ([-\\d.]+)\\)/g, (m, x, y, a, b) => [x !== "1" || y !== "1" ? "scale " + (x === y ? x : x + " " + y) : "", a !== "0" || b !== "0" ? "move " + a + " " + b : ""].filter(Boolean).join(", ") || "in place").slice(0, 160);
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const four = (s, name) => { const v = ["Top", "Right", "Bottom", "Left"].map((d) => px(s[name + d])); return v.every((x) => x === v[0]) ? v[0] : v[0] === v[2] && v[1] === v[3] ? v[0] + " " + v[1] : v.join(" "); };
  const family = (s) => split(s.fontFamily)[0].replace(/^["']|["']$/g, "");
  const letters = (s) => px(s.fontSize) + "/" + (s.lineHeight === "normal" ? "normal" : px(s.lineHeight)) + " " + s.fontWeight + (s.fontStyle !== "normal" ? " " + s.fontStyle.split(" ")[0] : "") + (s.letterSpacing !== "normal" && parseFloat(s.letterSpacing) ? " spaced " + Math.round(parseFloat(s.letterSpacing) * 100) / 100 : "") + (s.textTransform !== "none" ? " " + s.textTransform : "");
  const corner = (s, r) => { const one = (v) => (v.endsWith("%") ? parseFloat(v) >= 50 : r && parseFloat(v) > 0 && parseFloat(v) >= Math.min(r.width, r.height) / 2 && parseFloat(v) >= 12) ? "full" : v.endsWith("%") ? v : px(v);
    const c = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((d) => s["border" + d + "Radius"].split(" ").map(one)).map(([a, b]) => b === undefined || a === b ? a : a + "/" + b); return c.every((x) => x === c[0]) ? c[0] : c.join(" "); };
  // The colour that letters are filled with.
  const ink = (s) => hex(s.webkitTextFillColor || s.color) || (/text/.test(s.webkitBackgroundClip || s.backgroundClip) ? "filled with its background" : "transparent");
  const shadow = (v) => v === "none" ? "" : split(v).map((l) => { const c = (l.match(COLOR) || [])[0]; return c && !hex(c) ? "" : (l.includes("inset") ? "inset " : "") + l.replace(COLOR, "").replace("inset", "").trim().split(/\\s+/).map(px).join(" ") + (c ? " " + hex(c) : ""); }).filter((l) => l && !/^(inset )?0 0 0 0 /.test(l)).reduce((out, l, i, all) => i < 4 ? out + (i ? ", " : "") + l : i === 4 ? out + " and " + (all.length - 4) + " more" : out, "");
  const edge = (s) => { const sides = ["Top", "Right", "Bottom", "Left"].filter((d) => parseFloat(s["border" + d + "Width"]) > 0 && !/none|hidden/.test(s["border" + d + "Style"]) && hex(s["border" + d + "Color"])); if (!sides.length) return "";
    const one = (d) => px(s["border" + d + "Width"]) + " " + s["border" + d + "Style"] + " " + hex(s["border" + d + "Color"]), all = sides.map(one);
    return all.every((x) => x === all[0]) ? all[0] + (sides.length < 4 ? " (" + sides.join(", ").toLowerCase() + ")" : "") : sides.map((d, i) => d.toLowerCase() + " " + all[i]).join(", "); };
  const picture = (s) => s.backgroundImage === "none" ? "" : plain(s.backgroundImage);

  // Every style rule that can be read, with its selectors written out and the
  // conditions it stands under.
  let unread = 0;
  const rules = [], frames = new Map(), playing = new Map();
  const walk = (list, outer, media, root) => { for (const r of list) { let sels = outer, m = media;
    if (r instanceof CSSSupportsRule && !CSS.supports(r.conditionText)) continue;
    if (r.media && r.media.mediaText) m = [...media, r.media.mediaText];
    if (r.selectorText) sels = split(r.selectorText).flatMap((x) => (outer.length ? outer : [""]).map((o) => x.includes("&") ? x.replaceAll("&", o ? ":is(" + o + ")" : ":root") : o ? o + " " + x : x));
    if (r.style && sels.length && r.style.length) rules.push({ sels, style: r.style, media: m, root });
    if (r.styleSheet) { let inner; try { inner = r.styleSheet.cssRules; } catch { unread++; } if (inner) walk(inner, [], m, root); }
    // Of keyframes with one name the last that applies counts, for its own tree only.
    if (r instanceof CSSKeyframesRule) { if (m.every((q) => matchMedia(q).matches)) frames.get(root).set(r.name, r); } else if (r.cssRules) walk(r.cssRules, sels, m, root); } };
  const gather = (root) => { frames.set(root, new Map()); for (const a of root.getAnimations ? root.getAnimations() : []) { const t = a.effect && a.effect.target; if (t && !(playing.get(t) || []).includes(a)) playing.set(t, [...(playing.get(t) || []), a]); }
    for (const sheet of [...(root.styleSheets || []), ...(root.adoptedStyleSheets || [])]) { if (sheet.disabled) continue; let list; try { list = sheet.cssRules; } catch { unread++; continue; } walk(list, [], sheet.media && sheet.media.mediaText ? [sheet.media.mediaText] : [], root); } };

  const ms = (v) => Math.round(parseFloat(v) * (/ms$/.test(v.trim()) ? 1 : 1000));
  const LAYOUT = /^(all-)?(width|height|(min|max)-(width|height)|inline-size|block-size|top|left|right|bottom|inset.*|margin.*|padding.*|border.*-width|font-size|line-height|grid-template.*|flex-basis)$/;
  const kebab = (p) => p.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
  const at = (list, i) => list[i % list.length];
  const curve = (v) => { const n = v.split(",").length; return v.startsWith("linear(") && n > 5 ? "linear(… " + n + " points)" : v; };
  // What an element's transitions do, those with the same timing together.
  const turnsOf = (s) => { const out = new Map(), props = split(s.transitionProperty), d = split(s.transitionDuration), w = split(s.transitionDelay), f = split(s.transitionTimingFunction);
    props.forEach((p, i) => { const t = ms(at(d, i)); if (!(t > 0) || !(p === "all" || p.startsWith("--") || CSS.supports(p, "initial"))) return; const ease = curve(at(f, i)), delay = ms(at(w, i)), k = [t, delay, ease].join(); const x = out.get(k) || { props: [], ms: t, delay, ease, layout: false }; x.props.push(p); x.layout ||= LAYOUT.test(p); out.set(k, x); });
    return [...out.values()]; };
  // A declared value can hold any words inside var(), as a grid line's name and
  // so on. A value is told only when all that is in it is known; else just the property.
  const KNOWN = /^(px|r?em|%|d?v(w|h|min|max)|[sl]v[wh]|cq[wh]|ch|ex|deg|g?rad|turn|m?s|fr|x|calc|min|max|clamp|(translate|scale|rotate)(x|y|z|3d)?|skew[xy]?|matrix(3d)?|perspective|blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia|inset|circle|ellipse|polygon|rect|xywh|none|auto|normal|visible|hidden|collapse|block|inline|inline-block|flex|grid|transparent|image|center|top|left|right|bottom|at|to|cover|contain|repeat|min-content|max-content|fit-content|evenodd|nonzero|scale|move|place|in)$/i;
  const VALUED = /^(opacity|visibility|display|transform|translate|scale|rotate|filter|backdrop-filter|clip-path|box-shadow|text-shadow|background-(position|size).*|(.*-)?color|fill|stroke|stroke-(width|dasharray|dashoffset|opacity)|offset-distance|letter-spacing|border(-.*)?-radius|outline-(width|offset))$/;
  const told = (p, v) => { if (!(VALUED.test(p) || LAYOUT.test(p)) || p.startsWith("grid")) return null; if (/^var\\(--[\\w-]{1,40}\\)$/.test(v)) return v; if (/(^|[^\\w-])(var|attr|env|if|inherit|random|random-item|--[\\w-]+)\\(/.test(v)) return "a variable";
    const text = plain(v); return /^[-+*\\w\\s.,()%#/]*$/.test(text) && (text.replace(/#[0-9a-f]{3,8}\\b/gi, "").replace(/\\d+(\\.\\d+)?e[-+]?\\d+/gi, "0").match(/[a-z][a-z-]*(3d)?/gi) || []).every((w) => KNOWN.test(w) || CSS.supports("color", w)) ? text : null; };
  const change = (first, last) => Object.keys({ ...first, ...last }).filter((p) => !/^(--|animation-)/.test(p)).map((p) => { const [a, b] = [first[p], last[p]].map((v) => v === undefined || v === "" ? undefined : told(p, v)); return { p, text: a === b || a === null || b === null || (a === undefined && b === undefined) ? p : p + " " + (a === undefined ? "→ " + b : b === undefined ? a + " →" : a + " → " + b) }; });
  const declared = (e, name) => { let r; for (const n of [e, ...chainOf(e)]) if (r = (frames.get(rootOf.call(n)) || new Map()).get(name)) break; if (!r) return null; const get = (keys) => { const o = {}; for (const f of r.cssRules) if (f.keyText.split(",").some((k) => keys.includes(k.trim()))) for (const p of f.style) o[p] = f.style.getPropertyValue(p); return o; };
    const first = get(["0%"]), last = get(["100%"]); if (Object.keys(first).length + Object.keys(last).length) return change(first, last);
    return [...new Set([...r.cssRules].flatMap((f) => [...f.style]))].filter((p) => !/^(--|animation-)/.test(p)).map((p) => ({ p, text: p })); };
  const animates = (st) => st.animationName || st.animation || st.animationDuration || st.animationPlayState || st.animationIterationCount;
  const bare = (sel) => sel.replace(/(^|[\\s>+~])::?(before|after)/g, "$1*").replace(/::?(before|after)/g, "");
  const hits = (e, sels) => sels.some((x) => { try { return e.matches(bare(x) || "*"); } catch { return false; } });
  // Is it kept from people who asked for less motion, as far as the rules say?
  let about; const LESS = /prefers-reduced-motion(\\s*:\\s*reduce)?\\s*\\)/, less = (r) => r.media.some((m) => LESS.test(m));
  const calmed = (e, name) => { about ||= { rules: rules.filter((r) => animates(r.style)), vars: rules.some((r) => less(r) && [...r.style].some((p) => p.startsWith("--"))) };
    const mine = about.rules.filter((r) => r.root === rootOf.call(e) && hits(e, r.sels)); if (mine.some(less)) return "yes";
    const set = mine.filter((r) => split(r.style.animationName || "").includes(name) || (r.style.animation || "").includes(name) || /var\\(/.test(r.style.animation || ""));
    if (set.length && set.every((r) => r.media.some((m) => /prefers-reduced-motion\\s*:\\s*no-preference/.test(m)))) return "yes";
    return unread || e.shadowRoot || !set.length || (about.vars && mine.some((r) => /var\\(/.test(r.style.cssText))) ? "unknown" : "no"; };
  const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([p]) => !/^(offset|computedOffset|easing|composite)$/.test(p)).map(([p, v]) => [p.startsWith("--") ? p : kebab(p), String(v)]));
  const ends = (a) => { const k = a.effect && a.effect.getKeyframes ? a.effect.getKeyframes() : []; return k.length ? change(tidy(k[0]), tidy(k[k.length - 1])) : []; };
  const motionsOf = (e) => { const out = [], mine = playing.get(e) || [];
    for (const pseudo of [undefined, "::before", "::after"]) { const s = getComputedStyle(e, pseudo); if (s.animationName === "none" || (pseudo && s.content === "none")) continue;
      const names = split(s.animationName), g = (k) => split(s[k]);
      names.forEach((name, i) => { if (name === "none") return; const times = at(g("animationIterationCount"), i), d = ms(at(g("animationDuration"), i)); if (!(d > 0) && !/scroll|view/.test(s.animationTimeline || "")) return;
        // What the browser runs, else what is written. Neither: nothing moves.
        const a = mine.find((x) => x instanceof CSSAnimation && x.animationName === name && (x.effect.pseudoElement || undefined) === pseudo), what = a ? ends(a) : declared(e, name); if (!what && !unread) return;
        out.push({ name, ms: d || 0, delay: ms(at(g("animationDelay"), i)), ease: curve(at(g("animationTimingFunction"), i)), times: times === "infinite" ? -1 : +times, what: (what || []).map((x) => x.text), layout: (what || []).some((x) => LAYOUT.test(x.p)), scroll: !!s.animationTimeline && !/^(auto|none)$/.test(at(g("animationTimeline"), i)), paused: at(g("animationPlayState"), i) === "paused", reduced: "unknown" }); }); }
    // Started by a script: the browser knows those that run now.
    for (const a of mine) { if (a instanceof CSSAnimation || a instanceof CSSTransition || !a.effect.getKeyframes) continue; const t = a.effect.getComputedTiming(), k = a.effect.getKeyframes(); if (!k.length) continue; const what = ends(a);
      out.push({ name: "", ms: Math.round(+t.duration || 0), delay: Math.round(t.delay), ease: curve(t.easing === "linear" && k[0].easing ? k[0].easing : t.easing), times: t.iterations === Infinity ? -1 : t.iterations, what: what.map((x) => x.text), layout: what.some((x) => LAYOUT.test(x.p)), scroll: !(a.timeline instanceof DocumentTimeline), paused: a.playState === "paused", reduced: "unknown" }); }
    return out; };
`;

/** The whole page. Leaves the elements it names in `__uirStyled`. */
export const PAGE_STYLE = `function(){ ${LIB}
  const els = [], ref = (e) => { let i = els.indexOf(e); if (i < 0) i = els.push(e) - 1; return i; };
  const LIMIT = 6000, every = [];
  // A form whose field is called "matches" has no matches().
  const masked = (e) => e instanceof HTMLFormElement && ["matches", "childNodes", "localName", "getBoundingClientRect", "checkVisibility", "shadowRoot", "ownerSVGElement"].some((k) => e[k] instanceof Node || e[k] instanceof RadioNodeList);
  const into = (root) => { gather(root); for (const e of root.querySelectorAll(root === document && document.body ? "body, body *" : "*")) { if (masked(e)) continue; every.push(e); if (e.shadowRoot) into(e.shadowRoot); } };
  into(document);
  const all = every.slice(0, LIMIT);
  const tally = () => { const m = new Map(); return { add(v, e, more) { if (!v) return; const x = m.get(v); if (x) x.n++; else m.set(v, { v, n: 1, e, ...more }); }, list: () => [...m.values()].sort((a, b) => b.n - a.n).slice(0, 40).map(({ e, ...x }) => ({ ...x, at: ref(e) })) }; };

  // Custom properties that are a colour, by that colour.
  const named = new Map();
  for (const root of [document.documentElement, document.body].filter(Boolean)) for (const [k] of root.computedStyleMap()) { if (!/^--(?!tw-)[\\w-]{1,40}$/.test(k)) continue;
    let v = getComputedStyle(root).getPropertyValue(k).trim(); if (v.length > 80) continue; if (/^[\\d.]+(deg)?\\s+[\\d.]+%\\s+[\\d.]+%$/.test(v)) v = "hsl(" + v + ")"; else if (/^\\d{1,3}[ ,]+\\d{1,3}[ ,]+\\d{1,3}$/.test(v)) v = "rgb(" + v + ")";
    if (!v || !CSS.supports("color", v) || /^(inherit|initial|unset|revert|revert-layer|currentcolor)$/i.test(v)) continue;
    // As the canvas understands it, if it does.
    const [one, two] = ["#000000", "#ffffff"].map((c) => { ctx.fillStyle = c; ctx.fillStyle = v; return ctx.fillStyle; }); if (one !== two) continue; const h = hex(one); if (h) named.set(h, (named.get(h) || new Set()).add(k)); }
  // Which of them the rules use for what: large themes have many names for one value.
  const uses = {}; for (const { style } of rules) { const css = style.cssText; if (css.includes("var(--")) for (const [, p, v] of css.matchAll(/(?:^|;)\\s*([a-z-]+):([^;]*)/g)) { const role = p === "color" ? "text" : /^background(-color)?$/.test(p) ? "background" : /^border(-(top|right|bottom|left))?(-color)?$/.test(p) ? "border" : /^(fill|stroke)$/.test(p) ? "icon" : ""; if (role) for (const [, k] of v.matchAll(/var\\((--[\\w-]+)/g)) uses[role + k] = (uses[role + k] || 0) + 1; } }
  const FITS = { text: /text|foreground|\\bfg\\b/, background: /background|\\bbg\\b|card|surface/, border: /border|input|ring|line|divider/, icon: /icon/ };
  // Of several with one value: one made for this use, then a name with a meaning, then a step of a scale.
  const nameOf = (h, role) => { const list = [...(named.get(h) || [])], rank = (k) => (FITS[role].test(k) ? 0 : 4) + (/\\d$/.test(k) ? 2 : 0) + (k.startsWith("--color-") ? 1 : 0); const used = (k) => uses[role + k] || 0; return list.sort((a, b) => used(b) - used(a) || rank(a) - rank(b) || a.length - b.length)[0]; };

  const colors = { text: tally(), background: tally(), border: tally(), icon: tally() }, gradients = tally(), type = tally(), padding = tally(), gap = tally(), margin = tally(), radius = tally(), shadows = tally(), buttons = tally(), fields = tally(), headings = tally(), turns = tally(), motions = tally(), asked = new Map(), faces = new Map(); let asks = 0;
  const BUTTON = "button,[role=button],input[type=submit],input[type=button],input[type=reset]", FIELD = "input:not([type=hidden],[type=checkbox],[type=radio],[type=range],[type=submit],[type=button],[type=reset],[type=image],[type=file],[type=color]),select,textarea";
  for (const e of all) {
    // Still or not, it can come in moving: an element may start at opacity 0.
    if (!e.checkVisibility({ visibilityProperty: true })) continue;
    const s = getComputedStyle(e);
    for (const t of turnsOf(s)) turns.add([t.props.join(), t.ms, t.delay, t.ease].join("|"), e, t);
    for (const m of motionsOf(e)) { const k = [m.name, m.ms, m.delay, m.ease, m.times, m.what.join(), m.paused].join("|"); motions.add(k, e, m);
      // Asked of a few of each: it takes going through all rules.
      const x = asked.get(k) || { n: 0, said: new Set() }; asked.set(k, x); if (m.name && x.n++ < 4 && asks++ < 100) x.said.add(calmed(e, m.name)); }
    if (!seen(e)) continue;
    const r = e.getBoundingClientRect(), inSvg = e.ownerSVGElement;
    if (inSvg) { if (e instanceof SVGGraphicsElement && e.localName !== "g") for (const c of new Set([s.fill, s.stroke])) if (c !== "none" && !c.startsWith("url")) colors.icon.add(hex(c), e); continue; }
    if (e.localName === "svg") continue;
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()), field = e.matches(FIELD);
    if ((r.width <= 1 && r.height <= 1) || (s.position === "absolute" && (s.clip !== "auto" || s.clipPath === "inset(50%)"))) continue;
    if (own || field) { colors.text.add(hex(s.webkitTextFillColor || s.color), e); const f = faces.get(family(s)) || []; if (f.length < 3 && [...e.childNodes].some(LATIN)) faces.set(family(s), [...f, e]); type.add(family(s) + "|" + letters(s), e, { family: family(s), v: letters(s) }); }
    if (r.width && r.height) {
      colors.background.add(hex(s.backgroundColor), e);
      const g = picture(s); if (/gradient/.test(g)) gradients.add(g, e);
      for (const c of new Set(["Top", "Right", "Bottom", "Left"].filter((d) => parseFloat(s["border" + d + "Width"]) > 0 && !/none|hidden/.test(s["border" + d + "Style"])).map((d) => hex(s["border" + d + "Color"])))) colors.border.add(c, e);
      const drawn = hex(s.backgroundColor) || edge(s) || s.boxShadow !== "none" || s.overflow !== "visible" || s.backgroundImage !== "none" || /^(img|video)$/.test(e.localName);
      const c = corner(s, r); if (c !== "0" && drawn) radius.add(c, e);
      shadows.add(shadow(s.boxShadow), e);
    }
    for (const v of new Set(["Top", "Right", "Bottom", "Left"].map((d) => px(s["padding" + d])))) if (v !== "0") padding.add(v, e);
    if (/flex|grid/.test(s.display)) for (const v of new Set([s.rowGap, s.columnGap])) if (v !== "normal" && px(v) !== "0") gap.add(px(v), e);
    if (own || e.matches("h1,h2,h3,h4,h5,h6,p,ul,ol,section,form")) for (const v of new Set([px(s.marginTop), px(s.marginBottom)])) if (+v > 0 && +v <= 160) margin.add(v, e);
    if (e.matches(BUTTON) || (e.matches("a[href]") && (hex(s.backgroundColor) || edge(s)) && r.height >= 20 && r.height <= 80 && r.width < 500)) buttons.add([hex(s.backgroundColor) || (picture(s) ? "gradient or image" : "no background"), "text " + ink(s), letters(s), edge(s) && "border " + edge(s), "radius " + corner(s, r), px(r.height) + " high", "padding " + four(s, "padding"), shadow(s.boxShadow) && "shadow"].filter(Boolean).join(", "), e);
    if (field) fields.add([hex(s.backgroundColor) || "no background", "text " + ink(s), letters(s), edge(s) ? "border " + edge(s) : "no border", "radius " + corner(s, r), px(r.height) + " high"].join(", "), e);
    if (/^h[1-6]$/.test(e.localName)) headings.add(e.localName + " " + letters(s) + " " + ink(s), e);
  }
  const shadesOf = (role) => colors[role].list().map(({ v, ...x }) => ({ hex: v, ...x, ...(nameOf(v, role) ? { name: nameOf(v, role) } : {}) }));
  const base = [document.body, document.documentElement].filter(Boolean).map((e) => [hex(getComputedStyle(e).backgroundColor), e]).find(([h]) => h);
  globalThis.__uirStyled = els;
  return {
    width: innerWidth, dark: matchMedia("(prefers-color-scheme: dark)").matches,
    page: base ? { hex: base[0], n: 1, at: ref(base[1]), name: nameOf(base[0], "background") } : null,
    colors: { text: shadesOf("text"), background: shadesOf("background"), border: shadesOf("border"), icon: shadesOf("icon") },
    gradients: gradients.list(), type: type.list(), faces: [...faces].slice(0, 12).map(([family, es]) => ({ family, at: es.map(ref) })), padding: padding.list(), gap: gap.list(), margin: margin.list(), radius: radius.list(), shadow: shadows.list(),
    buttons: buttons.list(), fields: fields.list(), headings: headings.list().sort((a, b) => a.v < b.v ? -1 : 1), turns: turns.list(), motions: motions.list().map((m) => ({ ...m, reduced: [...(asked.get(m.v) || { said: [] }).said].join() === "no" ? "no" : "unknown" })), unread, skipped: Math.max(0, every.length - LIMIT),
    frames: all.filter((e) => e.localName === "iframe" && seen(e) && e.offsetWidth > 100 && e.offsetHeight > 50).length,
  };
}`;

/** One of the elements named by {@link PAGE_STYLE}, or an ancestor of it. */
export const STYLED_ELEMENT = `function(i, depth){ ${UP} return chainOf(globalThis.__uirStyled[i])[depth] || null; }`;

/** The text of one of them, to ask what font it is drawn in. */
export const STYLED_TEXT = `function(i){ const LATIN = (n) => n.nodeType === 3 && /[A-Za-z]{2}/.test(n.data) && /^[\\x20-\\x7e\\s]*$/.test(n.data); return [...globalThis.__uirStyled[i].childNodes].find(LATIN) || null; }`;
export const OWN_TEXT = `function(){ ${UP} const LATIN = (n) => n.nodeType === 3 && /[A-Za-z]{2}/.test(n.data) && /^[\\x20-\\x7e\\s]*$/.test(n.data); const e = elementOf(this), w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), f = getComputedStyle(e).fontFamily; for (let i = 0; i < 200 && w.nextNode(); i++) if (LATIN(w.currentNode) && getComputedStyle(parentOf.call(w.currentNode)).fontFamily === f) return w.currentNode; return null; }`;

/** One element and what is in it, as it looks right now. */
export const ELEMENT_STYLE = `function(first){ ${LIB}
  const e = elementOf(this), chain = chainOf(e);
  if (first) for (const root of new Set([...chain.map((n) => rootOf.call(n)), e.shadowRoot])) if (root) gather(root);
  const FIELD = "input,select,textarea";
  // The first text in it, which is what its colour is for.
  const text = (() => { for (const root of [e, e.shadowRoot]) { if (!root) continue; const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const p = parentOf.call(w.currentNode); if (w.currentNode.data.trim() && p && !/^(style|script|title)$/.test(p.localName) && p.checkVisibility({ visibilityProperty: true })) return w.currentNode; } } return null; })();
  const writer = text ? parentOf.call(text) : e.matches(FIELD) ? e : null;
  const scheme = () => { const s = getComputedStyle(document.documentElement).colorScheme, meta = document.querySelector("meta[name=color-scheme]"), words = s === "normal" ? (meta ? meta.content : "") : s; return /dark/.test(words) && (!/light/.test(words) || matchMedia("(prefers-color-scheme: dark)").matches) ? "#121212" : "#ffffff"; };
  const paints = (s, n) => hex(s.backgroundColor) || s.backgroundImage !== "none" || (n && /^(img|video|canvas|svg|iframe|object|embed)$/.test(n.localName));
  // The colours behind the text, the nearest first. Null where that cannot be known:
  // a picture, something see-through, or another element painted in the same place.
  const behind = (e) => { const layers = [], over = chainOf(e); let solid = null;
    for (const n of over) { const s = getComputedStyle(n); if (s.backgroundImage !== "none" || +s.opacity < 1 || s.mixBlendMode !== "normal" || s.backdropFilter !== "none" || s.filter !== "none") return null;
      for (const p of ["::before", "::after"]) { const q = getComputedStyle(n, p); if (q.content !== "none" && q.content !== "normal" && /absolute|fixed/.test(q.position) && paints(q)) return null; }
      const h = hex(s.backgroundColor); if (h) { layers.push(h); if (!h.includes("/")) { solid = n; break; } } }
    if (!solid) { if (window !== top) return null; layers.push(scheme()); }
    if (first) { let r = e.getBoundingClientRect(); if (text) { const range = document.createRange(); range.selectNodeContents(text); r = range.getBoundingClientRect(); }
      const x = r.left + r.width / 2, y = r.top + r.height / 2, stack = document.elementsFromPoint(x, y), floor = stack.indexOf(solid), known = new Set(over);
      globalThis.__uirAlone = !deep(document, [], 8000).some((n) => { if (known.has(n) || e.contains(n) || n.ownerSVGElement || n instanceof HTMLFormElement) return false; const b = n.getBoundingClientRect(); return b.left < x && b.right > x && b.top < y && b.bottom > y && paints(getComputedStyle(n), n) && seen(n) && !(floor >= 0 && stack.indexOf(n) > floor); }); }
    return globalThis.__uirAlone ? layers : null; };
  const parts = (h) => { const [c, a] = h.split("/"); return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(a ? (parseFloat(a.replace("<", "")) || 1) / 100 : 1); };
  // Rounded down: 4.48 is not the 4.5 that is asked for.
  const contrast = (s) => { if (!writer) return ""; const front = hex(s.webkitTextFillColor || s.color), own = getComputedStyle(writer); if (!front || hex(own.webkitTextFillColor || own.color) !== front) return ""; const under = behind(writer); if (!under) return ""; const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const bg = under.map(parts).reduceRight((b, a) => over(a, b), [255, 255, 255, 1]), fg = over(parts(front), bg), lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a); return (Math.floor((hi + 0.05) / (lo + 0.05) * 10 + 1e-6) / 10) + ":1"; };
  const look = (e, whole) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(), o = {}, put = (k, v) => { if (v) o[k] = v; }, svg = e instanceof SVGElement;
    const hasText = whole ? !!writer : [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    put("color", ink(s)); if (hasText && !svg) { put("letters", letters(s)); if (whole) put("contrast", contrast(s)); }
    if (svg) { put("fill", s.fill === "none" ? "" : plain(s.fill)); put("stroke", s.stroke === "none" ? "" : plain(s.stroke) + " " + px(s.strokeWidth)); }
    put("background", [hex(s.backgroundColor), picture(s)].filter(Boolean).join(" ")); put("border", edge(s)); if (corner(s, r) !== "0") put("radius", corner(s, r)); put("shadow", shadow(s.boxShadow));
    if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) put("outline", (s.outlineStyle === "auto" ? "the browser's own" : px(s.outlineWidth) + " " + s.outlineStyle + " " + (hex(s.outlineColor) || "transparent")) + (parseFloat(s.outlineOffset) ? ", " + px(s.outlineOffset) + " away" : ""));
    if (s.textDecorationLine !== "none") put("decoration", s.textDecorationLine + (hex(s.textDecorationColor) !== hex(s.color) ? " " + (hex(s.textDecorationColor) || "transparent") : ""));
    if (s.textShadow !== "none") put("text shadow", plain(s.textShadow));
    if (s.opacity !== "1") put("opacity", px(s.opacity * 100) + "%"); if (s.visibility !== "visible") put("visibility", s.visibility); if (s.display === "none") put("display", "none");
    for (const [k, name] of [["transform", "transform"], ["scale", "scale"], ["translate", "translate"], ["rotate", "rotate"], ["filter", "filter"], ["backdropFilter", "backdrop filter"], ["mixBlendMode", "blend"], ["clipPath", "clip"]]) if (s[k] && !/^(none|normal)$/.test(s[k])) put(name, plain(s[k]));
    if (s.cursor !== "auto") put("cursor", plain(s.cursor)); if (s.animationName !== "none") put("animation", split(s.animationName).join(", "));
    if (whole) { if (s.pointerEvents === "none") put("mouse", "goes through it"); put("size", px(r.width) + " × " + px(r.height)); if (four(s, "padding") !== "0") put("padding", four(s, "padding")); if (four(s, "margin") !== "0") put("margin", four(s, "margin"));
      const tracks = (v) => v.replace(/\\[[^\\]]*\\]/g, " ").trim().split(/\\s+/), gaps = [s.rowGap, s.columnGap].map((v) => v === "normal" ? "0" : px(v)), gapText = gaps[0] === gaps[1] ? (gaps[0] === "0" ? "" : ", gap " + gaps[0]) : ", gap " + gaps.join(" ");
      put("layout", /flex/.test(s.display) ? "flex " + s.flexDirection + (s.flexWrap !== "nowrap" ? " " + s.flexWrap : "") + ", align " + s.alignItems + ", justify " + s.justifyContent + gapText : /grid/.test(s.display) ? "grid, " + (s.gridTemplateColumns === "none" ? "1 column" : tracks(s.gridTemplateColumns).length + " columns (" + tracks(s.gridTemplateColumns).slice(0, 6).map(px).join(" ") + ")") + gapText : s.display);
      if (s.position !== "static") put("position", s.position + (s.zIndex !== "auto" ? ", layer " + s.zIndex : "")); if (s.overflow !== "visible") put("overflow", s.overflow); if (hasText && !/^(start|left)$/.test(s.textAlign)) put("align", s.textAlign); }
    for (const p of ["::before", "::after"]) { const q = getComputedStyle(e, p); if (q.content === "none" || q.content === "normal" || q.display === "none") continue; put(p, [hex(q.backgroundColor), picture(q), edge(q) && "border " + edge(q), shadow(q.boxShadow) && "shadow " + shadow(q.boxShadow), q.opacity !== "1" && px(q.opacity * 100) + "%", q.transform !== "none" && plain(q.transform), px(q.width) + " × " + px(q.height)].filter(Boolean).join(", ")); }
    return o; };
  const all = within(e, 1000).filter((n) => !/^(script|style|template)$/.test(n.localName));
  return { look: look(e, true), family: family(getComputedStyle(e)), turns: first ? turnsOf(getComputedStyle(e)) : [], motions: first ? motionsOf(e).map((m) => ({ ...m, reduced: m.name ? calmed(e, m.name) : "unknown" })) : [], mouse: matchMedia("(hover: hover)").matches, focusable: e.tabIndex >= 0, control: e.matches("button,input,select,textarea"), unread,
    byAttribute: rules.some((r) => r.sels.some((x) => { try { return x.includes("[disabled]") && e.matches(bare(x.replaceAll("[disabled]", "")) || "*"); } catch { return false; } })),
    clicked: e.matches(":focus") && !e.matches(":focus-visible"),
    now: [["hover", ":hover"], ["focus", ":focus"], ["active", ":active"], ["disabled", ":disabled"]].filter(([, q]) => e.matches(q)).map(([n]) => n),
    more: all.length > 200, inside: all.slice(0, 200).map((n) => ({ tag: /^[\\w-]{1,30}$/.test(n.localName) ? n.localName : "element", look: look(n, false) })) };
}`;

/** The element, or its nth ancestor. */
export const ANCESTOR = `function(depth){ ${UP} return chainOf(elementOf(this))[depth] || null; }`;
export const DEPTH = `function(){ ${UP} return chainOf(elementOf(this)).length; }`;

/** Transitions of the element, of what is in it and of what it is in. */
const MOVING = `const e = elementOf(this), chain = new Set(chainOf(e)), moving = () => [...new Set([...chain].flatMap((n) => [rootOf.call(n), n.shadowRoot]))].filter((r) => r && r.getAnimations).flatMap((r) => r.getAnimations()).filter((a) => a instanceof CSSTransition && a.effect && a.effect.target && (chain.has(a.effect.target) || chainOf(a.effect.target).includes(e)));`;
export const IS_MOVING = `function(){ ${UP} ${MOVING} return moving().length > 0; }`;
/** Bring those to their end: what an inline or layered `!important` still lets run while it is held. */
export const END_MOVES = `function(){ ${UP} ${MOVING} for (let i = 0; i < 5; i++) { const all = moving(); if (!all.length) return; for (const a of all) a.cancel(); } }`;

/**
 * Hold still, or let go again. Without transitions a forced state shows its end
 * at once; a running animation keeps its place. Only for the element, what is in
 * it and what it is in: elsewhere a page may be waiting for a transition to end.
 * They are named by their place in the tree, as an attribute would tell the page.
 */
export const HOLD = `function(on){ ${UP} const KEY = "__uirHold";
  if (!on) { void getComputedStyle(elementOf(this)).color; for (const [r, sheet] of globalThis[KEY] || []) r.adoptedStyleSheets = [...r.adoptedStyleSheets].filter((s) => s !== sheet); delete globalThis[KEY]; return; }
  const place = (n) => { const steps = []; for (let p; n; n = p) { p = parentOf.call(n); const top = !p, i = 1 + (() => { let k = 0; for (let b = n.previousElementSibling; b; b = b.previousElementSibling) k++; return k; })(); steps.unshift(top ? (rootOf.call(n) instanceof ShadowRoot ? ":not(* *):nth-child(" + i + ")" : ":root") : ":nth-child(" + i + ")"); } return steps.join(" > "); };
  const e = elementOf(this), held = new Map(), add = (n, sel) => { const r = rootOf.call(n); if (r.adoptedStyleSheets) held.set(r, [...(held.get(r) || []), sel]); };
  for (const n of chainOf(e)) add(n, place(n)); add(e, place(e) + " *");
  for (const n of [e, ...within(e, 1000)]) if (n.shadowRoot instanceof ShadowRoot) held.set(n.shadowRoot, ["*"]);
  globalThis[KEY] = [...held].map(([r, sels]) => { const sheet = new CSSStyleSheet(); sheet.replaceSync("@layer uir-hold{" + sels.flatMap((x) => [x, x + "::before", x + "::after"]).join() + "{transition:none!important;animation-play-state:paused!important}}"); r.adoptedStyleSheets = [...r.adoptedStyleSheets, sheet]; return [r, sheet]; }); }`;
