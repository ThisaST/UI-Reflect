/** Reads styles through a {@link PageDriver} and answers in words. */

import { ActionError, UnresponsiveError } from "./errors.js";
import type { PageDriver, Target } from "./page-driver.js";
import { ANCESTOR, DEPTH, ELEMENT_STYLE, END_MOVES, HOLD, IS_MOVING, OWN_TEXT, PAGE_STYLE, STYLED_ELEMENT, STYLED_TEXT, type ElementStyle, type PageStyle, type State, type Used } from "./style.js";
import { elementText, made, pageText } from "./style-text.js";

interface PlatformFont {
  familyName: string;
  isCustomFont: boolean;
  glyphCount: number;
}

/** Longest wait for a transition around the element, such as a dialog that fades in. */
const MOVING_MS = 3000;

/** Chrome's own style commands work only while these are on. DOM is on for all else too, and stays so. */
async function withCss<T>(d: PageDriver, sessionId: string | undefined, work: () => Promise<T>): Promise<T> {
  try {
    await d.t.send("DOM.enable", {}, sessionId);
    await d.t.send("DOM.getDocument", { depth: 0 }, sessionId);
    await d.t.send("CSS.enable", {}, sessionId);
    return await work();
  } finally {
    // This also ends every forced state.
    await d.t.send("CSS.disable", {}, sessionId).catch(() => {});
  }
}

const nodeOf = async (d: PageDriver, objectId: string, sessionId: string | undefined): Promise<number> =>
  (await d.t.send<{ nodeId: number }>("DOM.requestNode", { objectId }, sessionId)).nodeId;

