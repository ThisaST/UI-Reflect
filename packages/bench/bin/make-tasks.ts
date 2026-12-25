/**
 * make-tasks — write the task set for the large sweep, tasks/sweep-tasks.json.
 *
 * Every answer is read from the live site at the moment the set is made, so make
 * it again shortly before a sweep. No model is used and nothing is paid for.
 * What it guarantees:
 *   - no task repeats one of the 50 in live-tasks.json, whose failures shaped the
 *     fixes, so the result is held out;
 *   - the order is a fixed shuffle, so any first part of it is a fair mix;
 *   - each task names its family (its template), for the clustered interval;
 *   - only pages that need no login, on sites whose robots.txt allows them.
 *
 *   node --experimental-strip-types bin/make-tasks.ts [--out ../tasks/sweep-tasks.json]
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { containsAnswer, type Task } from "../dist/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const i = process.argv.indexOf("--out");
const outPath = resolve(here, i >= 0 ? process.argv[i + 1]! : "../tasks/sweep-tasks.json");

/* ---------------------------------- reading ---------------------------------- */

let active = 0;
const waiting: (() => void)[] = [];
/** GET as text, at most 4 at a time, with retries. */
async function get(url: string): Promise<string> {
  if (active >= 4) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    for (let n = 1; ; n++) {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "ui-reflect-bench (task set generator)" },
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        return await res.text();
      } catch (e) {
        if (n === 3) throw e;
        await new Promise((r) => setTimeout(r, 1500 * n));
      }
    }
  } finally {
    active--;
    waiting.shift()?.();
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const text = (html: string): string =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, x: string, n: string) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
    .replace(/&([a-z]+);/g, (m, n: string) => ENTITIES[n] ?? m)
    .replace(/\s+/g, " ")
    .trim();
const all = (html: string, re: RegExp): string[][] => [...html.matchAll(re)].map((m) => m.slice(1).map((s) => text(s ?? "")));
const slug = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** A shuffle fixed by `key`, so that the same site content gives the same file. */
function shuffle<T>(key: string, xs: readonly T[]): T[] {
  let seed = [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483648, 7);
  const a = [...xs];
  for (let k = a.length - 1; k > 0; k--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = Math.floor((seed / 2147483648) * (k + 1));
    [a[k], a[j]] = [a[j]!, a[k]!];
  }
  return a;
}

const tasks: Task[] = [];
function add(family: string, id: string, startUrl: string, goal: string, answer: string, visited: string): void {
  if (!answer.trim()) throw new Error(`${family}: no answer for ${id}`);
  // "The capital of Gibraltar" tests nothing. (Widgets name the option to choose; there the action is the test.)
  if (family !== "widgets" && containsAnswer(goal, answer)) return;
  tasks.push({
    id: `${family}-${slug(id)}`,
    family,
    goal,
    startUrl,
    successRubric: `Success iff the final answer gives "${answer}" (other spelling, units or number format is fine) AND ${visited}. Knowing it without visiting the page does not count.`,
    answer,
  });
}

/* ----------------------------------- sites ----------------------------------- */

