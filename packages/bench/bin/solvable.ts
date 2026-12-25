/**
 * solvable — can each side of the sweep do its tasks at all? No model is called.
 *
 * A short script plays the agent: it reads only what the arm's snapshot says,
 * acts only through the arm's driver, and checks that the known answer is in the
 * last snapshot. A task that fails here on one arm only would be lost to our
 * setup, not to the format. (That is how a paid run lost two tasks.)
 *
 *   pnpm build && node --experimental-strip-types bin/solvable.ts [--per-family 2] [--only <text in id>,…]
 *
 * Families whose tasks differ in kind (widgets, todo) always run whole.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { launchBrowser } from "@ui-reflect/mcp-server";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { chromium } from "playwright-core";
import { ArmADriver, ArmBDriver, containsAnswer, type ArmDriver, type LivePage, type Task } from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const flag = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const perFamily = Number(flag("--per-family") ?? 2);
const only = flag("--only")?.split(",");
const all = JSON.parse(readFileSync(resolve(here, "../tasks/sweep-tasks.json"), "utf8")) as Task[];
const seen = new Map<string, number>();
const tasks = all.filter((t) => {
  if (only) return only.some((o) => t.id.includes(o));
  const kind = t.family === "shop-price" ? /Go to (.+?) on/.exec(t.goal)![1]! : t.family!;
  const n = (seen.get(kind) ?? 0) + 1;
  seen.set(kind, n);
  return n <= perFamily || t.family === "widgets" || t.family === "todo";
});

/** What an agent can do with a snapshot: find a line, and the handle that acts on it. */
class Player {
  page = "";
  private readonly driver: ArmDriver;
  constructor(driver: ArmDriver) {
    this.driver = driver;
  }

