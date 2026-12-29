/** Puts what `style.ts` found into few words. */

import type { ElementStyle, Letters, Look, Motion, PageStyle, Shade, State, Turn, Used } from "./style.js";

/** An `at` as the agent can use it, such as "#e4"; empty when it has no id. */
export type IdOf = (at: number) => string;

/** Longer lists end in a number. */
const LIST = 7;

/** A name the page made up: quoted unless it is a single plain word, so it cannot pass for ours. */
export function made(name: string): string {
  const s = name.replace(/[\u202a-\u202e\u2066-\u2069]/g, "").slice(0, 40);
  return /^[A-Za-z0-9_-]+$/.test(s) ? s : JSON.stringify(s);
}

/** How often, and where when that is rare enough to be worth a look. */
const count = (u: Used, idOf: IdOf): string => ` ×${u.n}${u.n <= 2 && idOf(u.at) ? ` ${idOf(u.at)}` : ""}`;

function list<T extends Used>(all: T[], say: (x: T) => string, idOf: IdOf, max = LIST): string {
  const more = all.length - max;
  return all.slice(0, max).map((x) => say(x) + count(x, idOf)).join(", ") + (more > 0 ? ` and ${more} more` : "");
}

const shade = (s: Shade): string => s.hex + (s.name ? ` ${s.name}` : "");
const time = (ms: number): string => (ms >= 1000 && ms % 100 === 0 ? `${ms / 1000}s` : `${ms}ms`);

const turn = (t: Turn): string =>
  `${t.props.slice(0, 6).map(made).join(" ")}${t.props.length > 6 ? ` and ${t.props.length - 6} more` : ""} ${time(t.ms)} ${t.ease}${t.delay ? ` after ${time(t.delay)}` : ""}${t.layout ? " (moves the layout)" : ""}`;

function motion(m: Motion): string {
  const when = m.scroll ? "with scrolling" : `${time(m.ms)} ${m.ease}${m.delay ? ` after ${time(m.delay)}` : ""}${m.times === -1 ? " for ever" : m.times !== 1 ? ` ${m.times} times` : ""}${m.paused ? ", paused" : ""}`;
  const what = m.what.length ? `: ${m.what.slice(0, 4).join("; ")}${m.what.length > 4 ? ` and ${m.what.length - 4} more` : ""}` : "";
  const calm = m.reduced === "no" && !m.scroll && (m.layout || m.what.some((w) => /^(transform|translate|scale|rotate|offset)/.test(w))) ? "; no rule for reduced motion" : "";
  return `${m.name ? made(m.name) : "by script"} ${when}${what}${m.layout ? " (moves the layout)" : ""}${calm}`;
}

/** Perceived distance of two opaque colours (OKLab); about 0.02 can just be seen. */
export function distance(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]!));
}

/** Pairs of colours in one role that nobody can tell apart, unless both have a name of their own. */
function twins(shades: Shade[], idOf: IdOf, near = 0.02): string[] {
  const solid = shades.filter((s) => !s.hex.includes("/"));
  const out: string[] = [];
  solid.forEach((a, i) => {
    for (const b of solid.slice(i + 1)) {
      if (!(a.name && b.name) && distance(a.hex, b.hex) < near) out.push(`${shade(b)}${count(b, idOf)} is almost ${shade(a)}${count(a, () => "")}`);
    }
  });
  return out;
}

/** Sizes that break an otherwise even scale. */
function uneven(values: { v: string; n: number; at: number }[], idOf: IdOf): string {
  const even = (v: string) => Number(v) % 2 === 0 || Number(v) === 1;
  const total = values.reduce((n, x) => n + x.n, 0);
  const odd = values.filter((x) => !even(x.v));
  const n = odd.reduce((sum, x) => sum + x.n, 0);
  return n && total >= 20 && n / total <= 0.1 ? list(odd, (x) => x.v, idOf, 4) : "";
}

const table = (rows: [string, string][]): string => rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n");

