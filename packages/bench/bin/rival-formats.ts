/**
 * rival-formats — our snapshot against the page text that browser-use 1.x
 * (`bu.state()`) and Stagehand 4 (`page.snapshot()`) give an agent, and
 * Playwright's ARIA snapshot. All read the same open tab. No model is called.
 *
 * Neither project is a dependency. Get them into a folder of their own first:
 *   npm install --ignore-scripts @browserbasehq/stagehand@4.5.0
 *   gh api repos/browser-use/browser-use/contents/browser_use/ax.py --jq .content | base64 -d > ax.py
 * and have `uv` for the Python side. Then, from this folder:
 *   node --experimental-strip-types bin/rival-formats.ts --stagehand <folder> --ax <ax.py> [url ...]
 *
 * `text kept` is the share of the different words a person can see on the page
 * (document.body.innerText) that also occur in the format. A format can be short
 * because it says things briefly or because it leaves things out.
 */

import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { ReflectSession } from "@ui-reflect/mcp-server";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { measureTokens } from "@ui-reflect/schema";
import { chromium } from "playwright-core";
import { median, openLists, pctReduction } from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name: string): string | undefined => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : undefined);
const stagehandDir = flag("--stagehand");
const axPath = flag("--ax");
const outPath = resolve(flag("--out") ?? join(here, "../report/rival-formats.md"));
if (!stagehandDir || !axPath) throw new Error("--stagehand <folder> and --ax <ax.py> are needed, see the top of this file");

/** The pages of the token table. */
const urls = args.length ? args : [...readFileSync(join(here, "../report/token-comparison.csv"), "utf8").matchAll(/^(https?:[^,]+)/gm)].map((m) => m[1]!);

const FORMATS = ["aria", "served", "open", "whole", "buDefault", "buFull", "stagehand"] as const;
type Format = (typeof FORMATS)[number];
interface Row { url: string; tokens: Record<Format, number>; kept: Record<Format, number>; error?: string }

const words = (s: string): Set<string> => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []);
const kept = (visible: Set<string>, text: string): number => {
  const have = words(text);
  return visible.size ? ([...visible].filter((w) => have.has(w)).length / visible.size) * 100 : 100;
};

