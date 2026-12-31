import { ActionError } from "./errors.js";

/** key → [windowsVirtualKeyCode, code, text]. */
const NAMED: Record<string, [number, string?, string?]> = {
  Enter: [13, "Enter", "\r"],
  Tab: [9],
  Escape: [27],
  Backspace: [8],
  Delete: [46],
  Insert: [45],
  ArrowLeft: [37],
  ArrowUp: [38],
  ArrowRight: [39],
  ArrowDown: [40],
  Home: [36],
  End: [35],
  PageUp: [33],
  PageDown: [34],
  " ": [32, "Space", " "],
};
for (let i = 1; i <= 12; i++) NAMED[`F${i}`] = [111 + i];

const ALIASES: Record<string, string> = {
  esc: "Escape", return: "Enter", space: " ", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", del: "Delete",
};
const MODIFIERS: Record<string, number> = { alt: 1, option: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, shift: 8 };
/** On macOS these chords are menu commands, which the page never sees as keys. */
const MAC_COMMANDS: Record<string, string> = { a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo" };

/** Turn `Control+Shift+K` into the two CDP key events that press it. */
export function parseKeys(keys: string, mac = process.platform === "darwin"): { down: Record<string, unknown>; up: Record<string, unknown> } {
  const parts = keys === "+" ? ["+"] : keys.split("+");
  if (parts.length > 1 && parts.at(-1) === "") parts.splice(-2, 2, "+"); // "Control++"
  let modifiers = 0;
  for (const m of parts.slice(0, -1)) {
    const name = m.trim().toLowerCase();
    // `Mod` is the platform's main shortcut key, as in "Mod+a".
    const bit = name === "mod" ? (mac ? 4 : 2) : MODIFIERS[name];
    if (!bit) throw new ActionError("unknown modifier key; use Alt, Control, Meta, Shift or Mod");
    modifiers |= bit;
  }
  const raw = parts.at(-1)!;
  const last = raw === " " ? raw : raw.trim();
  const name = ALIASES[last.toLowerCase()] ?? Object.keys(NAMED).find((k) => k.toLowerCase() === last.toLowerCase());
  let event: Record<string, unknown>;
  let text: string | undefined;
  if (name) {
    const [vk, code, t] = NAMED[name]!;
    text = t;
    // No nativeVirtualKeyCode: with one, Chrome passes a key the page leaves
    // unused on to its own menus, and on macOS a plain Escape opens "About Chrome".
    event = { key: name, code: code ?? name, windowsVirtualKeyCode: vk };
  } else if ([...last].length === 1) {
    const ch = modifiers & 8 ? last.toUpperCase() : last;
    const upper = ch.toUpperCase();
    const vk = /[A-Z0-9]/.test(upper) ? upper.charCodeAt(0) : 0;
    text = ch;
    event = { key: ch, code: /[A-Z]/.test(upper) ? `Key${upper}` : /[0-9]/.test(ch) ? `Digit${ch}` : "", windowsVirtualKeyCode: vk };
  } else {
    throw new ActionError("unknown key; use one character or a name such as Enter, Tab, Escape, Space, ArrowDown, Home, PageDown or F2, optionally with modifiers (Mod+a is Cmd+A on a Mac, Ctrl+A elsewhere)");
  }
  if (modifiers & ~8) text = undefined; // a shortcut types nothing
  const command = mac && modifiers === 4 ? MAC_COMMANDS[last.toLowerCase()] : undefined;
  event.modifiers = modifiers;
  return {
    down: { type: text === undefined ? "rawKeyDown" : "keyDown", ...event, ...(text !== undefined ? { text } : {}), ...(command ? { commands: [command] } : {}) },
    up: { type: "keyUp", ...event },
  };
}