/** `drawn` says for a font family what is really on the screen, where that differs. */
export function pageText(p: PageStyle, idOf: IdOf, drawn: Map<string, string>): string {
  const families = new Map<string, Letters[]>();
  for (const t of p.type) families.set(t.family, [...(families.get(t.family) ?? []), t]);
  const values = (all: { v: string; n: number; at: number }[], max?: number) => list(all, (x) => x.v, idOf, max);
  const looks = (name: string, all: { v: string; n: number; at: number }[], max: number): [string, string][] => {
    const rows = all.slice(0, max).map((x): [string, string] => [name, `${x.v}${count(x, idOf)}`]);
    const rest = all.slice(max).reduce((n, x) => n + x.n, 0);
    return rest ? [...rows, [name, `${all.length - max} more looks, ×${rest}`]] : rows;
  };
  const close = [...twins(p.colors.text, idOf), // A card a touch lighter than the page is a design, not a slip.
    ...twins(p.colors.background.filter((s) => s.hex !== p.page?.hex), idOf, 0.012), ...twins(p.colors.border, idOf)];
  return table([
    ["screen", `${p.width}px wide, ${p.dark ? "dark" : "light"}`],
    ["page", p.page ? shade(p.page) : "no background of its own"],
    ["text", list(p.colors.text, shade, idOf)],
    ["backgrounds", list(p.colors.background, shade, idOf)],
    ["borders", list(p.colors.border, shade, idOf)],
    ["icons", list(p.colors.icon, shade, idOf)],
    ["gradients", values(p.gradients, 3)],
    ["almost the same", close.slice(0, 5).join("; ") + (close.length > 5 ? ` and ${close.length - 5} more` : "")],
    ...[...families].slice(0, 5).map(([name, all]): [string, string] => [`font ${made(name)}${drawn.has(name) ? ` (${drawn.get(name)})` : ""}`, list(all, (x) => x.v, idOf)]),
    ...(families.size > 5 ? [["more fonts", [...families.keys()].slice(5, 12).map(made).join(", ")] as [string, string]] : []),
    ["padding", values(p.padding)],
    ["gaps", values(p.gap)],
    ["margins", values(p.margin)],
    ["off the scale", [uneven(p.padding, idOf) && `padding ${uneven(p.padding, idOf)}`, uneven(p.gap, idOf) && `gap ${uneven(p.gap, idOf)}`].filter(Boolean).join("; ")],
    ["radius", values(p.radius)],
    ["shadows", values(p.shadow, 4)],
    ...looks("heading", p.headings, 10),
    ...looks("button", p.buttons, 6),
    ...looks("field", p.fields, 4),
    ...looks("transition", p.turns.map((t) => ({ ...t, v: turn(t) })), 6),
    ...looks("animation", p.motions.map((m) => ({ ...m, v: motion(m) })), 8),
  ]);
}

/** What differs, as "background #fff → #eee". */
function changes(from: Look, to: Look): Map<string, string> {
  const out = new Map<string, string>();
  for (const k of new Set([...Object.keys(from), ...Object.keys(to)])) {
    // Contrast is not known behind something see-through; that is no change.
    if (from[k] !== to[k] && !(k === "contrast" && !(from[k] && to[k]))) out.set(k, `${k} ${show(k, from[k])} → ${show(k, to[k])}`);
  }
  return out;
}

const show = (k: string, v: string | undefined): string => (v === undefined ? "none" : k === "animation" ? v.split(", ").map(made).join(", ") : v);

/** `again` is how it looked after the states: what differs from `e` moves by itself and proves nothing. */
export function elementText(e: ElementStyle, states: Map<State, ElementStyle>, again: ElementStyle, drawn: string | undefined): string {
  const { color, letters, contrast, animation: _, ...rest } = e.look;
  const rows: [string, string][] = [
    ["text", `${letters ? `${made(e.family)}${drawn ? ` (${drawn})` : ""} ${letters}, ` : ""}${color}${contrast ? `, contrast ${contrast}` : ""}`],
    ...Object.entries(rest),
  ];
  const restless = changes(e.look, again.look);
  const said = new Map<string, State>();
  for (const [state, now] of states) {
    const own = [...changes(e.look, now.look)].filter(([k]) => !restless.has(k)).map(([, v]) => v);
    const parts = [...own];
    const inherited = new Set(parts);
    e.inside.forEach((x, i) => {
      const [y, z] = [now.inside[i], again.inside[i]];
      if (!y || !z || y.tag !== x.tag || z.tag !== x.tag) return;
      const byItself = changes(x.look, z.look);
      // What it only inherits has been said.
      const inner = [...changes(x.look, y.look)].filter(([k, v]) => !byItself.has(k) && !inherited.has(v)).map(([, v]) => v);
      inner.forEach((v) => inherited.add(v));
      if (inner.length) parts.push(`${x.tag} in it: ${inner.join(", ")}`);
    });
    const text = parts.slice(0, 10).join("; ") + (parts.length > 10 ? ` and ${parts.length - 10} more` : "");
    const none = state === "hover" && !e.mouse ? "no change seen, but this screen has no mouse and rules may ask for one" : e.more ? "no change in it or the first 200 elements inside" : "no change in it";
    const same = text && said.get(text);
    const attribute = state === "disabled" && e.byAttribute ? "; rules for the attribute [disabled] are not counted" : "";
    rows.push([state === "focus" && e.clicked ? "focus by keyboard" : state, (same ? `same as ${same}` : text || none) + attribute]);
    if (!same) said.set(text, state);
  }
  for (const state of e.now) rows.push([state, "now, so shown above"]);
  if (restless.size) rows.push(["changes by itself", [...restless.keys()].join(", ")]);
  return table([...rows, ...e.turns.map((t): [string, string] => ["transition", turn(t)]), ...e.motions.map((m): [string, string] => ["animation", motion(m)])]);
}