  private lines(): { depth: number; text: string; ref?: string }[] {
    return this.page.split("\n").map((raw) => {
      const ref = (/\[ref=(\w+)\]/.exec(raw) ?? /#([\w~]+)$/.exec(raw))?.[1];
      // Ours opens a list item with `- `, and what follows it is one step further in.
      const dashes = this.driver.arm === "A" ? /^ *((?:- )*)/.exec(raw)![1]!.length : 0;
      const depth = raw.search(/\S/) + dashes;
      const text = raw.slice(depth).replace(this.driver.arm === "A" ? /^hdg (?=[a-z]+ ")/ : /^$/, "").trim().replace(/''/g, "'").replace(/\\"/g, '"');
      return { depth, text, ...(ref ? { ref } : {}) };
    });
  }

  async look(): Promise<string> {
    return (this.page = await this.driver.perceive());
  }

  /** Arm A folds long lists. Open them one after another until `ok`. */
  async unfold(ok: () => boolean): Promise<void> {
    for (let n = 0; n < 30 && !ok(); n++) {
      const more = /#(\w+~more\d+)/.exec(this.page)?.[1];
      if (!more) return;
      await this.driver.execute({ kind: "click", target: more });
      await this.look();
    }
  }

  /** The handle for `name`: its own line, else the nearest line above that contains it. */
  private find(name: string, role: RegExp, after?: string): string | undefined {
    const ls = this.lines();
    const from = after ? ls.findIndex((l) => l.text.includes(after)) : 0;
    if (from < 0) return undefined;
    const tests = [
      (t: string) => t.includes(`"${name}"`) || t === name || t.endsWith(`: ${name}`),
      (t: string) => t.includes(`"${name}`),
      // Our snapshot clips a long name.
      (t: string) => name.length > 60 && t.includes(name.slice(0, 60)),
    ];
    for (const test of tests) {
      for (let i = from; i < ls.length; i++) {
        if (!test(ls[i]!.text)) continue;
        for (let j = i, depth = Infinity; j >= 0; j--) {
          if (ls[j]!.depth >= depth) continue;
          depth = ls[j]!.depth;
          if (ls[j]!.ref && role.test(ls[j]!.text)) return ls[j]!.ref;
        }
      }
    }
    return undefined;
  }

  async handle(name: string, role: RegExp, after?: string): Promise<string> {
    let h = this.find(name, role, after);
    if (!h) {
      await this.unfold(() => (h = this.find(name, role, after)) !== undefined);
    }
    if (!h) throw new Error(`no handle for "${name}"`);
    return h;
  }

  first(role: RegExp): string {
    const h = this.lines().find((l) => role.test(l.text) && l.ref)?.ref;
    if (!h) throw new Error(`nothing matches ${role}`);
    return h;
  }

  /** The checkbox in the same list item as `name`. */
  boxOf(name: string): string {
    const ls = this.lines();
    const at = ls.findIndex((l) => l.text === name || l.text.includes(`"${name}"`) || l.text.endsWith(`: ${name}`));
    for (let i = at; i >= 0; i--) if (CHECK.test(ls[i]!.text) && ls[i]!.ref) return ls[i]!.ref!;
    throw new Error(`no checkbox for "${name}"`);
  }

  private async do(action: Parameters<ArmDriver["execute"]>[0], wait = 800): Promise<void> {
    await this.driver.execute(action);
    await sleep(wait);
    await this.look();
  }
  click = async (name: string, role = LINK, after?: string): Promise<void> =>
    this.do({ kind: "click", target: await this.handle(name, role, after) });
  press = (target: string): Promise<void> => this.do({ kind: "click", target });
  type = (target: string, text: string): Promise<void> => this.do({ kind: "type", target, text });
  submit = (target: string): Promise<void> => this.do({ kind: "submit", target }, 1500);

  /** Dropdown: Arm A clicks the option, Arm B types its text (that is what each prompt says). */
  async choose(option: string): Promise<void> {
    if (this.driver.arm === "A") return this.click(option, /^opt/);
    return this.type(this.first(/combobox(?!.*search)/i), option);
  }
  async until(text: string): Promise<void> {
    for (let n = 0; n < 10 && !this.page.includes(text); n++) {
      await sleep(1000);
      await this.look();
    }
  }
}

const LINK = /^(lnk|itm|-? ?'?link)/;
const BUTTON = /^(btn|-? ?'?button)/;
const CHECK = /^(chk|- checkbox)/;
const FIELD = /^(inp|sel|- (textbox|searchbox|combobox))/;

async function play(t: Task, p: Player): Promise<void> {
  const quoted = [...t.goal.matchAll(/(?<!\w)'(.+?)'(?=[\s,.]|$)/g)].map((m) => m[1]!);
  const f = t.family!;
  if (f.startsWith("books-")) {
    await p.click(quoted[0]!);
    if (f === "books-page2") await p.click("next");
    else if (f !== "books-count") await p.click(/open the book '(.+)', and report/.exec(t.goal)![1]!);
  } else if (f === "gutenberg-author") await p.click(t.answer!);
  else if (f === "hockey-search") {
    await p.type(p.first(FIELD), /find the (.+) and report/.exec(t.goal)![1]!);
    await p.click("Search", BUTTON);
  } else if (f === "mdn-status") await p.click(`${/status (\d+)/.exec(t.goal)![1]} `);
  else if (f === "quotes-born" || f === "quotes-place") await p.click("(about)", LINK, / of (.+) and report/.exec(t.goal.replace("page of quotes", ""))![1]);
  else if (f === "quotes-next") await p.click("Next");
  else if (f === "quotes-tag") await p.click(quoted[0]!);
  else if (f === "shop-price") for (const s of /Go to (.+?) on/.exec(t.goal)![1]!.split(" > ")) await p.click(s);
  else if (f === "todo") {
    for (const item of /: (.+?)\. Then/.exec(t.goal)![1]!.split(", ")) {
      await p.type(p.first(FIELD), item);
      await p.submit(p.first(FIELD));
    }
    await p.press(p.boxOf(quoted[0]!));
  } else if (f.startsWith("wiki-") || f === "wikt-pos") {
    await p.type(p.first(FIELD), quoted[0]!);
    await p.submit(p.first(FIELD));
  } else if (t.id.includes("dynamic-remove")) {
    await p.click("Remove", BUTTON);
    await p.until("gone");
  } else if (t.id.includes("dynamic-enable")) {
    await p.click("Enable", BUTTON);
    await p.until("enabled!");
  } else if (t.id.includes("dynamic-loading")) {
    await p.click("Start", BUTTON);
    await p.until("Hello");
  } else if (t.id.endsWith("table-sort")) await p.click("Last Name", /./);
  else if (t.id.endsWith("form-select")) {
    await p.choose("Two");
    await p.click("Submit", BUTTON);
  } else if (t.id.endsWith("form-checkbox")) {
    await p.click("Default checkbox", CHECK);
    await p.click("Checked checkbox", CHECK);
    await p.click("Submit", BUTTON);
  } else if (t.id.endsWith("status-404")) await p.click("404");
  else if (t.id.endsWith("redirect")) await p.click("here");
  else if (t.id.endsWith("dropdown")) await p.choose("Option 2");
}

const browser = await launchBrowser();
const cdp = await connectCDP({ port: browser.port });
const pw = await chromium.connectOverCDP(`http://127.0.0.1:${browser.port}`);
const failed: string[] = [];
const side = async (arm: "A" | "B"): Promise<number> => {
  let good = 0;
  const again = new Set<string>();
  // A page that loads slowly gets a second try. What fails twice is listed.
  for (const [t, last] of tasks.flatMap((t) => [[t, false], [t, true]] as const)) {
    if (last ? !again.delete(t.id) : false) continue;
    const page = arm === "B" ? await pw.contexts()[0]!.newPage() : undefined;
    const driver: ArmDriver = page ? new ArmBDriver(page as unknown as LivePage) : new ArmADriver(cdp.transport);
    const p = new Player(driver);
    let why = "";
    try {
      p.page = await driver.start(t.startUrl);
      await play(t, p);
      if (!containsAnswer(p.page, t.answer!)) await p.unfold(() => containsAnswer(p.page, t.answer!));
      if (!containsAnswer(p.page.replace(/''/g, "'"), t.answer!)) why = `"${t.answer}" is not in the last snapshot`;
    } catch (e) {
      why = String(e instanceof Error ? e.message : e).split("\n")[0]!;
    }
    await page?.close();
    if (why && !last) again.add(t.id);
    else if (why) failed.push(`${t.id} ${arm}: ${why}`);
    else good++;
  }
  return good;
};
try {
  // One tab each, at the same time.
  const [a, b] = await Promise.all([side("A"), side("B")]);
  console.log(`${tasks.length} of ${all.length} tasks, ${new Set(tasks.map((t) => t.family)).size} families`);
  console.log(`Arm A (UI-Reflect) ${a}/${tasks.length}\nArm B (Playwright) ${b}/${tasks.length}`);
  for (const l of failed.sort()) console.log(`  ✗ ${l}`);
} finally {
  await pw.close();
  await cdp.close();
  await browser.close();
}