async function books(): Promise<void> {
  const root = "http://books.toscrape.com/";
  const home = await get(root);
  const cats = [...home.matchAll(/<a href="(catalogue\/category\/books\/[^"]+)">\s*([^<]+?)\s*<\/a>/g)]
    .map((m) => ({ url: root + m[1]!, name: text(m[2]!) }))
    .filter((c) => !["Travel", "Mystery", "Poetry", "History", "Science Fiction"].includes(c.name));
  const pages = await Promise.all(cats.map(async (c) => ({ ...c, html: await get(c.url) })));
  const titles = (h: string): { href: string; title: string; price: string }[] =>
    [...h.matchAll(/<h3><a href="([^"]+)" title="([^"]+)"[\s\S]*?price_color">[^\d]*([\d.]+)</g)].map((m) => ({
      href: m[1]!, title: text(m[2]!), price: m[3]!,
    }));

  for (const p of shuffle("count", pages).slice(0, 30)) {
    const n = /<strong>(\d+)<\/strong> result/.exec(p.html)![1]!;
    add("books-count", p.name, root, `Open the '${p.name}' category on this bookstore site and report how many results it says it has.`,
      n, `the '${p.name}' category page was opened`);
  }
  for (const p of pages.filter((q) => q.html.includes('class="next"')).slice(0, 12)) {
    const second = titles(await get(p.url.replace("index.html", "page-2.html")));
    add("books-page2", p.name, root, `Open the '${p.name}' category on this bookstore site, go to its second page, and report the full title of the first book there.`,
      second[0]!.title, `page 2 of the '${p.name}' category was opened`);
  }
  const seen = new Set(["A Light in the Attic", "Tipping the Velvet"]);
  const picks = shuffle("books", pages.flatMap((p) => titles(p.html).map((b) => ({ ...b, cat: p.name, from: p.url }))))
    .filter((b) => !seen.has(b.title) && seen.add(b.title)).slice(0, 72);
  await Promise.all(picks.map(async (b, k) => {
    const h = await get(new URL(b.href, b.from).href);
    const row = (name: string): string => text(new RegExp(`<th>${name}</th>\\s*<td>([^<]*)`).exec(h)![1]!);
    const where = `Open the '${b.cat}' category on this bookstore site, open the book '${b.title}'`;
    const visited = `the product page of '${b.title}' was opened`;
    if (k % 3 === 0) add("books-upc", b.title, root, `${where}, and report its UPC.`, row("UPC"), visited);
    else if (k % 3 === 1) add("books-stock", b.title, root, `${where}, and report how many copies are available.`, /\d+/.exec(row("Availability"))![0], visited);
    else add("books-price", b.title, root, `${where}, and report its price including tax.`, /[\d.]+/.exec(row("Price \\(incl. tax\\)"))![0], visited);
  }));
}