const { localBrowser, Stagehand } = (await import(pathToFileURL(join(resolve(stagehandDir), "node_modules/@browserbasehq/stagehand/dist/index.mjs")).href)) as any;
const browser = await localBrowser.launch({ headless: true, args: ["--window-size=1280,900"], viewport: { width: 1280, height: 900 } });
const rows: Row[] = [];
try {
  const stagehand = await Stagehand.create({ browser });
  const port = Number(new URL(browser.cdpUrl).port);
  const pw = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const [page] = await browser.context.pages();
  for (const url of urls) {
    const text = {} as Record<Format, string>;
    let visible = new Set<string>();
    let error: string | undefined;
    try {
      await page.goto(url);
      await sleep(2000); // late scripts, for all formats alike
      const tabs = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[];
      const now = await page.url();
      const tab = tabs.find((t) => t.type === "page" && t.url === now);
      const pwPage = pw.contexts().flatMap((c) => c.pages()).find((p) => p.url() === now);
      if (!tab || !pwPage) throw new Error("tab not found");
      visible = words(await pwPage.evaluate(() => document.body.innerText));
      if (visible.size < 5) throw new Error("the page has no text");
      text.stagehand = (await page.snapshot()).formattedTree;
      const { stdout } = await promisify(execFile)("uv", ["run", "--no-project", "--with", "websockets", join(here, "rival_browser_use.py"), resolve(axPath), tab.webSocketDebuggerUrl, "3000", "100000000"], { maxBuffer: 1e9, timeout: 60_000 });
      const bu = JSON.parse(stdout) as Record<string, string>;
      text.buDefault = bu["3000"]!;
      text.buFull = bu["100000000"]!;
      text.aria = await pwPage.locator("body").ariaSnapshot();
      const cdp = await connectCDP({ host: "127.0.0.1", port, target: tab.webSocketDebuggerUrl });
      const session = new ReflectSession(cdp.transport);
      text.served = (await session.snapshot({})).ir;
      text.open = await openLists(session);
      await cdp.close();
      text.whole = (await promisify(execFile)(process.execPath, ["--experimental-strip-types", "--no-warnings", join(here, "whole-text.ts"), String(port), tab.webSocketDebuggerUrl], { maxBuffer: 1e9, timeout: 60_000 })).stdout;
      if ((await page.url()) !== now) throw new Error("the page moved while it was read");
    } catch (e) {
      error = (e as Error).message.split("\n")[0]!;
    }
    const of = <T,>(f: (s: string) => T): Record<Format, T> => Object.fromEntries(FORMATS.map((k) => [k, f(text[k] ?? "")])) as Record<Format, T>;
    rows.push({ url, tokens: of((s) => measureTokens(s, "o200k_base")), kept: of((s) => kept(visible, s)), ...(error ? { error } : {}) });
    const r = rows.at(-1)!;
    console.log(url.replace(/^https?:\/\//, "").slice(0, 42).padEnd(42), ...FORMATS.map((f) => `${r.tokens[f]} (${r.kept[f].toFixed(0)}%)`.padStart(14)), error ? `ERROR ${error}` : "");
  }
  await pw.close();
  await stagehand.close();
} finally {
  await browser.close();
}

const good = rows.filter((r) => !r.error);
const n = (x: number): string => x.toLocaleString("en-US");
const cell = (r: Row, f: Format): string => `${n(r.tokens[f])} (${r.kept[f].toFixed(0)}%)`;
const med = (ours: Format, theirs: Format): string => `${median(good.map((r) => pctReduction(r.tokens[theirs], r.tokens[ours]))).toFixed(1)}%`;
const smaller = (ours: Format, theirs: Format): string => `${good.filter((r) => r.tokens[ours] < r.tokens[theirs]).length} of ${good.length}`;
const keptMed = (f: Format): string => `${median(good.map((r) => r.kept[f])).toFixed(0)}%`;
const NAMES: Record<Format, string> = { aria: "Playwright ARIA snapshot", served: "UI-Reflect, as served", open: "UI-Reflect, lists open", whole: "UI-Reflect, lists open and nothing clipped", buDefault: "browser-use `bu.state()`", buFull: "browser-use, nothing cut", stagehand: "Stagehand `page.snapshot()`" };
const versions = { stagehand: JSON.parse(readFileSync(join(resolve(stagehandDir), "node_modules/@browserbasehq/stagehand/package.json"), "utf8")).version as string };

const md = [
  "# Our snapshot against browser-use's and Stagehand's own page text",
  "",
  `Made by \`bin/rival-formats.ts\` on ${new Date().toISOString().slice(0, 10)}. ${good.length} of ${rows.length} live pages, tokens counted with o200k. No model was called.`,
  `browser-use: \`browser_use/ax.py\` from its main branch that day, unchanged. Stagehand ${versions.stagehand}.`,
  "",
  "- All formats read the same open tab of one headless Chrome, 1280 × 900, within seconds.",
  "- In brackets: how many of the different words visible on the page also occur in the text. It says nothing about structure, states or handles.",
  "- `bu.state()` cuts the page to 3,000 characters unless told otherwise; the agent then reads on with a larger limit or its own script.",
  "- UI-Reflect \"as served\" folds long lists to one line that can be opened; \"lists open\" has every item. Both clip a text after 200 characters; \"nothing clipped\" does not, which no setting offers today.",
  ...rows.filter((r) => r.error).map((r) => `- Not counted: ${r.url} (${r.error})`),
  "",
  "## Our saving, median over the pages",
  "",
  "| Against | As served | Smaller on | Lists open | Smaller on | Nothing clipped | Smaller on | Their text kept |",
  "|---|---:|---:|---:|---:|---:|---:|---:|",
  ...(["stagehand", "buFull", "buDefault", "aria"] as const).map((f) => `| ${NAMES[f]} | ${med("served", f)} | ${smaller("served", f)} | ${med("open", f)} | ${smaller("open", f)} | ${med("whole", f)} | ${smaller("whole", f)} | ${keptMed(f)} |`),
  "",
  `Ours keeps ${keptMed("served")} of the words as served and ${keptMed("open")} with lists open and ${keptMed("whole")} with nothing clipped. A minus means that ours is longer.`,
  "",
  "## Per page: tokens (words kept)",
  "",
  `| Page | ${FORMATS.map((f) => NAMES[f]).join(" | ")} |`,
  `|---|${FORMATS.map(() => "---:").join("|")}|`,
  ...good.map((r) => `| ${r.url.replace(/^https?:\/\//, "").replace(/\/$/, "")} | ${FORMATS.map((f) => cell(r, f)).join(" | ")} |`),
  "",
].join("\n");
writeFileSync(outPath, md);
console.log("\n" + md.split("## Per page")[0]);
