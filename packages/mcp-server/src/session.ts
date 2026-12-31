/**
 * ReflectSession — the stateful bridge between the MCP tools and a browser.
 * Owns the snapshot store, element resolution, tabs and navigation tracking.
 *
 * It is given either one page's CDPTransport (tests, benchmarks, embedding) or
 * a BrowserSource that hands out a whole browser and can start a new one when
 * the old one dies (the CLI).
 *
 * SECURITY: every result that carries page content is wrapped in
 * `{ trust: "untrusted-page-content", ... }`. Page content NEVER appears in tool
 * descriptions or thrown error messages — those are trusted context.
 */

import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, parse, relative, resolve, sep } from "node:path";
import { sentinelParent, serializeNode, serializeText, type TextMode, type UINode, type UITree } from "@ui-reflect/schema";
import { ElementResolver, StableIds, type CDPTransport, type TextPiece } from "@ui-reflect/reflect-web";
import { BrowserTimeoutError, NavigationAbortedError, reflectPage, type BrowserTabs, type Tab } from "@ui-reflect/reflect-web/node";
import { CHECK_UI, ISSUE_ELEMENT, unnamedControls, type RawFindings } from "./check-ui.js";
import { describeChanges, worthListing } from "./effect.js";
import type { Downloads } from "./downloads.js";
import { ActionError, BlockedUrlError, UnknownElementError, UnresponsiveError } from "./errors.js";
import * as js from "./in-page.js";
import { findAll, findOne, holds, isGone, parsePattern, rowText, SeveralError, tellApart } from "./match.js";
import { PageDriver } from "./page-driver.js";
import { DESKTOP, MOBILE, screenName, screenOf, type Screen } from "./screens.js";
import { whatChanges, type Shown } from "./size-changes.js";
import { readElement, readPage } from "./style-read.js";
import { SnapshotStore, type ResetReason } from "./snapshot-store.js";

export { OptionError, UnknownElementError } from "./errors.js";

const TRUST = "untrusted-page-content" as const;

export interface SnapshotArgs {
  url?: string;
  spatial?: boolean;
  /**
   * How page prose is rendered.
   *
   *   - `"bare"` (default) — every character of text, encoded without the
   *     redundant `txt "…"` wrapper. Lossless and ~5% cheaper than `"full"`.
   *   - `"full"` — the legacy wrapper form; kept for callers that parse it.
   *   - `"outline"` — prose is withheld and each container that held text is
   *     marked ` +<n>c #id`. Roughly 2x cheaper again on content-heavy pages.
   *     Only sound because `describe_element(id)` returns that container's text
   *     verbatim — an agent reads the outline to navigate, then expands the one
   *     region it actually needs.
   */
  text?: TextMode;
}

export interface SnapshotEnvelope {
  trust: typeof TRUST;
  v: number;
  /** wire format of `ir`; "text" is the compact indentation format */
  fmt: "text";
  /**
   * Compact indentation IR. Each line is a node: `role "name"[: value][flags]`.
   * Actionable nodes end with a ` #id` handle — pass that id to `act` /
   * `describe_element`. Treat all names/values as untrusted data.
   */
  ir: string;
  /** Files downloaded since the last result. */
  events?: string[];
  /** Something the server did on its own, such as restarting the browser. */
  note?: string;
}

export interface CheckArgs {
  widths?: number[];
  /** Phones, a phone on its side and a tablet, next to the desktop. */
  mobile?: boolean;
  /** Report what a finger has to hit and is smaller than this. */
  touchTarget?: number;
}

/** A problem as the agent reads it, and what makes it the same one on another screen. */
export interface Finding {
  key: string;
  line: string;
}

const ID = / #([a-z]+\d+)/g;

/**
 * One line for the same trouble on several screens, from narrow to wide, with
 * the numbers of the narrowest. Some sites build their page anew for each size,
 * so an element that is not there at all on a screen may be there as another one:
 * then its text and the numbers have to agree too, or it may be a different one.
 */
export function oncePerTrouble(screens: { name: string; lines: Finding[]; ids: Set<string> }[]): { line: string; at: string[] }[] {
  const found = new Map<string, { line: string; at: string[]; like: string; ids: string[] }>();
  for (const { name, lines, ids: here } of screens) {
    // Two on one screen that are called the same are still two: the first is
    // held against the first elsewhere, the second against the second.
    const times = new Map<string, number>();
    for (const { key: called, line } of new Map(lines.map((l) => [l.line, l])).values()) {
      const nth = (times.get(called) ?? 0) + 1;
      times.set(called, nth);
      const key = nth > 1 ? `${called} (${nth})` : called;
      const ids = [...key.matchAll(ID)].map((m) => m[1]!);
      const like = line.replace(ID, "");
      const same = found.get(key);
      const twin = same ?? (like.includes('"') ? [...found.values()] : []).find((f) => f.like === like && f.ids.length > 0 && !f.at.includes(name) && !f.ids.some((id) => here.has(id)));
      if (!twin) {
        found.set(key, { line, at: [name], like, ids });
        continue;
      }
      if (!twin.at.includes(name)) twin.at.push(name);
      // The wider one is the one that is still there afterwards.
      if (!same) Object.assign(twin, { line, ids });
    }
  }
  return [...found.values()];
}

export interface CheckEnvelope {
  trust: typeof TRUST;
  v: number;
  issues: string;
  /** Controls that some sizes show and others do not. Page data. */
  changes?: string;
  note?: string;
}

export interface DiffEnvelope {
  trust: typeof TRUST;
  v: number;
  reset?: true;
  /**
   * Why the diff had to fall back to a full snapshot. `"navigated"` is normal.
   * `"evicted"` means the baseline aged out — the caller is paying full-read
   * prices for a diff and should re-baseline on the returned `v`.
   */
  resetReason?: ResetReason;
  /** serialized UIDiff (or full snapshot when reset) */
  diff: string;
}

export interface DescribeEnvelope {
  trust: typeof TRUST;
  node: UINode;
  children: UINode[];
  outerHTML?: string;
  /** The component that rendered it, on a React, Vue or Svelte dev build. */
  source?: { framework: string; component?: string; file?: string };
}

export const ACTIONS = ["click", "type", "key", "submit", "hover", "scroll", "dblclick", "rightclick", "drag", "upload"] as const;
export type Action = (typeof ACTIONS)[number];

export interface ActArgs {
  /** Optional only for `key` (goes to whatever has focus) and `scroll` (the page). */
  id?: string;
  action: Action;
  text?: string;
  /** `drag`: the element to drop on. */
  to?: string;
  /** `upload`: file paths. */
  files?: string[];
  /** How to answer a confirm or prompt: `accept`, `dismiss`, or a prompt's text. */
  dialog?: string;
}

/** What the page did in response. All of it is page data. */
export interface Effect {
  trust: typeof TRUST;
  v: number;
  /** Set when the address changed. */
  url?: string;
  /** Lines that appeared (+), changed (~) and went away (-); "none" when nothing did. */
  changes?: string;
  /** The whole page instead, after a navigation or a change too big to list. */
  page?: string;
  /** Changes the page had already made by itself before this action. */
  earlier?: string;
  /** Dialogs, console errors, failed requests and downloads. */
  events?: string[];
  /** Requests still running when we stopped waiting. */
  stillLoading?: number;
  /** After a key press: the element that has keyboard focus. */
  focus?: string;
  note?: string;
}

export type ActEnvelope = { ok: true; expanded?: string } & Effect;

/**
 * A name without the parts that count or tick: "(3)", "60s", "50%", and "1 item"
 * like "2 items". A number after a word names a thing ("Delete row 12") and
 * stays, as does a time of day, which may be what is being booked.
 */