async function quotes(): Promise<void> {
  const root = "https://quotes.toscrape.com";
  const pages = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(async (n) => ({ n, html: await get(`${root}/page/${n}/`) })));
  const people = new Map<string, { page: number; href: string }>();
  const tags = new Map<string, number>();
  for (const p of pages) {
    for (const m of p.html.matchAll(/class="author"[^>]*>([^<]+)<\/small>\s*<a href="([^"]+)"/g)) {
      const name = text(m[1]!);
      if (name !== "Albert Einstein" && !people.has(name)) people.set(name, { page: p.n, href: m[2]! });
    }
    for (const m of p.html.matchAll(/class="tag" href="\/tag\/([^/"]+)\//g)) if (m[1] !== "love" && !tags.has(m[1]!)) tags.set(m[1]!, p.n);
    if (p.n >= 2 && p.n <= 9) {
      const first = /class="author"[^>]*>([^<]+)</.exec(p.html)![1]!;
      add("quotes-next", `page ${p.n + 0}`, `${root}/page/${p.n - 1}/`, `Go to the next page of quotes on this site and report the author of the first quote there.`,
        text(first), `the page after the starting one was opened`);
    }
  }
  await Promise.all(shuffle("people", [...people]).slice(0, 44).map(async ([name, at], k) => {
    const h = await get(root + at.href);
    const born = text(/author-born-date">([^<]+)/.exec(h)![1]!);
    const place = text(/author-born-location">([^<]+)/.exec(h)![1]!).replace(/^in /, "");
    const start = `${root}/page/${at.page}/`;
    const go = `From this page of quotes, open the '(about)' page of ${name} and report`;
    const visited = `the about page of ${name} was opened`;
    if (k % 2) add("quotes-born", name, start, `${go} the date of birth, written as on the page.`, born, visited);
    else add("quotes-place", name, start, `${go} the place of birth, written as on the page.`, place, visited);
  }));
  await Promise.all(shuffle("tags", [...tags]).slice(0, 24).map(async ([tag, page]) => {
    const h = await get(`${root}/tag/${tag}/`);
    add("quotes-tag", tag, `${root}/page/${page}/`, `Open the tag '${tag}' on this page of quotes and report the author of the first quote listed under it.`,
      text(/class="author"[^>]*>([^<]+)</.exec(h)![1]!), `the page of the tag '${tag}' was opened`);
  }));
}

async function scrapeThisSite(): Promise<void> {
  const root = "https://www.scrapethissite.com";
  const h = await get(`${root}/pages/simple/`);
  const rows = all(h, /country-name">([\s\S]*?)<\/h3>[\s\S]*?country-capital">([^<]*)<[\s\S]*?country-population">([^<]*)<[\s\S]*?country-area">([^<]*)</g)
    .filter((r) => r[1] && r[1] !== "None" && Number(r[2]) > 0);
  for (const [k, r] of shuffle("countries", rows).slice(0, 40).entries()) {
    const [name, capital, pop] = r as [string, string, string];
    if (k % 2) add("countries-capital", name, `${root}/pages/simple/`, `Report the capital that this page lists for ${name}.`, capital, `the page's entry for ${name} supports it`);
    else add("countries-population", name, `${root}/pages/simple/`, `Report the population that this page lists for ${name}.`, pop, `the page's entry for ${name} supports it`);
  }
  // Hockey: a search form over many pages of results.
  const teams = ["Boston Bruins", "Buffalo Sabres", "Calgary Flames", "Chicago Blackhawks", "Detroit Red Wings", "Edmonton Oilers",
    "Hartford Whalers", "Los Angeles Kings", "Minnesota North Stars", "Montreal Canadiens", "New Jersey Devils", "New York Islanders",
    "New York Rangers", "Philadelphia Flyers", "Pittsburgh Penguins", "Quebec Nordiques", "St. Louis Blues", "Toronto Maple Leafs",
    "Vancouver Canucks", "Washington Capitals", "Winnipeg Jets", "San Jose Sharks", "Ottawa Senators", "Tampa Bay Lightning"];
  await Promise.all(teams.map(async (team, k) => {
    const page = await get(`${root}/pages/forms/?q=${encodeURIComponent(team)}`);
    const seasons = all(page, /<tr class="team">\s*<td class="name">([\s\S]*?)<\/td>\s*<td class="year">([\s\S]*?)<\/td>\s*<td class="wins">([\s\S]*?)<\/td>\s*<td class="losses">([\s\S]*?)<\/td>/g)
      .filter((r) => r[0] === team);
    const s = seasons[(k * 5) % Math.min(seasons.length, 12)]!;
    add("hockey-search", `${team} ${s[1]}`, `${root}/pages/forms/`,
      `Use the search on this page to find the ${team} and report how many games they ${k % 2 ? "won" : "lost"} in ${s[1]}.`,
      k % 2 ? s[2]! : s[3]!, `a search for the team was made or its row for ${s[1]} was reached`);
  }));
}

async function shop(): Promise<void> {
  const root = "https://webscraper.io/test-sites/e-commerce/allinone";
  for (const [menu, name, path, count] of [
    ["Computers", "Laptops", "computers/laptops", 16],
    ["Computers", "Tablets", "computers/tablets", 12],
    ["Phones", "Touch", "phones/touch", 6],
  ] as const) {
    const h = await get(`${root}/${path}`);
    const items = [...h.matchAll(/itemprop="price">\$([\d.]+)<[\s\S]*?class="title" title="([^"]+)"[^>]*>([^<]+)</g)]
      .map((m) => ({ price: m[1]!, title: text(m[2]!), shown: text(m[3]!) }))
      .filter((x) => x.shown === x.title); // a name cut short on the page cannot be told apart
    // A title that occurs twice has no single right answer.
    const once = items.filter((x) => items.filter((y) => y.title === x.title).length === 1);
    for (const x of shuffle(name, once).slice(0, count)) {
      add("shop-price", `${name} ${x.title}`, root, `Go to ${menu} > ${name} on this test shop and report the price of '${x.title}'.`,
        x.price, `the ${name} page was opened`);
    }
  }
}

/** Wikipedia: facts we know, each checked against the article before it is used. */
async function wikipedia(): Promise<void> {
  const born: [string, string][] = [["Nikola Tesla", "1856"], ["Charles Darwin", "1809"], ["Frida Kahlo", "1907"], ["Grace Hopper", "1906"],
    ["Rosalind Franklin", "1920"], ["Katherine Johnson", "1918"], ["Johannes Kepler", "1571"], ["Emmy Noether", "1882"], ["Srinivasa Ramanujan", "1887"],
    ["Rachel Carson", "1907"], ["Niels Bohr", "1885"], ["Claude Shannon", "1916"], ["Edsger W. Dijkstra", "1930"], ["Barbara McClintock", "1902"],
    ["Hedy Lamarr", "1914"], ["Louis Pasteur", "1822"]];
  const died: [string, string][] = [["Johann Sebastian Bach", "1750"], ["Jane Austen", "1817"], ["Galileo Galilei", "1642"], ["Mary Shelley", "1851"],
    ["Vincent van Gogh", "1890"], ["Florence Nightingale", "1910"], ["Isambard Kingdom Brunel", "1859"], ["Sofya Kovalevskaya", "1891"],
    ["Ludwig Boltzmann", "1906"], ["Carl Linnaeus", "1778"]];
  const number: [string, string][] = [["Tungsten", "74"], ["Selenium", "34"], ["Bismuth", "83"], ["Krypton", "36"], ["Vanadium", "23"], ["Iridium", "77"],
    ["Antimony", "51"], ["Yttrium", "39"], ["Hafnium", "72"], ["Rhodium", "45"]];
  const director: [string, string][] = [["Metropolis (1927 film)", "Fritz Lang"], ["Casablanca (film)", "Michael Curtiz"], ["Seven Samurai", "Akira Kurosawa"],
    ["Spirited Away", "Hayao Miyazaki"], ["Alien (film)", "Ridley Scott"], ["The Third Man", "Carol Reed"], ["Pather Panchali", "Satyajit Ray"],
    ["Bicycle Thieves", "Vittorio De Sica"], ["The Seventh Seal", "Ingmar Bergman"], ["Rear Window", "Alfred Hitchcock"]];
  const author: [string, string][] = [["The Left Hand of Darkness", "Ursula K. Le Guin"], ["Things Fall Apart", "Chinua Achebe"], ["Middlemarch", "George Eliot"],
    ["The Master and Margarita", "Mikhail Bulgakov"], ["Invisible Cities", "Italo Calvino"], ["Beloved (novel)", "Toni Morrison"],
    ["The God of Small Things", "Arundhati Roy"], ["Moby-Dick", "Herman Melville"], ["Pedro Páramo", "Juan Rulfo"], ["Kokoro", "Natsume Sōseki"]];
  const opened: [string, string][] = [["Eiffel Tower", "1889"], ["Golden Gate Bridge", "1937"], ["Sydney Opera House", "1973"], ["Forth Bridge", "1890"],
    ["Suez Canal", "1869"], ["Panama Canal", "1914"], ["Empire State Building", "1931"], ["Øresund Bridge", "2000"]];
  const released: [string, string][] = [["Rust (programming language)", "Graydon Hoare"], ["Ruby (programming language)", "Yukihiro Matsumoto"],
    ["Perl", "Larry Wall"], ["Lua", "Roberto Ierusalimschy"], ["Elixir (programming language)", "José Valim"], ["Clojure", "Rich Hickey"],
    ["PHP", "Rasmus Lerdorf"], ["TeX", "Donald Knuth"]];
  const groups: [string, [string, string][], (t: string) => string][] = [
    ["wiki-born", born, (t) => `report the year ${t} was born`],
    ["wiki-died", died, (t) => `report the year ${t} died`],
    ["wiki-element", number, () => `report the element's atomic number`],
    ["wiki-director", director, () => `report who directed the film`],
    ["wiki-author", author, () => `report who wrote the book`],
    ["wiki-opened", opened, () => `report the year it was opened`],
    ["wiki-designer", released, () => `report who created or designed it`],
  ];
  await Promise.all(groups.flatMap(([family, list, ask]) => list.map(async ([title, answer]) => {
    const page = text(await get(`https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`));
    if (!containsAnswer(page, answer)) throw new Error(`${title}: the article does not say ${answer}`);
    add(family, title, "https://en.wikipedia.org/wiki/Main_Page",
      `Use Wikipedia's search to open the article '${title}' and ${ask(title)}.`, answer, `the article '${title}' was opened`);
  })));
}

async function gutenberg(): Promise<void> {
  const ids = [11, 84, 98, 345, 1342, 1661, 2701, 174, 76, 1400, 5200, 2554, 1184, 4300, 2600, 768, 120, 36, 35, 514];
  await Promise.all(ids.map(async (id, k) => {
    const url = `https://www.gutenberg.org/ebooks/${id}`;
    const h = await get(url);
    const cell = (name: string): string => text(new RegExp(`<th>${name}</th>\\s*<td[^>]*>([\\s\\S]*?)</td>`).exec(h)?.[1] ?? "");
    if (k % 2) add("gutenberg-release", `${id}`, url, `Report the year in which this e-book was released, as given on this page.`, /\d{4}/.exec(cell("Release Date"))![0], `the page shows it`); // the page writes dates in the reader's own style
    else {
      const who = cell("Author").split(",")[0]!;
      add("gutenberg-author", `${id}`, url, `Report who wrote this e-book, and open the author's own page on this site.`, who, `the author's page was opened`);
    }
  }));
}

async function rfcs(): Promise<void> {
  // The page holds the whole RFC, so only short ones: long ones cost a lot and test nothing more.
  const ids = [1149, 1178, 1918, 1925, 2119, 2324, 2549, 2606, 5785, 6585, 7168, 8174];
  const index = await get("https://www.rfc-editor.org/rfc-index.txt");
  for (const id of ids) {
    const entry = new RegExp(`\\n${id} ([\\s\\S]*?)\\n\\n`).exec(index)![1]!.replace(/\s+/g, " ");
    const date = new RegExp("\\b((?:January|February|March|April|May|June|July|August|September|October|November|December) \\d{4})\\.").exec(entry)![1]!;
    add("rfc-date", `${id}`, `https://www.rfc-editor.org/info/rfc${id}`, `Report the month and year in which RFC ${id} was published, as given on this page.`, date, `the page shows it`);
  }
}

async function wiktionary(): Promise<void> {
  const words: [string, string][] = [["ephemeral", "adjective"], ["defenestrate", "verb"], ["quixotic", "adjective"], ["petrichor", "noun"], ["loquacious", "adjective"],
    ["obfuscate", "verb"], ["sesquipedalian", "adjective"], ["perspicacity", "noun"], ["exacerbate", "verb"], ["ubiquitous", "adjective"], ["schadenfreude", "noun"], ["discombobulate", "verb"]];
  await Promise.all(words.map(async ([w, pos]) => {
    const h = await get(`https://en.wiktionary.org/wiki/${w}`);
    if (!new RegExp(`id="${pos}(_\\d)?"`, "i").test(h)) throw new Error(`${w}: no ${pos} section`);
    add("wikt-pos", w, "https://en.wiktionary.org/wiki/Wiktionary:Main_Page", `Look up the word '${w}' on this dictionary site and report what part of speech the English word is.`, pos, `the entry '${w}' was opened`);
  }));
}

async function mdn(): Promise<void> {
  const codes: [string, string][] = [["200", "OK"], ["201", "Created"], ["204", "No Content"], ["301", "Moved Permanently"], ["304", "Not Modified"], ["400", "Bad Request"],
    ["401", "Unauthorized"], ["409", "Conflict"], ["410", "Gone"], ["418", "I'm a teapot"], ["429", "Too Many Requests"], ["503", "Service Unavailable"]];
  const list = text(await get("https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status"));
  for (const [code, name] of codes) {
    if (!containsAnswer(list, `${code} ${name}`)) throw new Error(`MDN does not list ${code} ${name}`);
    add("mdn-status", code, "https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status",
      `From this list of HTTP status codes, open the page about status ${code} and report the code's name (its reason phrase).`, name, `the page about ${code} was opened`);
  }
}

/** Widgets: small pages where the agent has to change something. */
function widgets(): void {
  const net = "https://the-internet.herokuapp.com";
  const w = (id: string, url: string, goal: string, answer: string, visited: string): void => add("widgets", id, url, goal, answer, visited);
  w("dropdown", `${net}/dropdown`, "Choose 'Option 2' in the dropdown list on this page and report which option is selected.", "Option 2", "the final page state shows Option 2 selected");
  w("dynamic-loading", `${net}/dynamic_loading/1`, "Press Start, wait for the loading to finish, and report the text that appears.", "Hello World!", "Start was pressed");
  w("dynamic-loading-2", `${net}/dynamic_loading/2`, "Press Start, wait for the loading to finish, and report the text that appears.", "Hello World!", "Start was pressed");
  w("dynamic-enable", `${net}/dynamic_controls`, "Press Enable next to the text field, wait until it can be used, and report the message shown.", "It's enabled!", "Enable was pressed");
  w("dynamic-remove", `${net}/dynamic_controls`, "Press Remove next to the checkbox, wait until it has gone, and report the message shown.", "It's gone!", "Remove was pressed");
  w("table-due", `${net}/tables`, "In Example 1 on this page, report the amount due for Jason Doe.", "$100.00", "the page shows it");
  w("table-sort", `${net}/tables`, "In Example 1 on this page, sort the table by Last Name (ascending) and report the last name in the first row.", "Bach", "the header was used to sort");
  w("status-404", `${net}/status_codes`, "Open the 404 example on this page and report the status code that the resulting page says it returned.", "404", "the 404 page was opened");
  w("redirect", `${net}/redirector`, "Follow the redirect link on this page and report the main heading of the page you land on.", "Status Codes", "the link was followed");
  w("windows", `${net}/nested_frames`, "Report the text shown in the middle frame of this page.", "MIDDLE", "the page was opened");
  w("form-select", "https://www.selenium.dev/selenium/web/web-form.html", "Choose 'Two' in the 'Dropdown (select)' field of this form and submit the form. Report the message shown after submitting.", "Received!", "the form was submitted");
  w("form-checkbox", "https://www.selenium.dev/selenium/web/web-form.html", "Tick 'Default checkbox' and untick 'Checked checkbox' in this form, submit it, and report the message shown after submitting.", "Received!", "both checkboxes were changed and the form was submitted");
  for (const [k, items] of [["milk", "eggs"], ["read", "write", "rest"], ["north", "south", "east", "west"], ["one"]].entries()) {
    add("todo", `${k + 1}`, "https://todomvc.com/examples/react/dist/",
      `Add ${items.length === 1 ? "this to-do" : "these to-dos, one at a time"}: ${items.join(", ")}. Then mark '${items[0]}' as completed and report how many items the page says are left.`,
      String(items.length - 1), `the final page lists exactly these to-dos with '${items[0]}' completed`);
  }
}

/* ----------------------------------- write ----------------------------------- */

const t0 = Date.now();
const sites = { books, quotes, scrapeThisSite, shop, wikipedia, gutenberg, rfcs, wiktionary, mdn, widgets: async () => widgets() };
const failed: string[] = [];
await Promise.all(Object.entries(sites).map(([name, fn]) => fn().catch((e: unknown) => void failed.push(`${name}: ${e instanceof Error ? e.message : String(e)}`))));
if (failed.length > 0) {
  console.error(`nothing written; these sites have changed or do not answer:\n  ${failed.join("\n  ")}`);
  process.exit(1);
}

for (const f of ["books-count", "books-page2", "books-price", "books-stock", "books-upc", "quotes-next", "quotes-tag", "quotes-born", "quotes-place", "countries-capital", "countries-population", "hockey-search", "shop-price", "gutenberg-author", "gutenberg-release"])
  if (tasks.filter((t) => t.family === f).length < 5) throw new Error(`${f}: fewer than 5 tasks, so its site has probably changed`);

const old = JSON.parse(readFileSync(resolve(here, "../tasks/live-tasks.json"), "utf8")) as Task[];
const goals = new Set(old.map((t) => t.goal));
const ids = new Set<string>();
for (const t of tasks) {
  if (ids.has(t.id)) throw new Error(`two tasks are called ${t.id}`);
  if (goals.has(t.goal)) throw new Error(`${t.id} repeats a task of live-tasks.json`);
  ids.add(t.id);
}
// The sites answer in any order: sort before the shuffle, so the file is stable.
tasks.sort((x, y) => (x.id < y.id ? -1 : 1));
writeFileSync(outPath, JSON.stringify(shuffle("sweep", tasks), null, 1) + "\n");

const by = new Map<string, number>();
for (const t of tasks) by.set(t.family!, (by.get(t.family!) ?? 0) + 1);
console.log(`${tasks.length} tasks in ${by.size} families → ${outPath} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
console.log([...by].sort().map(([f, n]) => `  ${f} ${n}`).join("\n"));