/** The font that is really on the screen, where that is not the one asked for. */
async function drawnFont(d: PageDriver, objectId: string, family: string, sessionId: string | undefined): Promise<string | undefined> {
  try {
    const { fonts } = await d.t.send<{ fonts: PlatformFont[] }>("CSS.getPlatformFontsForNode", { nodeId: await nodeOf(d, objectId, sessionId) }, sessionId);
    const main = fonts.sort((a, b) => b.glyphCount - a.glyphCount)[0];
    // A web font has loaded, and may carry any name inside.
    if (!main || main.isCustomFont) return undefined;
    if (main.familyName.startsWith(".")) return /^(-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|sans-serif)$/i.test(family) ? undefined : "drawn as the system font";
    const [asked, got] = [family, main.familyName].map((x) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")) as [string, string];
    return asked.includes(got) || got.includes(asked) ? undefined : `drawn as ${made(main.familyName)}`;
  } catch (e) {
    if (e instanceof UnresponsiveError) throw e;
    return undefined;
  }
}

/** `ids` are the elements the agent knows, by backend id. */
export async function readPage(d: PageDriver, ids: Map<number, string>): Promise<{ text: string; notes: string[] }> {
  const found = await d.evaluate<PageStyle>(`(${PAGE_STYLE})()`);
  if (!found) throw new ActionError("the styles of this page could not be read");
  const used: Used[] = [found.colors.text, found.colors.background, found.colors.border, found.colors.icon, found.gradients, found.type, found.padding, found.gap, found.margin, found.radius, found.shadow, found.buttons, found.fields, found.headings, found.turns, found.motions].flat();
  const names = new Map<number, string>();
  await Promise.all(
    [...new Set(used.filter((u) => u.n <= 2).map((u) => u.at))].map(async (at) => {
      for (let depth = 0; depth < 5; depth++) {
        const objectId = await d.handle(`(${STYLED_ELEMENT})(${at}, ${depth})`);
        if (!objectId) return;
        const { node } = await d.t.send<{ node: { backendNodeId: number } }>("DOM.describeNode", { objectId });
        const id = ids.get(node.backendNodeId);
        if (id && id !== "root") return void names.set(at, depth === 0 ? `#${id}` : `in #${id}`);
      }
    }),
  );
  const drawn = new Map<string, string>();
  await withCss(d, undefined, async () => {
    for (const { family, at } of found.faces) {
      const fonts = new Set<string | undefined>();
      for (const i of at) {
        const objectId = await d.handle(`(${STYLED_TEXT})(${i})`);
        if (objectId) fonts.add(await drawnFont(d, objectId, family, undefined));
      }
      const [font] = fonts;
      if (fonts.size === 1 && font) drawn.set(family, font);
    }
  });
  const notes = [
    ...(found.skipped ? [`the page is very long; its last ${found.skipped} elements were not looked at`] : []),
    ...(found.frames ? [`what is in ${found.frames === 1 ? "a frame" : `${found.frames} frames`} has its own styles and is left out; ask for one of its ids`] : []),
    ...(found.unread && found.motions.length ? ["a style sheet from another site cannot be read here, so what an animation does, and whether it is kept from people who want less motion, may be missing"] : []),
  ];
  return { text: pageText(found, (at) => names.get(at) ?? "", drawn), notes };
}

/** One element, and what it looks like in the states it is not in. The mouse and the focus stay where they are. */
export async function readElement(d: PageDriver, target: Target): Promise<string> {
  const { sessionId } = target.frame;
  const read = async (first = false) => (await d.call<ElementStyle>(target, ELEMENT_STYLE, [first])).value;
  // Holding still would cancel a transition that runs, and the page may be waiting for its end.
  for (const start = Date.now(); (await d.call<boolean>(target, IS_MOVING)).value; await new Promise((r) => setTimeout(r, 50))) {
    if (Date.now() - start > MOVING_MS) throw new ActionError(`${target.label} or something around it is in the middle of a long transition; ask again when that is over`);
  }
  return withCss(d, sessionId, async () => {
    // Its transitions and animations first: they are off while it is held.
    const whole = await read(true);
    const text = (await d.call(target, OWN_TEXT, [], false)).objectId;
    const drawn = text ? await drawnFont(d, text, whole.family, sessionId) : undefined;
    const nodes: number[] = [];
    const force = (own: string[], around: string[]) =>
      Promise.all(nodes.map((nodeId, i) => d.t.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: i ? around : own }, sessionId)));
    const rest = async () => {
      await force([], []);
      await d.call(target, END_MOVES);
    };
    let hung = false;
    await d.call(target, HOLD, [true]);
    try {
      const base: ElementStyle = { ...whole, look: (await read()).look };
      // The pointer is on everything around an element too, and so is focus within.
      const depth = Math.min((await d.call<number>(target, DEPTH)).value, 60);
      for (let i = 0; i < depth; i++) {
        const { objectId } = await d.call(target, ANCESTOR, [i], false);
        if (objectId) nodes.push(await nodeOf(d, objectId, sessionId));
      }
      const { now, focusable, control } = base;
      const off = now.includes("disabled");
      const through = "mouse" in base.look;
      const wanted: [State, boolean, string[], string[]][] = [
        ["hover", !through && !now.includes("hover"), ["hover"], ["hover"]],
        ["focus", focusable && !off && (!now.includes("focus") || base.clicked), ["focus", "focus-visible", "focus-within"], ["focus-within"]],
        ["active", (focusable || control) && !off && !through && !now.includes("active"), ["hover", "active"], ["hover", "active"]],
        ["disabled", control && !off, ["disabled"], []],
      ];
      const states = new Map<State, ElementStyle>();
      for (const [state, applies, own, around] of wanted) {
        if (!applies) continue;
        await force(own, around);
        await d.call(target, END_MOVES);
        states.set(state, await read());
      }
      await rest();
      return elementText(base, states, await read(), drawn);
    } catch (e) {
      hung = e instanceof UnresponsiveError;
      throw e;
    } finally {
      // In this order, or the way back would be a transition that the page sees.
      if (!hung) {
        await rest().catch(() => {});
        await d.call(target, HOLD, [false]).catch(() => {});
      }
    }
  });
}