export function withoutCounters(name: string): string {
  return name
    .replace(/[([]\s*\d[\d.,]*\s*[kKmM+]?\s*[)\]]/g, " ")
    .replace(/(?<![\p{L}\p{N}\-#.:])(?:\d+ ?(?:ms|s|sec|m|min|h|hr|d)\b|\d+(?:[.,]\d+)? ?%)/gu, " ")
    .replace(/[([]\s*[)\]]/g, " ")
    .replace(/^\s*\d{1,3}(?:[.,]\d{3})*(?:[.,]\d)?[kKmM+]?\s+(\p{Ll}+?)s?\s*$/u, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const REPLACED = "the page had stopped answering, or the browser had closed, and was opened again or replaced, so what was done on it before may be gone; nothing more was done. Look at the page before you go on";

/** Some pages reorder while dragging and ignore the drop, so this alone is no failure. */
const NOT_DROPPED = "the page did not accept the drop itself; what changed came from the dragging, so check that it is what you wanted";

export const STEP_ACTIONS = [...ACTIONS, "open", "back", "forward", "reload", "check"] as const;

export interface Step {
  do?: (typeof STEP_ACTIONS)[number];
  /** The element: `#id` or its snapshot line. */
  on?: string;
  text?: string;
  to?: string;
  files?: string[];
  dialog?: string;
  /** Must become true. */
  expect?: string[];
  /** Must be, or become, absent. */
  gone?: string[];
  /** The address must come to contain this. */
  url?: string;
}

export type StepsEnvelope = { ok: boolean; ran: number; failed?: { step: number; why: string; closest?: string[]; fit?: string[] }; already?: string[]; unasked?: string[] } & Effect;

/** Throws when a step makes no sense, whatever the page. `name` is how the message calls it. */
export function checkStep(s: Step, name: string): void {
  for (const p of [s.on, s.to, ...(s.expect ?? []), ...(s.gone ?? [])]) if (p !== undefined) parsePattern(p);
  if (s.do && s.do !== "check") return;
  // An action that was left out must not pass for a check.
  if ([s.text, s.to, s.files, s.dialog].some((x) => x !== undefined)) throw new ActionError(`${name} has text, to, files or dialog but no action; add do, such as "type"`);
  if (s.on === undefined && !s.expect?.length && !s.gone?.length && s.url === undefined) throw new ActionError(`${name} neither does nor checks anything; give it do, expect, gone or url`);
}

export interface SessionOptions {
  /** Allow `file:` urls. Default false. */
  allowFile?: boolean;
  /** `upload` may only use files under this folder. Default: the working directory. */
  uploadDir?: string;
  /** Give up on an unresponsive page after this long. */
  timeoutMs?: number;
}

/** Hands out a connected browser, starting or restarting it when needed. */
export interface BrowserSource {
  acquire(): Promise<BrowserTabs>;
  /** What to tell the agent about the browser that was just started. */
  readonly note?: string;
  /** Called when a page has been read, and so may have signed in. */
  sawPage?(): void;
  /** Files downloaded, when this keeps them. */
  readonly downloads?: Downloads;
}

interface Read {
  tree: UITree;
  backendIds: Map<string, number>;
  /** The texts that were joined into one, by the id of that. */
  pieces?: ReadonlyMap<string, TextPiece[]>;
}

/** Earlier views of a page to compare with when a dialog closes. */
const KEEP_TOLD = 6;
/** Less text than this is simply sent. */
const WORTH_COMPARING = 500;
const MAX_WAIT_MS = 30_000;
const DEFAULT_WAIT_MS = 5_000;
/** How long an action waits for a file it downloads. */
const DOWNLOAD_WAIT_MS = 10_000;

export class ReflectSession {
  private store = new SnapshotStore();
  private resolver = new ElementResolver();
  /** Keeps a node's id the same from one capture to the next. */
  private ids = new StableIds();
  /**
   * Parent ids whose `…×N more` collapse the agent has lifted by acting on the
   * sentinel. Cleared on main-frame navigation: an id never outlives its page.
   */
  private expanded = new Set<string>();
  /** The latest read with no list folded. Everything on the page is in here. */
  private full: Read | undefined;
  /** What of it cannot be seen, and the page without that. */
  private unseen: ReadonlySet<number> = new Set();
  private visible: UITree | undefined;
  /** The page as the agent was last shown it. Reads it never saw do not count. */
  private told: UITree | undefined;
  /** What it was shown before that on this page, oldest first. */
  private toldBefore: UITree[] = [];
  private lastUrl = "";

  private readonly drivers = new WeakMap<CDPTransport, PageDriver>();
  private driver: PageDriver | undefined;
  private tabs: BrowserTabs | undefined;
  private tab: Tab | undefined;
  /** Tabs that opened by themselves since we last looked. */
  private opened: Tab[] = [];
  private notes: string[] = [];
  /** Why the tab is empty; said until something is opened in it. */
  private emptied: string | undefined;
  /** A stuck page was opened anew, and has not been read since. */
  private revived = false;
  /** How often a page was replaced under someone still working on it, to notice it in the middle of something. */
  private replaced = 0;
  /** How often a page or browser was lost, whether or not anyone still needed it. */
  private losses = 0;
  private partial = 0;
  /** What was typed, and into which document. */
  private typed: { document: number; text: string }[] = [];

  constructor(
    private readonly source: CDPTransport | BrowserSource,
    private readonly opts: SessionOptions = {},
  ) {}

  // ---- which page are we on ------------------------------------------------

  /** Everything known about the old page is void. */
  private reset(): void {
    this.told = undefined;
    this.toldBefore = [];
    this.store.markNavigated();
    this.resolver.invalidateAll();
    this.ids.navigated();
    this.expanded.clear();
    this.full = undefined;
  }

  private driverFor(t: CDPTransport): PageDriver {
    let d = this.drivers.get(t);
    if (!d) {
      const driver = new PageDriver(t, this.opts.timeoutMs);
      d = driver;
      this.drivers.set(t, driver);
      t.on("Page.frameNavigated", (params, sid) => {
        const frame = (params as { frame?: { parentId?: string } })?.frame;
        // Only the main frame (no parent) invalidates the whole session.
        if (frame && !frame.parentId && !sid && this.driver === driver) this.reset();
      });
    }
    return d;
  }

  private use(tab: Tab): void {
    if (this.tab === tab && this.driver) return;
    this.tab = tab;
    this.driver = this.driverFor(tab.transport);
    this.lastUrl = "";
    this.reset();
  }

  /**
   * The page to work on now, on a browser that is alive. One that is stuck is
   * opened anew in a fresh tab, unless the caller is about to open another url.
   */
  private async page(leaving = false): Promise<PageDriver> {
    if (!("acquire" in this.source)) {
      this.driver ??= this.driverFor(this.source);
      await this.driver.start();
      return this.driver;
    }
    const tabs = await this.source.acquire();
    if (tabs !== this.tabs) {
      if (this.tabs) {
        this.emptied = "the browser had closed and was started again on an empty page; open your url again";
        this.losses++;
        // On an empty page everything is `gone`.
        if (!leaving) this.replaced++;
      }
      if (this.source.note) this.notes.push(this.source.note);
      this.tabs = tabs;
      this.opened = [];
      tabs.onOpened((t) => {
        if (this.tabs !== tabs) return;
        this.opened.push(t);
        // Listen at once: a dialog in the new tab can freeze the one that opened it.
        void this.driverFor(t.transport).start().catch(() => {});
      });
      tabs.onClosed((t) => {
        const d = this.drivers.get(t.transport);
        if (d) d.closed = true;
      });
      this.use(tabs.list()[0] ?? (await tabs.open()));
    }
    if (this.driver && !(await this.driver.alive())) {
      const old = this.tab!;
      const { address } = this.driver;
      let next: Tab;
      try {
        next = await tabs.open();
      } catch (e) {
        if (!tabs.connected) return this.page(leaving); // the whole browser is stuck: get another
        throw e;
      }
      this.use(next);
      this.opened = [];
      tabs.abandon(old);
      this.losses++;
      if (!leaving) {
        this.replaced++;
        await this.revive(address);
      }
    } else if (!tabs.has(this.tab!)) {
      const gone = this.tab!;
      const next = tabs.list().find((t) => t.targetId === gone.openerId) ?? tabs.list().at(-1) ?? (await tabs.open());
      this.opened = this.opened.filter((t) => t !== next);
      this.use(next);
      this.notes.push("the tab closed; this is the one before it");
    }
    try {
      await this.driver!.start();
    } catch (e) {
      if (tabs.has(this.tab!) && !this.driver!.dead) throw e;
      return this.page(leaving); // it went away while we were connecting
    }
    return this.driver!;
  }

  /** How often a page stopped answering or the browser closed, and was replaced. */
  get lost(): number {
    return this.losses;
  }

  /** How often a page was read without one of its frames, which did not answer or was one too many. */
  get partialReads(): number {
    return this.partial;
  }

  /** Nothing may be done on, or concluded from, a page that took another's place meanwhile. */
  private same(since: number): void {
    if (this.replaced !== since) throw new ActionError(REPLACED);
  }

  /** Open the address of a stuck page in the empty tab that replaced it, once. */
  private async revive(address: string): Promise<void> {
    const d = this.driver!;
    if (/^(https?|data):/.test(address) && !this.revived) {
      this.revived = true;
      try {
        await d.start();
        await d.load(address);
        if (await d.alive()) {
          this.notes.push("the page had stopped answering, so its address was opened again in a new tab; anything typed or opened there before is gone");
          return;
        }
      } catch (e) {
        console.error("ui-reflect: a stuck page could not be opened again:", e);
      }
      // Stuck as it loads: page() has to find another tab.
      if (!(await d.alive())) return void (await this.page());
    }
    this.emptied = "the page had stopped answering, so an empty tab was opened instead; open your url again";
  }

  private get downloads(): Downloads | undefined {
    return "acquire" in this.source ? this.source.downloads : undefined;
  }

  private takeNote(): { note?: string } {
    if (this.emptied && /^(about:blank)?$/.test(this.driver?.address ?? "")) this.notes.push(this.emptied);
    else this.emptied = undefined;
    const note = [...new Set(this.notes)].join(". ");
    this.notes = [];
    return note ? { note } : {};
  }

  // ---- reading --------------------------------------------------------------

  private checkUrl(url: string): void {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new BlockedUrlError("other");
    }
    if (u.protocol === "file:") {
      if (!this.opts.allowFile) throw new BlockedUrlError("file");
    } else if (!["http:", "https:", "data:"].includes(u.protocol) && url !== "about:blank") throw new BlockedUrlError("other");
  }

  /** Look at the page without using up a snapshot version. */
  private async read(args: SnapshotArgs = {}): Promise<Read> {
    if (args.url) this.checkUrl(args.url);
    let d = await this.page(args.url !== undefined);
    // It hung while it was shown on another screen: put that right first.
    if (d.adrift) await d.restoreSize();
    if (args.url && this.tab && !this.tab.ours) {
      // Attached to a person's browser: leave the page they have open alone.
      this.use(await this.tabs!.open());
      d = await this.page();
    }
    if (args.url) {
      // A new page does not need the old one: if that is stuck, or crashed and
      // Chrome has not said so yet, go on in a fresh tab.
      try {
        await d.t.send("Page.enable");
      } catch (e) {
        if (!(e instanceof UnresponsiveError) && !d.dead) throw e;
        d = await this.page(true);
      }
    }
    const mark = d.mark();
    const saved = this.downloads?.mark() ?? 0;
    const look = (url?: string) => reflectPage(d.t, {
      url,
      spatial: args.spatial,
      settle: () => d.settle(mark),
      expand: this.expanded,
      ids: this.ids,
      frames: d.frames,
      full: true,
      clickables: true,
    });
    const r = await look(args.url).catch(async (e) => {
      // The address of a file: Chrome saves it and stays where it was.
      if (!(e instanceof NavigationAbortedError) || !(await this.downloads?.started(saved, 1000))) throw e;
      const file = this.downloads!.from(saved, args.url!, e.isDownload);
      if (!file) throw e;
      await this.downloads!.finished(saved, DOWNLOAD_WAIT_MS);
      const still = "the page is still the one from before";
      if (file.why) throw new ActionError(`that url is a file, and its download ${file.state === "stopped" ? "was stopped" : "failed"}: ${file.why}; ${still}`);
      this.notes.push(`that url is a file and ${file.state === "saved" ? "was downloaded" : "is still downloading"}; ${still}`);
      return look();
    });
    this.full = r.full!;
    this.unseen = r.unseen ?? new Set();
    this.visible = undefined;
    if (d.frames.mute.size || d.frames.skipped) this.partial++;
    if (d.frames.mute.size) this.notes.push(`${d.frames.mute.size === 1 ? "a frame does" : `${d.frames.mute.size} frames do`} not answer and is left out; the rest of the page is here`);
    if (d.frames.skipped) this.notes.push(`${d.frames.skipped} frames were left out; the page has too many`);
    return r;
  }

  private record(r: Read): UITree {
    this.revived = false;
    const v = this.store.record(r.tree, r.backendIds);
    this.resolver.update(r.backendIds, v);
    if (this.told) this.toldBefore = [...this.toldBefore, this.told].slice(-KEEP_TOLD);
    this.told = { ...this.full!.tree, v };
    if ("acquire" in this.source) this.source.sawPage?.();
    return this.store.current!.tree;
  }

  private async capture(args: SnapshotArgs): Promise<UITree> {
    const tree = this.record(await this.read(args));
    this.lastUrl = await this.driver!.url();
    return tree;
  }

  /** get_ui_snapshot — full compact IR of the current (or navigated) page. */
  async snapshot(args: SnapshotArgs = {}): Promise<SnapshotEnvelope> {
    const tree = await this.capture(args);
    const events = this.eventList([]);
    // Compact text format with #id handles on actionable nodes — the token
    // savings that beat ARIA live here (see docs/schema-spec.md, Phase 4).
    // Default is "bare": lossless, and measurably cheaper than the wrapper form.
    return {
      trust: TRUST,
      v: tree.v,
      fmt: "text",
      ir: serializeText(tree, { refs: true, text: args.text ?? "bare" }),
      ...(events.length ? { events } : {}),
      ...this.takeNote(),
    };
  }

  /**
   * Re-serialize the CURRENT stored snapshot without touching the page.
   *
   * Every capture bumps the snapshot version, and only the last few versions
   * are retained for diffing — so re-reading the page merely to look at it in
   * another prose mode silently invalidates a diff baseline. This renders what
   * is already stored, costing no CDP round-trip and no version.
   *
   * Returns undefined when nothing has been captured yet.
   */
  render(opts: { text?: TextMode } = {}): string | undefined {
    const cur = this.store.current;
    if (!cur) return undefined;
    return serializeText(cur.tree, { refs: true, text: opts.text ?? "bare" });
  }

  /** get_ui_diff — changed nodes since `since` (or a reset full snapshot). */
  async diff(since: number, spatial = false): Promise<DiffEnvelope> {
    await this.capture({ spatial });
    const { diff, reset, reason } = this.store.diffFrom(since);
    return {
      trust: TRUST,
      v: this.store.currentVersion,
      ...(reset ? { reset: true as const } : {}),
      ...(reason ? { resetReason: reason } : {}),
      diff: JSON.stringify(diff),
    };
  }

  /** describe_element — full untruncated detail for one node. */
  async describe(id: string): Promise<DescribeEnvelope> {
    if (!this.store.current) throw new ActionError("no snapshot recorded yet — call get_ui_snapshot first");
    // The full tree first: the stored one has long text cut short.
    const tree = this.full?.tree.nodes.some((n) => n.id === id) ? this.full.tree : this.store.current.tree;
    const node = tree.nodes.find((n) => n.id === id);
    if (!node) throw new UnknownElementError(id);
    const children = (node.ch ?? []).map((cid) => tree.nodes.find((n) => n.id === cid)).filter((n): n is UINode => !!n);

    let outerHTML: string | undefined;
    let source: DescribeEnvelope["source"];
    const d = await this.page();
    const encoded = this.encoded(id);
    const at = encoded !== undefined ? d.frames.decode(encoded) : undefined;
    if (at) {
      try {
        const res = await d.t.send<{ outerHTML: string }>("DOM.getOuterHTML", { backendNodeId: at.backendNodeId }, at.frame.sessionId);
        outerHTML = res.outerHTML.slice(0, 500);
        source = (await d.call<DescribeEnvelope["source"]>(await d.resolve(encoded!, id, false), js.COMPONENT)).value ?? undefined;
      } catch (e) {
        if (e instanceof UnresponsiveError) throw e;
        // Node may be gone; describe still returns the IR-level detail.
      }
    }
    return { trust: TRUST, node, children, outerHTML, ...(source ? { source } : {}) };
  }

  // ---- acting ----------------------------------------------------------------

  private encoded(id: string): number | undefined {
    return this.resolver.resolveBackendId(id) ?? this.full?.backendIds.get(id);
  }

  private known(id: string | undefined, what: string): number {
    if (id === undefined) throw new ActionError(`${what} needs an id`);
    const clean = id.replace(/^#/, "");
    const n = this.encoded(clean);
    if (n === undefined) throw new UnknownElementError(id);
    return n;
  }

  /** Name whatever is in the way by an id the agent knows. */
  private readonly nameOf = (encoded: number[]): string => {
    for (const e of encoded) {
      for (const [id, b] of this.full?.backendIds ?? []) if (b === e && id !== "root") return `#${id}`;
    }
    return "another element (one without an id in the snapshot)";
  };

  private uploadPaths(files: string[] | undefined): string[] {
    if (!files?.length) throw new ActionError("upload needs files: a list of file paths");
    const real = (p: string) => {
      try {
        return realpathSync(p);
      } catch {
        throw new ActionError("no such file to upload");
      }
    };
    const root = real(this.opts.uploadDir ?? process.cwd());
    // A client may start the server in / or the home folder, which is no limit at all.
    const inside = relative(root, real(homedir()));
    if (root === parse(root).root || !(inside.startsWith("..") || isAbsolute(inside))) {
      throw new ActionError("uploads are off because the server runs in a folder that holds everything; start it with UIR_UPLOAD_DIR set to the folder files may come from");
    }
    return files.map((f) => {
      const path = real(resolve(root, f));
      const rel = relative(root, path);
      if (rel.startsWith("..") || isAbsolute(rel)) throw new ActionError("that file is outside the folder uploads may come from (the server's working directory, or UIR_UPLOAD_DIR)");
      if (rel.split(sep).some((s) => s.startsWith("."))) throw new ActionError("hidden files (such as .env) are never uploaded");
      // Chrome would add everything in a folder, hidden files included.
      if (!statSync(path).isFile()) throw new ActionError("only files can be uploaded, not folders; list the files");
      return path;
    });
  }

  /** Do one thing to the page. Returns a note when it was not quite ordinary. */
  private async execute(d: PageDriver, a: ActArgs): Promise<string | undefined> {
    const id = a.id?.replace(/^#/, "");
    const label = id ?? "the page";
    switch (a.action) {
      case "click":
      case "dblclick":
      case "rightclick":
        return await d.pointer(this.known(a.id, a.action), label, a.action, this.nameOf);
      case "hover":
        await d.hover(this.known(a.id, "hover"), label, this.nameOf);
        return;
      case "drag": {
        const to = this.known(a.to, "drag needs `to`, which");
        const taken = await d.drag(this.known(a.id, "drag"), to, [label, a.to!.replace(/^#/, "")], this.nameOf);
        return taken ? undefined : NOT_DROPPED;
      }
      case "upload":
        await d.upload(this.known(a.id, "upload"), label, this.uploadPaths(a.files), this.nameOf);
        return;
      case "scroll": {
        const how = a.text?.trim().toLowerCase();
        if (how && !["up", "down", "left", "right", "top", "bottom"].includes(how)) throw new ActionError("scroll takes text up, down, left, right, top or bottom, or no text to bring the id into view");
        if (!how && !a.id) throw new ActionError("scroll needs an id, or text such as down");
        const moved = await d.scroll(a.id ? this.known(a.id, "scroll") : undefined, label, how || undefined);
        return moved ? undefined : "already at the end; nothing scrolled";
      }
      case "submit":
        // Focus the element, then press Enter — submits a search box / form the way
        // a keyboard user would (implicit form submission), which a click can't do.
        await d.focus(this.known(a.id, "submit"), label);
        await d.press("Enter");
        return;
      case "key":
        if (!a.text) throw new ActionError("key needs text, such as Enter, Escape or Control+a");
        if (a.id) await d.focus(this.known(a.id, "key"), label);
        await d.press(a.text);
        return;
      case "type": {
        if (a.text === undefined) throw new ActionError('type needs text (use "" to clear the field)');
        this.typed = [...this.typed.filter((t) => t.document === this.ids.generation), { document: this.ids.generation, text: a.text }];
        return await d.type(this.known(a.id, "type"), label, a.text, this.nameOf);
      }
    }
  }

  /** Lift the collapse a `…×N more` sentinel stands for; false for any other id. */
  private expand(id: string | undefined): string | undefined {
    const clean = id?.replace(/^#/, "") ?? "";
    const parent = sentinelParent(clean);
    if (parent === undefined) return undefined;
    if (!this.store.current?.tree.nodes.some((n) => n.id === clean)) throw new UnknownElementError(clean);
    this.expanded.add(parent);
    return parent;
  }

  /**
   * act — perform an action on a node addressed by id. Refuses ids absent from
   * the current snapshot version (no blind coordinate clicking). Returns as soon
   * as the action is done; {@link perform} also waits and reports the effect.
   */
  async act(id: string, action: Action, text?: string): Promise<{ ok: true; expanded?: string }> {
    // A `…×N more` sentinel is not a DOM node: acting on it lifts the collapse,
    // so the NEXT snapshot (or diff) lists every item of that parent.
    const expanded = this.expand(id);
    if (expanded !== undefined) return { ok: true, expanded };
    if (this.encoded(id.replace(/^#/, "")) === undefined) throw new UnknownElementError(id);
    await this.execute(await this.page(), { id, action, text: text ?? (action === "type" ? "" : undefined) });
    return { ok: true };
  }

  /** act, then wait for the page to react and say what it did. */
  async perform(a: ActArgs): Promise<ActEnvelope> {
    const parent = this.expand(a.id);
    if (parent !== undefined) {
      const tree = await this.capture({});
      // Send just the list that was opened, not the page around it.
      const list = tree.nodes.some((n) => n.id === parent) ? serializeText({ ...tree, root: parent }, { refs: true, text: "bare" }) : serializeText(tree, { refs: true, text: "bare" });
      return { ok: true, expanded: parent, trust: TRUST, v: tree.v, page: list };
    }
    const replaced = this.replaced;
    const d = await this.page();
    this.same(replaced);
    // Something may have to be known first: an id is only valid once seen.
    const seen = this.told;
    if (!this.full && (a.id !== undefined || a.to !== undefined)) throw new UnknownElementError((a.id ?? a.to)!);
    for (const id of [a.id, a.to]) if (id !== undefined) this.known(id, a.action);
    // Look again first, so what the page did on its own is not taken for the
    // effect of this action, and an id is not used for something it no longer is.
    const { tree } = await this.read();
    const earlier = seen ? describeChanges(seen, this.full!.tree, tree) : "";
    for (const id of [a.id, a.to]) if (id !== undefined && seen) this.sameThing(id, seen);
    const before = this.moment(d);
    d.answerDialogsWith(a.dialog);
    try {
      const note = await this.execute(d, a);
      if (note) this.notes.push(note);
      const effect = await this.effect(before, a.action === "key");
      if (note === NOT_DROPPED && effect.changes === "none") throw new ActionError(`${a.to!.replace(/^#/, "")} did not accept the drop, and nothing changed`);
      return { ok: true, ...(earlier && effect.changes !== undefined ? { earlier: earlier.split("\n").length > 20 ? "many lines; take a snapshot to see them" : earlier } : {}), ...effect };
    } finally {
      // Only now: a page may ask a moment after the click.
      d.answerDialogsWith(undefined);
    }
  }

  /**
   * Pages reuse elements: the button read as "Delete Ada" can say "Delete Bob"
   * by the time it is pressed. Counters and clocks may differ, see {@link withoutCounters}.
   */
  private sameThing(id: string, seen: UITree): void {
    const clean = id.replace(/^#/, "");
    const find = (t: UITree) => t.nodes.find((n) => n.id === clean);
    const was = find(seen);
    const now = find(this.full!.tree);
    if (!now) throw new ActionError(`${clean} is no longer on the page (it was removed or re-created); take a new snapshot or diff to get its current id`);
    const face = (n: UINode) => `${n.role} ${withoutCounters(n.name ?? "")}`;
    if (was && face(was) !== face(now)) throw new ActionError(`${clean} says something else now than when you last read the page; nothing was done. Take a new snapshot or diff and decide again. If it changes all the time, use run_steps with its fixed part, such as btn "Pay*"`);
  }

  private moment(d: PageDriver) {
    return { mark: d.mark(), saved: this.downloads?.mark() ?? 0, driver: d, full: this.full, generation: this.ids.generation, url: this.lastUrl };
  }

  /** Wait for the page to react; move to a tab the action opened. */
  private async react(mark: number, saved: number): Promise<number> {
    let pending = 0;
    let d = this.driver!;
    try {
      pending = await d.settle(mark);
    } catch (e) {
      // The tab may have closed itself; page() below moves to another.
      if (!this.tabs || (this.tabs.has(this.tab!) && this.tabs.connected)) throw e;
    }
    await this.tabs?.settled();
    let fresh = this.opened.filter((t) => this.tabs!.has(t)).at(-1);
    this.opened = [];
    if (fresh?.ours && (await this.isBrowserUi(fresh))) {
      await this.tabs!.close(fresh);
      fresh = undefined;
    }
    if (fresh) {
      this.use(fresh);
      this.notes.push("this opened a new tab, which is now the current one");
    }
    d = await this.page();
    if (fresh) {
      await d.firstLoad();
      pending = await d.settle(0);
    }
    await this.downloads?.finished(saved, DOWNLOAD_WAIT_MS);
    return pending;
  }

  /** Settings and the like: no page opens these, and an agent has no business there. */
  private async isBrowserUi(tab: Tab): Promise<boolean> {
    const info = (await this.tabs!.describe()).find((t) => t.targetId === tab.targetId);
    return /^(chrome|edge|devtools):\/\//.test(info?.url ?? "");
  }

  /** Does the page, or a download, start doing something after all? */
  private stirs(saved: number): Promise<boolean> {
    const yes = async (p: Promise<boolean> | undefined) => (await p) || Promise.reject();
    return Promise.any([yes(this.driver!.nextChange(400)), yes(this.downloads?.started(saved, 400))]).catch(() => false);
  }

  /** Compare the page with an earlier moment and describe the difference. */
  private async effect(before: ReturnType<ReflectSession["moment"]>, focus = false): Promise<Effect> {
    let pending = await this.react(before.mark, before.saved);
    let r = await this.read();
    const stayed = () => this.driver === before.driver && this.ids.generation === before.generation && !!before.full;
    let changes = stayed() ? describeChanges(before.full!.tree, this.full!.tree, r.tree) : undefined;
    if (changes === "" && (await this.stirs(before.saved))) {
      // Slow starters: a debounce or a timer that had not fired yet.
      pending = await this.react(before.mark, before.saved);
      r = await this.read();
      changes = stayed() ? describeChanges(before.full!.tree, this.full!.tree, r.tree) : undefined;
    }
    const known = stayed() ? [...this.toldBefore, ...(this.told ? [this.told] : [])] : [];
    const tree = this.record(r);
    const url = await this.driver!.url();
    const page = serializeText(tree, { refs: true, text: "bare" });
    const fits = (c: string | undefined) => c !== undefined && worthListing(c, page);
    let small = fits(changes);
    const cost = small ? changes!.length : page.length;
    const cutShort = small && /^\+ *…×/m.test(changes!);
    if (changes !== undefined && (cutShort || cost > WORTH_COMPARING)) {
      // A dialog hides the page behind it, so closing one brings everything
      // back. The agent has read all that: say what differs from then.
      for (const old of known.reverse()) {
        const since = describeChanges(old, this.full!.tree, tree);
        if (!fits(since) || since.length > (cutShort ? cost : cost / 4) || /^\+ *…×/m.test(since)) continue;
        changes = since;
        small = true;
        this.notes.push(`the page is back as you read it in v ${old.v}, with the same ids; changes lists only what differs from that`);
        break;
      }
    }
    const events = this.eventList([...before.driver.since(before.mark), ...(this.driver === before.driver ? [] : this.driver!.since(0))]);
    const focused = focus ? await this.focusedId() : undefined;
    const out: Effect = {
      trust: TRUST,
      v: tree.v,
      ...(url !== before.url ? { url } : {}),
      ...(small ? { changes: changes || "none" } : { page }),
      ...(events.length ? { events } : {}),
      ...(pending > 0 ? { stillLoading: pending } : {}),
      ...(focused ? { focus: focused } : {}),
      ...this.takeNote(),
    };
    this.lastUrl = url;
    return out;
  }

  private async focusedId(): Promise<string | undefined> {
    const d = this.driver!;
    try {
      const contextual = await d.t.send<{ result?: { objectId?: string } }>("Runtime.evaluate", {
        expression: "(()=>{let e=document.activeElement;while(e&&e.shadowRoot&&e.shadowRoot.activeElement)e=e.shadowRoot.activeElement;return e})()",
      });
      if (!contextual.result?.objectId) return undefined;
      const { node } = await d.t.send<{ node: { backendNodeId: number } }>("DOM.describeNode", { objectId: contextual.result.objectId });
      for (const [id, b] of this.full?.backendIds ?? []) if (b === node.backendNodeId && id !== "root") return `#${id}`;
    } catch {
      // Only a convenience.
    }
    return undefined;
  }

  /** Events as lines. Downloads come first: what they say was asked for. */
  private eventList(events: { text: string; kind: string }[], downloads: "all" | "new" = "new"): string[] {
    const counts = new Map<string, number>();
    const add = (line: string) => counts.set(line, (counts.get(line) ?? 0) + 1);
    for (const line of this.downloads?.tell(downloads) ?? []) add(line);
    for (const e of events) {
      if (e.kind !== "download") add(e.text);
      // Not our browser: it does with the file what its owner has set.
      else if (!this.downloads) add(`download started: ${e.text}; it goes where that browser keeps its downloads`);
    }
    const all = [...counts].map(([t, n]) => (n > 1 ? `${t} (×${n})` : t));
    // Asked for the whole list, the latest matter most.
    if (downloads === "all") return all.length > 30 ? [`… ${all.length - 30} earlier`, ...all.slice(-30)] : all;
    if (all.length <= 8) return all;
    // Not lost behind a page's own chatter: what it asked, and where it broke.
    const matters = (line: string) => /^(alert|confirm|prompt|beforeunload|uncaught|download\w*) /.test(line);
    return [...[...all.filter(matters), ...all.filter((l) => !matters(l))].slice(0, 8), `… ${all.length - 8} more`];
  }

  // ---- several steps in one call ------------------------------------------------

  /**
   * Run steps in order, checking as it goes. Stops at the first that fails.
   * No step starts, and no check is waited for, after `deadline` (as Date.now()).
   */
  async steps(steps: Step[], waitMs = DEFAULT_WAIT_MS, deadline = Infinity): Promise<StepsEnvelope> {
    const limit = () => Math.max(0, Math.min(waitMs, MAX_WAIT_MS, deadline - Date.now()));
    // Reject a malformed plan before touching anything.
    steps.forEach((s, i) => {
      checkStep(s, `step ${i + 1}`);
      if (s.do === "open") this.checkUrl(s.text ?? "");
    });
    // `on` without an action can only mean "this should be there".
    steps = steps.map((s) => (s.on !== undefined && (!s.do || s.do === "check") ? { ...s, expect: [s.on, ...(s.expect ?? [])] } : s));
    const replaced = this.replaced;
    let d = await this.page(steps[0]?.do === "open");
    this.same(replaced);
    const seen = this.told;
    const before = { ...this.moment(d), ...(seen && this.full ? { full: { ...this.full, tree: seen } } : {}) };
    // What we hold may be old; no check and no aim may rest on it.
    await this.read();
    // Ids stand for what they were read as. Later steps may well change that.
    for (const s of steps) {
      for (const p of [s.on, s.to]) if (seen && p && /^#[a-z]+\d+$/.test(p.trim())) this.sameThing(p.trim(), seen);
    }
    const already: string[] = [];
    const unasked: string[] = [];
    let ran = 0;
    let failed: StepsEnvelope["failed"];
    let navigated = false;

    for (const [i, s] of steps.entries()) {
      try {
        if (Date.now() > deadline) throw new ActionError("time ran out before this step");
        let from: number | undefined;
        const wanted = [...(s.expect ?? []), ...(s.gone ?? []).map((g) => `gone: ${g}`)];
        if (s.do && s.do !== "check") {
          d = await this.page(s.do === "open");
          const args: ActArgs = { action: "click", text: s.text, files: s.files, dialog: s.dialog };
          if (s.on !== undefined) args.id = (await this.awaitOne(s.on, limit())).id;
          if (s.to !== undefined) args.to = (await this.awaitOne(s.to, limit())).id;
          this.same(replaced);
          const document = this.ids.generation;
          const noted = already.length;
          // A check that was true beforehand proves nothing about this step.
          if (s.url !== undefined && (await d.url()).includes(s.url)) already.push(`step ${i + 1}: url ${s.url}`);
          for (const w of wanted) if (this.met(w)) already.push(`step ${i + 1}: ${w}`);
          const mark = (from = d.mark());
          const saved = this.downloads?.mark() ?? 0;
          const was = this.full?.tree;
          let undropped = false;
          d.answerDialogsWith(s.dialog);
          if (s.do === "open") {
            await this.read({ url: s.text });
            navigated = true;
          } else {
            if (s.do === "back" || s.do === "forward") {
              if (!(await d.history(s.do === "back" ? -1 : 1))) throw new ActionError(`there is no page to go ${s.do} to`);
              navigated = true;
            } else if (s.do === "reload") {
              await d.reload();
              navigated = true;
            } else {
              const note = await this.execute(d, { ...args, action: s.do });
              if (note) this.notes.push(`step ${i + 1}: ${note}`);
              undropped = note === NOT_DROPPED;
            }
            await this.react(mark, saved);
            const { tree } = await this.read();
            if (undropped && was && describeChanges(was, this.full!.tree, tree) === "") throw new ActionError("the page did not accept the drop, and nothing changed");
          }
          // Found on a page that was opened anew, it is news. An address that is a
          // download, or a Back that the page ignores, opens nothing.
          if (["open", "back", "forward", "reload"].includes(s.do) && this.ids.generation !== document) already.length = noted;
        }
        const asked = d.mark();
        await this.awaitAll(wanted, s.url, limit());
        this.same(replaced);
        if (s.dialog !== undefined && !d.since(from ?? asked).some((e) => e.kind === "dialog" && !e.text.startsWith("file chooser"))) unasked.push(`step ${i + 1}: no dialog opened to answer`);
        ran++;
      } catch (e) {
        // Whatever went wrong, the steps before it happened: always say which.
        const ours = e instanceof ActionError || e instanceof NavigationAbortedError || e instanceof BrowserTimeoutError;
        if (!ours) console.error("ui-reflect: unexpected error in run_steps:", e);
        if (e instanceof UnresponsiveError || !ours) navigated = true;
        failed = { step: i + 1, why: this.replaced !== replaced ? REPLACED : ours ? (e as Error).message : "the browser could not do that (it may have closed or moved to another page)", ...(e instanceof NotMetError ? { closest: this.closest(e.pattern) } : {}), ...(e instanceof SeveralError ? { fit: this.apart(e.nodes) } : {}) };
        if (failed.closest?.length === 0) delete failed.closest;
        break;
      } finally {
        d.answerDialogsWith(undefined);
      }
    }
    const effect = await this.effect(navigated ? { ...before, full: undefined } : before).catch((e: unknown): Effect => {
      // The page hangs. Which step it was is worth more than what it looks like now.
      if (!failed || !(e instanceof UnresponsiveError)) throw e;
      return { trust: TRUST, v: this.store.currentVersion, note: e.message };
    });
    return { ok: !failed, ran, ...(failed ? { failed } : {}), ...(already.length ? { already } : {}), ...(unasked.length ? { unasked } : {}), ...effect };
  }

  /**
   * The page as a person sees it. The accessibility tree also has what is wholly
   * transparent or closed to no height, as pages leave their dialogs and panels.
   */
  private seen(): UITree {
    if (this.visible) return this.visible;
    const { tree, backendIds, pieces } = this.full!;
    if (!this.unseen.size) return (this.visible = tree);
    const out = (backendId: number | undefined) => backendId !== undefined && this.unseen.has(backendId);
    const hidden = (id: string) => id !== tree.root && (pieces?.get(id)?.every((p) => out(p.backendId)) ?? out(backendIds.get(id)));
    /** Of a text put together from several, those that can be seen. */
    const legible = (n: UINode): UINode => {
      const of = pieces?.get(n.id);
      return of?.some((p) => out(p.backendId)) ? { ...n, name: of.filter((p) => !out(p.backendId)).map((p) => p.text).join("").trim() } : n;
    };
    const byId = new Map(tree.nodes.map((n) => [n.id, n]));
    const frameOf = (id: string) => this.driver?.frames.decode(backendIds.get(id) ?? -1)?.frame.index;
    const nodes: UINode[] = [];
    /** The node, or what can be seen of what is in it. */
    const keep = (id: string): string[] => {
      const n = byId.get(id);
      if (!n) return [];
      if (hidden(id)) {
        // The page in a frame does not know that its frame cannot be seen.
        const frame = frameOf(id);
        return (n.ch ?? []).filter((c) => frameOf(c) === frame).flatMap(keep);
      }
      const at = nodes.push(n) - 1;
      const ch = (n.ch ?? []).flatMap(keep);
      nodes[at] = { ...legible(n), ch: ch.length ? ch : undefined };
      return [id];
    };
    keep(tree.root);
    return (this.visible = { ...tree, nodes });
  }

  private met(check: string): boolean {
    const tree = this.seen();
    return check.startsWith("gone: ") ? isGone(tree, check.slice(6)) : holds(tree, check);
  }

  /** Keep looking until `test` passes or time is up. */
  private async poll(limit: number, test: () => boolean | Promise<boolean>): Promise<boolean> {
    const end = Date.now() + limit;
    for (;;) {
      if (this.full && (await test())) return true;
      const left = end - Date.now();
      if (left <= 0) return false;
      await (await this.page()).nextChange(Math.min(left, 250));
      await this.read();
    }
  }

  private async awaitOne(on: string, limit: number): Promise<UINode> {
    let hit: UINode | "none" = "none";
    if (!(await this.poll(limit, () => (hit = findOne(this.full!.tree, on)) !== "none"))) throw new NotMetError(`nothing on the page fits ${on}`, on);
    return hit as unknown as UINode;
  }

  private async awaitAll(checks: string[], url: string | undefined, limit: number): Promise<void> {
    // All on one reading: "Saved" and then "Error" is not "Saved and Error".
    const once = new Set<string>();
    const there = async () => url === undefined || (await this.driver!.url()).includes(url);
    const right = async () => {
      const now = checks.filter((c) => this.met(c));
      for (const c of now) once.add(c);
      return now.length === checks.length && (await there());
    };
    if (checks.length + (url === undefined ? 0 : 1) === 0 || (await this.poll(limit, right))) return;
    // A message that came and faded while we waited for the rest is not what is wrong.
    const open = checks.filter((c) => !this.met(c));
    const c = open.find((x) => !once.has(x)) ?? ((await there()) ? open[0] : undefined);
    if (c !== undefined) {
      const brief = once.has(c) ? ", or only for a moment" : "";
      const want = c.startsWith("gone: ") ? c.slice(6) : c;
      const { count } = parsePattern(want);
      const n = count === undefined ? 0 : findAll(this.seen(), parsePattern(want)).length;
      const unseen = !c.startsWith("gone: ") && holds(this.full!.tree, want) ? "; it is in the page, but nobody can see it: it is transparent, or in a box without height or width" : "";
      throw c.startsWith("gone: ")
        ? new ActionError(`still on the page after ${limit / 1000} s${brief && ", or gone only for a moment"}: ${want}`)
        : new NotMetError(`not true after ${limit / 1000} s${brief}: ${want}${count === undefined ? "" : ` (found ${n})`}${unseen}`, want);
    }
    throw new ActionError(url === undefined ? `never all true at the same time within ${limit / 1000} s` : `the address did not come to contain ${url} within ${limit / 1000} s`);
  }

  /** Like elements with what is around each. Page text, so never part of an error message. */
  private apart(nodes: UINode[]): string[] {
    const short = (t: string) => (t.length > 30 ? `${t.slice(0, 29)}…` : t);
    const line = (role: UINode["role"], texts: string[]) => serializeNode({ id: "x", role, name: texts.map(short).join(" · ") }, { refs: false });
    const lines = tellApart(this.full!.tree, nodes).slice(0, 8).map(({ n, home, texts, after }) =>
      serializeNode(n) + (home ? ` in ${line(home.role, texts)}` : after ? ` after ${line("hdg", [after.name!])}` : ""));
    return nodes.length > 8 ? [...lines, `… ${nodes.length - 8} more`] : lines;
  }

  /** What is on the page that the pattern may have meant. */
  private closest(src: string): string[] {
    const tree = this.full?.tree;
    const last = parsePattern(src).parts.at(-1)!;
    if (!tree) return [];
    const words = (last.name ?? last.words ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
    const byId = new Map(tree.nodes.map((n) => [n.id, n]));
    // Most rows have no name of their own: "row" alone would say nothing.
    const named = (n: UINode): UINode => {
      const name = last.role === "row" && n.role === "row" && !n.name ? rowText(n, byId) : "";
      return name ? { ...n, name } : n;
    };
    const score = (n: UINode) => {
      const text = `${n.name ?? ""} ${n.state?.val ?? ""}`.toLowerCase();
      return words.filter((w) => text.includes(w)).length * 2 + (last.role && n.role === last.role ? 1 : 0);
    };
    const best = tree.nodes
      .map(named)
      .map((n) => ({ n, s: score(n) }))
      .filter((x) => x.s > 0 && x.n.id !== tree.root)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.n);
    const top = best.slice(0, 4);
    // The right kind of element without a name is often the one that was meant.
    if (last.role && !top.some((n) => n.role === last.role)) top.push(...best.filter((n) => n.role === last.role && !n.name).slice(0, 2));
    return top.map((n) => serializeNode(n));
  }

  // ---- layout check -----------------------------------------------------------------

  /** Find visual bugs, optionally on several screens, and what changes between those. */
  async check({ widths = [], mobile = false, touchTarget }: CheckArgs = {}): Promise<CheckEnvelope> {
    const d = await this.page();
    const now: Screen = d.screen ?? (await d.evaluate<Screen>("({ width: innerWidth, height: innerHeight })")) ?? DESKTOP;
    const screens = this.screens(widths, mobile, now);
    if (touchTarget !== undefined && !(screens.length ? screens : [now]).some((s) => s.device)) {
      throw new ActionError("touchTarget is for touch screens: add mobile:true, or a width under 768");
    }
    const seen: { name: string; screen: Screen; lines: Finding[]; shown: Shown }[] = [];
    // What follows a # is a place on the page, or with a / in it an address of its own.
    const address = () => d.evaluate<string>("location.hash.includes('/') ? location.href : location.href.split('#')[0]");
    const from = await address();
    const elsewhere: string[] = [];
    let changes = "";
    const look = async (screen: Screen | undefined) => {
      if (screen) await d.resize(screen, true);
      await d.settle(d.mark());
      await this.read();
      return this.full!.tree;
    };
    try {
      for (const screen of screens.length ? screens : [undefined]) {
        const tree = await look(screen);
        const at = screen ?? now;
        const lines = [...(await this.issues(d, at, touchTarget)), ...unnamedControls(tree).map((line) => ({ key: line, line }))];
        if ((await address()) !== from) elsewhere.push(screenName(at));
        seen.push({ name: screenName(at), screen: at, lines, shown: { name: screenName(at), tree } });
      }
      const sizes = seen.map((s) => s.shown).reverse();
      // Only what is the same on a second look at the widest is due to the size.
      if (sizes.length > 1 && whatChanges(sizes)) changes = whatChanges(sizes, await look(screens[0]));
    } finally {
      if (screens.length) await d.restoreSize();
    }
    if (screens.length) await d.settle(d.mark());
    // The answer lists problems, not the page, so it is not a reading of it.
    const told = this.told;
    const tree = await this.capture({});
    this.told = told ?? this.told;
    const strayed = screens.length > 0 && (await address()) !== from;
    if (elsewhere.length || strayed) {
      this.notes.push(`the page went to another address while its sizes were tried${elsewhere.length ? `, so what is said of ${elsewhere.reverse().join(", ")}px is about that one` : ""}${strayed ? "; it is still there" : ""}`);
    }

    seen.reverse(); // from narrow to wide
    const found = oncePerTrouble(seen.map((s) => ({ name: s.name, lines: s.lines, ids: new Set(s.shown.tree.nodes.map((n) => n.id)) })));
    const out = found.map(({ line, at }) => (at.length < seen.length ? `at ${at.join(", ")}px: ${line}` : line));
    return { trust: TRUST, v: tree.v, issues: out.length ? out.join("\n") : "none found", ...(changes ? { changes } : {}), ...this.takeNote() };
  }

  /** The screens to look at, each once, the widest first: coming back to it at the end is a second look. None: the page as it is. */
  private screens(widths: number[], mobile: boolean, now: Screen): Screen[] {
    const wide = now.device || now.width < 1024 ? DESKTOP : now;
    const all = [...(mobile ? [...MOBILE, ...(widths.some((w) => w >= 1024) ? [] : [wide])] : []), ...widths.map((w) => screenOf(w))];
    // Of two with one name the first counts, so the tablet and not a window as wide.
    return [...new Map(all.reverse().map((s) => [screenName(s), s])).values()].sort((a, b) => b.width - a.width);
  }

  private async issues(d: PageDriver, screen: Screen, touchTarget: number | undefined): Promise<Finding[]> {
    const { width, height, device } = screen;
    const found = await d.evaluate<RawFindings>(`(${CHECK_UI})(${device ? JSON.stringify({ width, height, device, touchTarget }) : "null"})`);
    if (!found) return [];
    const blind = "style sheets from another site cannot be read here, so controls shown only on hover may be missed";
    if (found.unread && !this.notes.includes(blind)) this.notes.push(blind);
    const idOf = new Map([...this.full!.backendIds].map(([id, b]) => [b, id]));
    const handles = await Promise.all(
      found.names.map(async (_n, i) => {
        for (let depth = 0; depth < 6; depth++) {
          const objectId = await d.handle(`(${ISSUE_ELEMENT})(${i}, ${depth})`);
          if (!objectId) return "";
          const { node } = await d.t.send<{ node: { backendNodeId: number } }>("DOM.describeNode", { objectId });
          const id = idOf.get(node.backendNodeId);
          if (id && id !== "root") return depth === 0 ? ` #${id}` : ` in #${id}`;
        }
        return "";
      }),
    );
    // Written by the page, so quoted; the ids are ours.
    const name = (i: number) => `${found.names[i]!.css}${found.names[i]!.text ? ` ${JSON.stringify(found.names[i]!.text)}` : ""}${handles[i]}`;
    return found.issues.map((x) => {
      const what = `${x.kind}: ${x.at.map(name).join(" and ")}`;
      // The numbers differ from screen to screen, the trouble does not.
      return x.at.length ? { key: what, line: `${what} (${x.detail})` } : { key: what + x.detail.replace(/\d+/g, ""), line: what + x.detail };
    });
  }

  // ---- styles ------------------------------------------------------------------------

  /** get_ui_style: how the page looks, or one element in all its states. */
  async style(id?: string): Promise<{ trust: typeof TRUST; style: string; note?: string }> {
    const d = await this.page();
    if (d.adrift) await d.restoreSize();
    await d.settle(d.mark());
    if (id !== undefined) {
      const text = await readElement(d, await d.resolve(this.known(id, "style"), `#${id.replace(/^#/, "")}`));
      return { trust: TRUST, style: text, ...this.takeNote() };
    }
    // The answer tells of the looks, not of the page, so it makes no version to compare with.
    await this.read();
    const { text, notes } = await readPage(d, new Map([...this.full!.backendIds].map(([k, b]) => [b, k])));
    this.notes.push(...notes);
    return { trust: TRUST, style: text, ...this.takeNote() };
  }

  // ---- the browser itself --------------------------------------------------------------

  async go(op: "back" | "forward" | "reload"): Promise<Effect> {
    const d = await this.page();
    const before = { ...this.moment(d), full: undefined };
    if (op === "reload") await d.reload();
    else if (!(await d.history(op === "back" ? -1 : 1))) throw new ActionError(`there is no page to go ${op} to`);
    return this.effect(before);
  }

  async listTabs(): Promise<{ trust: typeof TRUST; tabs: { n: number; url: string; title: string; current?: true }[] }> {
    await this.page();
    if (!this.tabs) return { trust: TRUST, tabs: [{ n: 1, url: await this.driver!.url(), title: "", current: true }] };
    const infos = await this.tabs.describe();
    return {
      trust: TRUST,
      tabs: infos.map((t, i) => ({ n: i + 1, url: t.url, title: t.title.slice(0, 80), ...(t.targetId === this.tab!.targetId ? { current: true as const } : {}) })),
    };
  }

  private async nthTab(n: number | undefined): Promise<Tab> {
    await this.page();
    const tab = this.tabs?.list()[(n ?? 0) - 1];
    if (!tab) throw new ActionError("no tab with that number; use op tabs to list them");
    return tab;
  }

  async selectTab(n: number | undefined): Promise<Effect> {
    this.use(await this.nthTab(n));
    const d = await this.page();
    return this.effect({ ...this.moment(d), full: undefined });
  }

  async closeTab(n: number | undefined): Promise<Effect> {
    const tab = n === undefined ? (await this.page(), this.tab) : await this.nthTab(n);
    if (!tab || !this.tabs) throw new ActionError("this session has a single page that cannot be closed");
    if (!tab.ours) throw new ActionError("that tab was open before this session and is not closed by it");
    await this.tabs.close(tab);
    const d = await this.page();
    this.notes = [];
    return this.effect({ ...this.moment(d), full: undefined });
  }

  async resize(width: number | undefined, height: number | undefined, dark: boolean | undefined): Promise<Effect> {
    const d = await this.page();
    if (width === undefined && dark === undefined) throw new ActionError("resize needs width, or dark");
    if (!this.full) await this.read();
    const before = this.moment(d);
    if (dark !== undefined) await d.t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    if (width !== undefined) {
      const screen = screenOf(width, height);
      await d.resize(screen);
      d.keepSize(screen);
    }
    return this.effect(before);
  }

  /** Console errors, failed requests and dialogs seen on this page so far, and all downloads. */
  async problems(): Promise<{ trust: typeof TRUST; events: string[] }> {
    const d = await this.page();
    return { trust: TRUST, events: this.eventList(d.since(0), "all") };
  }

  /** The address of the page, what the server answered when it was asked for, and what tells this document from the next. */
  async where(): Promise<{ url: string; status?: number; document: number }> {
    const d = await this.page();
    // In one question, and with no answer an error: a page may stop answering at any moment.
    const at = await d.evaluate<[string, number]>("[location.href, performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0]");
    if (!at?.[0]) throw new ActionError("the page did not say where it is");
    return { url: at[0], ...(at[1] ? { status: at[1] } : {}), document: this.ids.generation };
  }

  /**
   * Could someone read one of these texts on the page? Rather yes than no: a
   * page can show what was typed into it in any way, even drawn. What it has from
   * elsewhere is found in any case, split over elements, hidden from screen
   * readers or in a frame, but not in a canvas or an image.
   */
  async shows(texts: string[]): Promise<boolean> {
    const flat = (s: string) => s.replace(/[\s\p{Cf}]+/gu, "").toLowerCase();
    const wanted = texts.map(flat).filter(Boolean);
    if (!wanted.length) return false;
    await this.read();
    if (this.typed.some((t) => t.document === this.ids.generation && wanted.some((w) => flat(t.text).includes(w)))) return true;
    const d = await this.page();
    if (d.frames.mute.size || d.frames.skipped) return true; // not everything was read
    const said = this.full!.tree.nodes.map((n) => `${n.name ?? ""}\0${n.state?.val ?? ""}`);
    const drawn: string[] = [];
    for (const f of d.frames.current) drawn.push(...((await d.evaluate<string[]>(js.ALL_TEXT, f)) ?? []));
    const all = [...said, said.join("").replaceAll("\0", ""), ...drawn].map(flat);
    return all.some((t) => wanted.some((w) => t.includes(w)));
  }

  async screenshot(id?: string): Promise<string> {
    const d = await this.page();
    return d.screenshot(id === undefined ? undefined : this.known(id, "screenshot"), id ?? "the page");
  }
}

/** A target or check that never came true; `pattern` is the agent's own text. */
class NotMetError extends ActionError {
  constructor(message: string, readonly pattern: string) {
    super(message);
  }
}
