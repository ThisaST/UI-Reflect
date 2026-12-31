/**
 * PageDriver — hands and ears for one tab.
 *
 * Hands: real, trusted mouse and keyboard input, aimed at an element (never at
 * coordinates an agent supplies) and checked afterwards, so an action that did
 * not happen is an error and never a quiet "ok".
 *
 * Ears: dialogs, console errors, failed requests and navigations, plus knowing
 * when the page has finished reacting.
 */

import { FrameTracker, type FrameRef } from "@ui-reflect/reflect-web/node";
import type { CDPTransport } from "@ui-reflect/reflect-web";
import { ActionError, OptionError, UnresponsiveError } from "./errors.js";
import * as js from "./in-page.js";
import { parseKeys } from "./keys.js";
import { PIXELS, type Screen } from "./screens.js";

/** How long to wait for a button that is disabled, moving or covered. */
const PATIENCE_MS = 800;
const COMMAND_TIMEOUT_MS = 20_000;
const QUIET_MS = 100;
/** How long to let the page react: to a plain action, and to a page load. */
const REACT_LIMIT_MS = 3_000;
const LOAD_LIMIT_MS = 10_000;
const KEEP_PROBLEMS = 100;
const WORLD = "ui-reflect";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type Pointer = "click" | "dblclick" | "rightclick";

/** How to answer dialogs: `accept`, `dismiss`, or text to type into a prompt. */
export type DialogAnswer = string | undefined;

/** Things that happened on the page, as the agent should hear about them. Page data. */
export interface PageEvent {
  at: number;
  kind: "dialog" | "error" | "download";
  text: string;
}

interface RemoteObject {
  objectId?: string;
  value?: unknown;
  subtype?: string;
  description?: string;
}

interface Located {
  s: "ok" | "gone" | "disabled" | "covered" | "several" | "nobox";
  x: number;
  y: number;
  w: number;
  h: number;
  drag?: boolean;
  /** Another control fills the element; the point is on that one. */
  filled?: boolean;
  /** The point is on the box around a field that cannot be pressed itself. */
  boxed?: boolean;
}

export interface Target {
  objectId: string;
  frame: FrameRef;
  label: string;
}

/** An address without the long tail of parameters that trackers add. */
export function shortUrl(url: string): string {
  if (url.startsWith("data:")) return `${url.slice(0, 40)}…`;
  const at = url.indexOf("?");
  return at === -1 || url.length - at <= 80 ? url : `${url.slice(0, at + 25)}…`;
}

/** Fail instead of waiting forever for a page that has stopped answering. */
export function withTimeouts(t: CDPTransport, ms = COMMAND_TIMEOUT_MS, onTimeout?: (method: string, sessionId?: string) => void): CDPTransport {
  // Chrome never answers what it was asked about a frame that then went away.
  const waiting = new Map<string, Set<(e: Error) => void>>();
  t.on("Target.detachedFromTarget", (p) => {
    const { sessionId } = p as { sessionId: string };
    for (const fail of waiting.get(sessionId) ?? []) fail(new Error("the frame was removed"));
    waiting.delete(sessionId);
  });
  return {
    on: (m, h) => t.on(m, h),
    send: <T>(method: string, params?: Record<string, unknown>, sessionId?: string) =>
      new Promise<T>((resolve, reject) => {
        const done = () => {
          clearTimeout(timer);
          if (sessionId !== undefined) waiting.get(sessionId)?.delete(fail);
        };
        const fail = (e: Error) => (done(), reject(e));
        const timer = setTimeout(() => {
          onTimeout?.(method, sessionId);
          fail(new UnresponsiveError(method, ms, sessionId !== undefined));
        }, ms);
        if (sessionId !== undefined) waiting.set(sessionId, (waiting.get(sessionId) ?? new Set()).add(fail));
        t.send<T>(method, params, sessionId).then((v) => (done(), resolve(v)), fail);
      }),
  };
}

/** How long a page that missed an answer gets to show that it is back. */
const PING_MS = 3000;

export class PageDriver {
  readonly t: CDPTransport;
  readonly frames: FrameTracker;
  /** The page is stuck for good or its process died; only a new tab helps. */
  dead = false;
  /** A command went unanswered. It may have been busy for a while only. */
  private suspect = false;
  /** Where the page is, as Chrome last said; known even when it is stuck. */
  address = "";
  /** The tab was closed; nothing more will happen in it. */
  closed = false;
  private started: Promise<void> | undefined;
  private events: PageEvent[] = [];
  private seq = 0;
  private answer: DialogAnswer;
  private loading = false;
  private requests = new Map<string, number>();
  private urls = new Map<string, string>();
  private chooser: ((backendNodeId: number | undefined, sessionId?: string) => void) | undefined;
  private mouse = { x: 0, y: 0 };

  constructor(private readonly raw: CDPTransport, private readonly timeoutMs?: number) {
    this.t = withTimeouts(raw, timeoutMs, (method, sessionId) => {
      // A server that never answers is not a stuck page, and neither is an
      // advert in a frame: do without that frame from now on.
      if (method === "Page.navigate") void raw.send("Page.stopLoading").catch(() => {});
      else if (sessionId !== undefined) this.frames.drop(sessionId);
      else this.suspect = true;
    });
    this.frames = new FrameTracker(this.t);
  }

  /** Start listening. Safe to call before every use. */
  start(): Promise<void> {
    return (this.started ??= this.listen().catch((e) => {
      if (e instanceof UnresponsiveError) this.dead = true;
      throw e;
    }));
  }

  /** Is the page there? One that missed an answer is asked again. */
  async alive(): Promise<boolean> {
    if (!this.dead && this.suspect) {
      const answer = this.raw.send("Runtime.evaluate", { expression: "1" }).then(() => true, () => false);
      this.dead = !(await Promise.race([answer, sleep(Math.min(PING_MS, this.timeoutMs ?? PING_MS)).then(() => false)]));
      this.suspect = false;
    }
    return !this.dead;
  }

  /** Open a url in a tab that is new and empty, and wait for it. */
  async load(url: string): Promise<void> {
    await this.t.send("Page.navigate", { url });
    await this.firstLoad();
    if (await this.alive()) await this.settle(0);
  }

  private async listen(): Promise<void> {
    const { t } = this;
    const on = <T>(m: string, f: (p: T, sid?: string) => void) => t.on(m, (p, sid) => f((p ?? {}) as T, sid));

    on<{ type: string; message: string }>("Page.javascriptDialogOpening", (p, sid) => {
      // Never leave a dialog open: the page is frozen until it is answered.
      const safe = p.type === "alert" || p.type === "beforeunload";
      const word = this.answer?.trim().toLowerCase();
      const typed = p.type === "prompt" && this.answer !== undefined && word !== "accept" && word !== "dismiss";
      // Only a clear yes is a yes: anything else leaves things as they are.
      const accept = safe || word === "accept" || typed;
      const promptText = typed ? this.answer : undefined;
      void t.send("Page.handleJavaScriptDialog", { accept, ...(promptText !== undefined ? { promptText } : {}) }, sid).catch(() => {});
      const did = p.type === "alert" && !word ? "closed" : accept ? "accepted" : word === "dismiss" ? "dismissed" : 'dismissed; repeat the action with dialog:"accept" to accept it';
      this.note("dialog", `${p.type} (${did})${p.message ? `: ${p.message}` : ""}`);
    });

    on<{ type: string; args: RemoteObject[] }>("Runtime.consoleAPICalled", (p) => {
      if (p.type !== "error" && p.type !== "assert") return;
      this.note("error", `console.${p.type}: ${p.args.map((a) => (a.value !== undefined ? String(a.value) : (a.description ?? ""))).join(" ")}`);
    });
    on<{ exceptionDetails: { text: string; exception?: RemoteObject } }>("Runtime.exceptionThrown", (p) => {
      this.note("error", `uncaught ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
    });

    const WAIT_FOR = new Set(["XHR", "Fetch", "Document", "Script", "Stylesheet"]);
    // A frame from another site gets a process and a session of its own, and
    // may have finished loading before we listen there. Ask it, or wait for ever.
    const documents = new Map<string, string>();
    const frameOf = new Map<string, string>();
    const arrived = (sid: string) => void this.requests.delete(documents.get(frameOf.get(sid) ?? "") ?? "");
    on<{ sessionId: string; targetInfo: { type: string; targetId: string } }>("Target.attachedToTarget", (p) => {
      if (p.targetInfo.type !== "iframe") return;
      frameOf.set(p.sessionId, p.targetInfo.targetId);
      this.foreign.add(p.sessionId);
      if (this.device) for (const sent of this.persona!(p.sessionId)) sent.catch(() => {});
    });
    on<{ sessionId: string }>("Target.detachedFromTarget", (p) => {
      arrived(p.sessionId);
      frameOf.delete(p.sessionId);
      this.foreign.delete(p.sessionId);
    });

    on<{ requestId: string; type?: string; frameId?: string; request: { url: string; method: string } }>("Network.requestWillBeSent", (p) => {
      if (p.type === "Document" && p.frameId) documents.set(p.frameId, p.requestId);
      if (documents.size > 500) documents.delete(documents.keys().next().value!);
      this.urls.set(p.requestId, `${p.request.method} ${shortUrl(p.request.url)}`);
      if (this.urls.size > 500) this.urls.delete(this.urls.keys().next().value!);
      if (WAIT_FOR.has(p.type ?? "")) this.requests.set(p.requestId, ++this.seq);
    });
    on<{ requestId: string; type: string; response: { status: number; url: string; mimeType?: string } }>("Network.responseReceived", (p) => {
      if (p.response.status >= 400) this.note("error", `${this.urls.get(p.requestId) ?? shortUrl(p.response.url)} → ${p.response.status}`);
      // A stream stays open by design; do not wait for its end.
      if (p.response.mimeType === "text/event-stream") this.requests.delete(p.requestId);
    });
    on<{ requestId: string }>("Network.loadingFinished", (p) => void this.requests.delete(p.requestId));
    on<{ requestId: string; canceled?: boolean; errorText: string }>("Network.loadingFailed", (p) => {
      this.requests.delete(p.requestId);
      if (!p.canceled && p.errorText !== "net::ERR_ABORTED") this.note("error", `${this.urls.get(p.requestId) ?? "request"} failed: ${p.errorText}`);
    });

    const main = (frameId: string, sid?: string) => !sid && (!this.frames.mainFrame.frameId || frameId === this.frames.mainFrame.frameId);
    on<{ frameId: string }>("Page.frameStartedLoading", (p, sid) => {
      if (main(p.frameId, sid)) this.loading = true;
    });
    on<{ frameId: string }>("Page.frameStoppedLoading", (p, sid) => {
      if (main(p.frameId, sid)) this.loading = false;
    });
    on("Page.domContentEventFired", (_p, sid) => {
      if (!sid) this.loading = false;
      else arrived(sid);
    });
    on<{ frameId: string; url: string }>("Page.navigatedWithinDocument", (p, sid) => {
      if (main(p.frameId, sid)) this.address = p.url;
    });
    on<{ frame: { id: string; parentId?: string; url?: string; urlFragment?: string } }>("Page.frameNavigated", (p, sid) => {
      if (p.frame.parentId || sid) return;
      this.frames.mainFrame.frameId = p.frame.id;
      this.address = (p.frame.url ?? "") + (p.frame.urlFragment ?? "");
      // Requests of the page we left will never report back.
      for (const [id, at] of this.requests) if (at < this.seq) this.requests.delete(id);
    });
    on<{ backendNodeId?: number }>("Page.fileChooserOpened", (p, sid) => {
      if (this.chooser) this.chooser(p.backendNodeId, sid);
      else this.note("dialog", 'file chooser (not opened; use action "upload" with files on the same id)');
    });
    on<{ suggestedFilename?: string }>("Page.downloadWillBegin", (p) => this.note("download", p.suggestedFilename ?? "file"));
    on("Inspector.targetCrashed", (_p, sid) => {
      if (!sid) this.dead = true;
    });

    const domains = (sid?: string) =>
      Promise.all([
        ...["Page.enable", "Runtime.enable", "Network.enable"].map((m) => t.send(m, {}, sid)),
        t.send("Page.addScriptToEvaluateOnNewDocument", { source: js.EARLY, worldName: WORLD, runImmediately: true }, sid).catch(() => {}),
      ]);
    this.frames.onSession(async (sid) => {
      await domains(sid);
      const r = await t.send<{ result: RemoteObject }>("Runtime.evaluate", { expression: "document.readyState", returnByValue: true }, sid).catch(() => undefined);
      if (r && r.result.value !== "loading") arrived(sid);
    });
    await domains();
    await this.frames.start();
    // Optional extras: an old or embedded Chrome may lack them.
    await Promise.all([
      // The page believes it is focused and visible, so timers and animation
      // frames keep running while another tab is in front.
      t.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}),
      t.send("Page.setInterceptFileChooserDialog", { enabled: true }).catch(() => {}),
      t.send<{ frameTree?: { frame: { id: string; url?: string; urlFragment?: string } } }>("Page.getFrameTree").then((r) => {
        if (!r.frameTree) return;
        this.frames.mainFrame.frameId = r.frameTree.frame.id;
        this.address ||= (r.frameTree.frame.url ?? "") + (r.frameTree.frame.urlFragment ?? "");
      }),
    ]);
  }

  private note(kind: PageEvent["kind"], text: string): void {
    const clean = text.replace(/\s+/g, " ").trim();
    this.events.push({ at: ++this.seq, kind, text: clean.length > 300 ? `${clean.slice(0, 299)}…` : clean });
    if (this.events.length > KEEP_PROBLEMS) this.events.shift();
  }

  /** A point in time, for `since`. */
  mark(): number {
    return ++this.seq;
  }

  since(mark: number): PageEvent[] {
    return this.events.filter((e) => e.at > mark);
  }

  /** How dialogs that open from now on are answered. */
  answerDialogsWith(answer: DialogAnswer): void {
    this.answer = answer;
  }

  // ---- reaching elements ---------------------------------------------------

  /** Resolve an (encoded) backendNodeId to a handle in our isolated world. */
  async resolve(encoded: number, label: string, ownWorld = true): Promise<Target> {
    const at = this.frames.decode(encoded);
    const gone = () => new ActionError(`${label} is no longer on the page (it was removed or re-created); take a new snapshot or diff to get its current id`);
    if (!at) throw gone();
    const contextId = ownWorld ? await this.world(at.frame) : undefined;
    try {
      const { object } = await this.t.send<{ object: RemoteObject }>(
        "DOM.resolveNode",
        { backendNodeId: at.backendNodeId, ...(contextId !== undefined ? { executionContextId: contextId } : {}) },
        at.frame.sessionId,
      );
      if (object.objectId) {
        const target = { objectId: object.objectId, frame: at.frame, label };
        // Chrome keeps removed nodes for a while, and they would take input silently.
        if ((await this.call<boolean>(target, js.CONNECTED)).value !== false) return target;
      }
    } catch (e) {
      if (e instanceof UnresponsiveError) throw e;
    }
    throw gone();
  }

  private async world(frame: FrameRef): Promise<number | undefined> {
    if (!frame.frameId) return undefined;
    const r = await this.t
      .send<{ executionContextId?: number }>("Page.createIsolatedWorld", { frameId: frame.frameId, worldName: WORLD }, frame.sessionId)
      .catch((e) => {
        if (e instanceof UnresponsiveError) throw e;
        return {} as { executionContextId?: number };
      });
    return r.executionContextId;
  }

  /** Call one of our in-page functions on an element. */
  async call<T>(target: Target, fn: string, args: unknown[] = [], byValue = true): Promise<{ value: T; objectId?: string }> {
    const r = await this.t.send<{ result?: RemoteObject; exceptionDetails?: { text: string } }>(
      "Runtime.callFunctionOn",
      {
        objectId: target.objectId,
        functionDeclaration: fn,
        arguments: args.map((value) => ({ value })),
        returnByValue: byValue,
        awaitPromise: true,
      },
      target.frame.sessionId,
    );
    if (r.exceptionDetails) throw new ActionError(`${target.label}: this page interferes with the tool's own check; nothing is known about the result`);
    return { value: r.result?.value as T, objectId: r.result?.objectId };
  }

  /** Evaluate one of our expressions in the main frame, isolated from the page. */
  async evaluate<T>(expression: string, frame: FrameRef = this.frames.mainFrame): Promise<T | undefined> {
    const contextId = await this.world(frame);
    const r = await this.t.send<{ result?: RemoteObject; exceptionDetails?: unknown }>(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true, ...(contextId !== undefined ? { contextId } : {}) },
      frame.sessionId,
    );
    if (r.exceptionDetails) throw new ActionError("this page interferes with the tool's own check, so it could not be made");
    return r.result?.value as T | undefined;
  }

  /** Encoded backendNodeIds of the element in the way and its ancestors. */
  private async coverOf(target: Target): Promise<number[]> {
    const out: number[] = [];
    for (let depth = 0; depth < 12; depth++) {
      const { objectId } = await this.call(target, js.COVER, [depth], false);
      if (!objectId) break;
      const { node } = await this.t.send<{ node: { backendNodeId: number } }>("DOM.describeNode", { objectId }, target.frame.sessionId);
      out.push(this.frames.encode(target.frame, node.backendNodeId));
    }
    return out;
  }

  /** `name` turns the element in the way into words the agent can use. */
  private async locate(target: Target, needEnabled: boolean, name: (ids: number[]) => string, strict = false): Promise<{ x: number; y: number; drag: boolean; filledBy?: string; boxed?: boolean } | undefined> {
    const { value: at } = await this.call<Located | undefined>(target, js.LOCATE, [needEnabled, PATIENCE_MS, strict]);
    if (!at) throw new ActionError(`${target.label}: could not be located on the page`);
    if (at.s === "gone") throw new ActionError(`${target.label} is no longer on the page (it was removed or re-created); take a new snapshot or diff to get its current id`);
    if (at.s === "disabled") throw new ActionError(`${target.label} is disabled; nothing was done`);
    if (at.s === "several") throw new ActionError(`${target.label} is made up of other controls and has no spot of its own to press; nothing was done. Act on the one you mean, such as ${name(await this.coverOf(target))}`);
    if (at.s === "covered") throw new ActionError(`${target.label} is covered by ${name(await this.coverOf(target))}; nothing was done. Close or move what is in front first`);
    if (at.s === "nobox") return undefined;

    const filledBy = at.filled ? name(await this.coverOf(target)) : undefined;
    let point = { x: at.x, y: at.y };
    if (target.frame.parent) {
      point = await this.frames.toPage(target.frame, at.x, at.y, { w: at.w, h: at.h });
      // The frame cannot see what the page has put on top of it.
      let top = target.frame;
      while (top.parent?.parent) top = top.parent;
      const owner = await this.resolve(this.frames.encode(top.parent!, top.ownerBackendId!), target.label);
      const { value: shown } = await this.call<boolean>(owner, js.SHOWN_AT, [point.x, point.y]);
      if (shown === false) throw new ActionError(`${target.label} is covered by ${name(await this.coverOf(owner))}; nothing was done. Close or move what is in front first`);
    }
    return { ...point, drag: !!at.drag, filledBy, boxed: at.boxed };
  }

  // ---- hands ----------------------------------------------------------------

  private async mouseEvent(type: string, at: { x: number; y: number }, extra: Record<string, unknown> = {}): Promise<void> {
    this.mouse = { x: at.x, y: at.y };
    await this.t.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, ...extra });
  }

  /** Returns a note when the click could not be made the ordinary way. */
  async pointer(encoded: number, label: string, kind: Pointer, name: (ids: number[]) => string): Promise<string | undefined> {
    return this.pressOn(await this.resolve(encoded, label), kind, name);
  }

  private async pressOn(target: Target, kind: Pointer, name: (ids: number[]) => string): Promise<string | undefined> {
    const { label } = target;
    if (kind === "click") {
      const picked = await this.pick(target, undefined);
      if (picked === "ok") return undefined;
      if (picked === "opened") return "a native dropdown: its options are in the snapshot. Use type with the option's label, or click the option's id";
    }
    const at = await this.locate(target, kind !== "rightclick", name, kind !== "rightclick");
    if (!at) {
      if (kind !== "click") throw new ActionError(`${label} has no visible box to point at; nothing was done`);
      await this.call(target, js.SCRIPT_CLICK);
      return "this element has no visible box, so it was clicked by script; a person could not click it";
    }
    const button = kind === "rightclick" ? "right" : "left";
    const buttons = kind === "rightclick" ? 2 : 1;
    await this.mouseEvent("mouseMoved", at);
    for (let n = 1; n <= (kind === "dblclick" ? 2 : 1); n++) {
      await this.mouseEvent("mousePressed", at, { button, buttons, clickCount: n });
      await this.mouseEvent("mouseReleased", at, { button, buttons: 0, clickCount: n });
    }
    await this.checkLanded(target, name);
    if (at.boxed && !(await this.call<boolean>(target, js.FIELD_TOOK_PRESS).catch(() => ({ value: true }))).value) {
      return `${label} lies under something else in its own box; that was pressed, but the field did not react, so check that it did what you wanted`;
    }
    return at.filledBy && `this pressed ${at.filledBy}, which is what ${label} consists of`;
  }

  /** Throw unless the press that was just made reached its target. */
  private async checkLanded(target: Target, name: (ids: number[]) => string): Promise<void> {
    let landed: boolean | null;
    try {
      landed = (await this.call<boolean | null>(target, js.LANDED)).value;
    } catch (e) {
      if (e instanceof ActionError) throw e;
      return; // the press replaced the document, so it certainly did something
    }
    if (landed === true) return;
    const hit = landed === false ? name(await this.coverOf(target).catch(() => [])) : "something else on the page (perhaps in a frame)";
    throw new ActionError(`${target.label} moved or was covered at the last moment, and ${hit} received the press instead; check the page before trying again`);
  }

  async hover(encoded: number, label: string, name: (ids: number[]) => string): Promise<void> {
    const at = await this.locate(await this.resolve(encoded, label), false, name);
    if (!at) throw new ActionError(`${label} has no visible box to point at; nothing was done`);
    await this.mouseEvent("mouseMoved", at);
  }

  /** Answers false when the page did not take the drop (it may have acted on the drag all the same). */
  async drag(from: number, to: number, labels: [string, string], name: (ids: number[]) => string): Promise<boolean> {
    const source = await this.resolve(from, labels[0]);
    const dest = await this.resolve(to, labels[1]);
    // Look at the destination first: the look that must be fresh is the source's.
    const none = (l: string) => new ActionError(`${l} has no visible box to point at; nothing was done`);
    if (!(await this.locate(dest, false, name))) throw none(labels[1]);
    const a = await this.locate(source, true, name);
    if (!a) throw none(labels[0]);

    let data: unknown;
    const off = this.t.on("Input.dragIntercepted", (p) => (data = (p as { data: unknown }).data));
    if (a.drag) await this.t.send("Input.setInterceptDrags", { enabled: true });
    let down = false;
    try {
      await this.mouseEvent("mouseMoved", a);
      await this.mouseEvent("mousePressed", a, { button: "left", buttons: 1, clickCount: 1 });
      down = true;
      await this.checkLanded(source, name);
      if (a.drag) await this.call(dest, js.WATCH_DROP);
      const move = (x: number, y: number) => this.mouseEvent("mouseMoved", { x, y }, { button: "left", buttons: 1 });
      // Small first moves get past the threshold most drag libraries use.
      for (const d of [3, 8, 12]) await move(a.x + d / 2, a.y + d);
      if (a.drag) for (let i = 0; i < 10 && !data; i++) await sleep(20);
      // Picking the source up may have scrolled or reflowed the page.
      const b = await this.locate(dest, false, name);
      if (!b) throw none(labels[1]);
      for (let i = 1; i <= 8; i++) {
        const x = a.x + ((b.x - a.x) * i) / 8;
        const y = a.y + ((b.y - a.y) * i) / 8;
        if (data) await this.t.send("Input.dispatchDragEvent", { type: i === 1 ? "dragEnter" : "dragOver", x, y, data });
        else await move(x, y);
        await sleep(16);
      }
      if (data) await this.t.send("Input.dispatchDragEvent", { type: "drop", x: b.x, y: b.y, data });
      else await move(b.x, b.y);
      await this.mouseEvent("mouseReleased", b, { button: "left", buttons: 0, clickCount: 1 });
      down = false;
      if (data) {
        const dropped = await this.call<boolean>(dest, js.DROPPED).catch((e) => {
          if (e instanceof ActionError) throw e;
          return { value: true };
        });
        return dropped.value !== false;
      }
      return true;
    } finally {
      off();
      if (down) await this.mouseEvent("mouseReleased", this.mouse, { button: "left", buttons: 0, clickCount: 1 }).catch(() => {});
      if (a.drag) await this.t.send("Input.setInterceptDrags", { enabled: false }).catch(() => {});
    }
  }

  private async pick(target: Target, text: string | undefined): Promise<string | null> {
    const { value } = await this.call<string | null>(target, js.PICK_OPTION, text === undefined ? [] : [text]);
    if (value === "no-match" || value === "disabled") throw new OptionError(target.label, value);
    return value;
  }

  /**
   * Choose from a dropdown a library draws itself (Radix, MUI and the like) as a
   * person does: open it, press the option, see that it is shown. Undefined when
   * the target is no such dropdown.
   */
  private async choose(target: Target, text: string, name: (ids: number[]) => string): Promise<{ note?: string } | undefined> {
    const { label } = target;
    const { value: list } = await this.call<{ open: boolean; shows: string } | "disabled" | null>(target, js.LIST_TRIGGER);
    if (!list) return undefined;
    if (list === "disabled") throw new OptionError(label, "disabled");
    const want = text.replace(/\s+/g, " ").trim();
    if (!want) throw new ActionError(`${label} is a dropdown and cannot be cleared by typing; nothing was changed. Click it and look for an option that does`);
    if (!list.open && list.shows === want) return {};
    if (!list.open) await this.pressOn(target, "click", name);
    const { value: found } = await this.call<"found" | "already" | "several" | "disabled" | "no-match" | "no-list">(target, js.LIST_OPTION, [want, list.open]);
    const open = "; nothing was chosen and the list may still be open. Look at the page and click the option you mean";
    if (found === "already") return { note: "that option was chosen already, so it was left alone; the list is open" };
    if (found === "disabled") throw new ActionError(`${label}: that option is disabled${open}`);
    if (found === "several") throw new ActionError(`${label}: several options have that label${open}`);
    if (found === "no-match") throw new ActionError(`${label}: no option with that label is shown (a long list may draw only a part)${open}`);
    if (found === "no-list") throw new ActionError(`${label} is not a text field, and no list of options was seen to open${open}`);
    const { objectId } = await this.call(target, js.LIST_FOUND, [], false);
    if (!objectId) throw new ActionError(`${label}: the option went away${open}`);
    await this.pressOn({ ...target, objectId, label: `the option in ${label}` }, "click", name);
    const shown = await this.call<boolean>(target, js.LIST_SHOWS).catch((e) => {
      if (e instanceof ActionError) throw e;
      return { value: true }; // choosing led to another page
    });
    return shown.value ? {} : { note: `the option was pressed, but ${label} does not show it; check that it was chosen` };
  }

  /** Put text in a field, or choose the option with that label. Returns a note when it did not go quite as asked. */
  async type(encoded: number, label: string, text: string, name: (ids: number[]) => string): Promise<string | undefined> {
    const target = await this.resolve(encoded, label);
    if ((await this.pick(target, text)) === "ok") return undefined;
    const { value: state } = await this.call<string | undefined>(target, js.FILL, [text]);
    switch (state) {
      case "set":
        return undefined;
      case "insert":
        break;
      case "gone":
        throw new ActionError(`${label} is no longer on the page (it was removed or re-created); take a new snapshot or diff to get its current id`);
      case "disabled":
        throw new ActionError(`${label} is disabled; nothing was typed`);
      case "readonly": {
        const chosen = await this.choose(target, text, name);
        if (chosen) return chosen.note;
        throw new ActionError(`${label} is read-only; nothing was typed`);
      }
      case "no-focus":
        throw new ActionError(`${label} did not take keyboard focus (something on the page may be holding it, such as an open dialog); nothing was typed`);
      case "file":
        throw new ActionError(`${label} is a file field; use action "upload" with files`);
      case "bad-date":
      case "bad-time":
      case "bad-month":
      case "bad-week":
      case "bad-datetime-local":
      case "bad-range":
      case "bad-color": {
        const want = { date: "YYYY-MM-DD", time: "HH:MM", month: "YYYY-MM", week: "YYYY-Www", "datetime-local": "YYYY-MM-DDTHH:MM", range: "a number within its min, max and step", color: "#rrggbb" };
        const kind = state.slice(4) as keyof typeof want;
        throw new ActionError(`${label} is a ${kind} field and cannot hold that text; nothing was changed. Use ${want[kind]}`);
      }
      default: {
        const chosen = await this.choose(target, text, name);
        if (chosen) return chosen.note;
        throw new ActionError(`${label} is not a text field; nothing was typed. If it opens a list, click it and then click the option`);
      }
    }
    if (text === "") await this.press("Delete");
    else {
      await this.t.send("Input.insertText", { text });
      // Some pages act on keyup only. Press the last key once more without its
      // text: the page sees the key and the finished value, and one input event.
      const last = /[ -~]$/.exec(text)?.[0];
      // Only while the field has the keyboard: a full code box passes it on.
      if (last !== undefined && (await this.call<boolean>(target, js.FIELD_FOCUSED).catch(() => ({ value: false }))).value) {
        const { down, up } = parseKeys(last);
        await this.t.send("Input.dispatchKeyEvent", { ...down, type: "rawKeyDown", text: undefined });
        await this.t.send("Input.dispatchKeyEvent", up);
      }
    }
    const { value: holds } = await this.call<string | { unchanged: true; stopped: boolean } | null>(target, js.FIELD_VALUE, [text]).catch((e) => {
      if (e instanceof ActionError) throw e;
      return { value: null }; // typing led to another page
    });
    if (holds && typeof holds === "object") {
      throw new ActionError(
        holds.stopped
          ? `${label} did not take the text within 1.5 s; the page handles typing here itself, so look again before you retry`
          : `${label} did not take the text (the field's own rules refused it); it holds what it held before`,
      );
    }
    const same = (s: string) => s.replace(/\r\n/g, "\n").replace(/\u00a0/g, " ").trim();
    return typeof holds === "string" && same(holds) !== same(text) ? "the field does not hold exactly what was typed (the page or the field's own rules changed it)" : undefined;
  }

  async focus(encoded: number, label: string): Promise<void> {
    const { value } = await this.call<string | undefined>(await this.resolve(encoded, label), js.FOCUS);
    if (value === "gone") throw new ActionError(`${label} is no longer on the page (it was removed or re-created); take a new snapshot or diff to get its current id`);
    if (value === "no-focus") throw new ActionError(`${label} cannot take keyboard focus; no key was pressed`);
  }

  /** Press a key or chord, such as `Enter`, `Shift+Tab` or `Control+a`. */
  async press(keys: string): Promise<void> {
    const { down, up } = parseKeys(keys);
    await this.t.send("Input.dispatchKeyEvent", down);
    await this.t.send("Input.dispatchKeyEvent", up);
  }

  async upload(encoded: number, label: string, files: string[], name: (ids: number[]) => string): Promise<void> {
    const target = await this.resolve(encoded, label);
    const { objectId } = await this.call(target, js.FILE_INPUT, [], false);
    const check = async (input: Target) => {
      const { value: rules } = await this.call<{ disabled: boolean; many: boolean } | null>(input, js.FILE_RULES);
      if (rules?.disabled) throw new ActionError(`${label} is disabled; no file was chosen`);
      if (rules && !rules.many && files.length > 1) throw new ActionError(`${label} takes one file only; no file was chosen`);
    };
    if (objectId) {
      await check({ ...target, objectId });
      await this.t.send("DOM.setFileInputFiles", { files, objectId }, target.frame.sessionId);
      return;
    }
    // A styled button that opens the chooser itself: press it and answer that.
    const opened = new Promise<[number | undefined, string | undefined]>((r) => (this.chooser = (id, sid) => r([id, sid])));
    try {
      await this.pointer(encoded, label, "click", name);
      const got = await Promise.race([opened, sleep(2000)]);
      if (!got?.[0]) throw new ActionError(`${label} is not a file field and clicking it opened no file chooser; no file was chosen`);
      const { object } = await this.t.send<{ object: RemoteObject }>("DOM.resolveNode", { backendNodeId: got[0] }, got[1]);
      await check({ ...target, objectId: object.objectId!, frame: { ...target.frame, sessionId: got[1] } });
      await this.t.send("DOM.setFileInputFiles", { files, backendNodeId: got[0] }, got[1]);
    } finally {
      this.chooser = undefined;
    }
  }

  /** Scroll the box around an element, or the page. Says whether it moved. */
  async scroll(encoded: number | undefined, label: string, how: string | undefined): Promise<boolean> {
    if (how === undefined) {
      await this.call(await this.resolve(encoded!, label), "function(){(this.nodeType===1?this:this.parentElement).scrollIntoView({block:'center',behavior:'instant'})}");
      return true;
    }
    if (encoded !== undefined) return !!(await this.call<boolean>(await this.resolve(encoded, label), js.SCROLL_BY, [how])).value;
    return !!(await this.evaluate<boolean>(`(${js.SCROLL_BY}).call(document.documentElement, ${JSON.stringify(how)})`));
  }

  // ---- waiting ---------------------------------------------------------------

  private waiting(since: number): number {
    let n = 0;
    for (const at of this.requests.values()) if (at > since) n++;
    return n;
  }

  /**
   * Wait until the page has finished reacting to what happened after `since`:
   * its load is done, the requests it started have answered, and the DOM is
   * still. Returns how many requests were left running when time ran out.
   */
  async settle(since: number): Promise<number> {
    const start = Date.now();
    const over = () => this.closed || Date.now() - start > (this.loading ? LOAD_LIMIT_MS : REACT_LIMIT_MS);
    for (;;) {
      const seq = this.seq;
      await this.evaluate(`(${js.QUIET})(${QUIET_MS}, 600)`).catch((e) => {
        if (e instanceof ActionError) throw e;
        return sleep(50); // the document was replaced under us
      });
      while ((this.loading || this.waiting(since) > 0) && !over()) await sleep(20);
      if (over() || (seq === this.seq && !this.loading)) return this.waiting(since);
    }
  }

  /** Give a page that has not reacted yet a little longer. */
  async nextChange(ms: number): Promise<boolean> {
    return (await this.evaluate<boolean>(`(${js.NEXT_CHANGE})(${ms})`).catch(() => true)) ?? false;
  }

  /** For a tab that just opened: wait until it has loaded something. */
  async firstLoad(): Promise<void> {
    const limit = Date.now() + LOAD_LIMIT_MS;
    const blank = Date.now() + 1000;
    while (Date.now() < limit && !this.closed) {
      const at = await this.evaluate<[string, string]>("[location.href, document.readyState]").catch(() => undefined);
      if (at && at[1] !== "loading" && (at[0] !== "about:blank" || Date.now() > blank)) return;
      await sleep(40);
    }
  }

  async url(): Promise<string> {
    return (await this.evaluate<string>("location.href").catch(() => undefined)) ?? "";
  }

  /** Go back or forward. False when there is nowhere to go. */
  async history(delta: number): Promise<boolean> {
    const h = await this.t.send<{ currentIndex: number; entries: { id: number }[] }>("Page.getNavigationHistory");
    const to = h.entries[h.currentIndex + delta];
    if (!to) return false;
    this.loading = true;
    await this.t.send("Page.navigateToHistoryEntry", { entryId: to.id });
    // Restored from the back/forward cache there is no load; do not wait for one.
    setTimeout(() => void (this.waiting(0) === 0 && (this.loading = false)), 500).unref();
    return true;
  }

  /** The size asked for with `browser`, to come back to. */
  private size: Screen | undefined;
  /** What the page is shown on right now. */
  private device: Screen["device"];
  /** A change of screen that was not answered: nobody knows what the page is shown on. */
  adrift = false;
  private persona: ((sessionId?: string) => Promise<unknown>[]) | undefined;
  /** Sessions of frames from another site; what is emulated does not reach them by itself. */
  private readonly foreign = new Set<string>();

  /** The emulated screen that stays, if one was asked for. */
  get screen(): Screen | undefined {
    return this.size;
  }

  /**
   * Emulate a screen until {@link restoreSize}. `dense` adds a phone's fine
   * pixels. Chrome then draws frames from another site several times too narrow
   * and misses clicks in them, so that is only for a look, and not with such frames.
   */
  async resize({ width, height, device }: Screen, dense = false): Promise<void> {
    await this.show(device, "Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: device && dense && !this.foreign.size ? PIXELS[device] : 0,
      mobile: device !== undefined,
      ...(device ? { screenWidth: width, screenHeight: height, screenOrientation: width > height ? { type: "landscapePrimary", angle: 90 } : { type: "portraitPrimary", angle: 0 } } : {}),
    });
  }

  /** Make a size the one to come back to. */
  keepSize(size: Screen): void {
    this.size = size;
  }

  async restoreSize(): Promise<void> {
    if (this.size) await this.resize(this.size);
    else await this.show(undefined, "Emulation.clearDeviceMetricsOverride", {});
  }

  private async show(device: Screen["device"], method: string, metrics: Record<string, unknown>): Promise<void> {
    if (this.adrift || device !== this.device) await this.prepare(device);
    const persona = this.adrift || device !== this.device ? this.persona! : () => [];
    this.adrift = true;
    // All at once: a page that is stuck still gets every one of them when it is back.
    await Promise.all([...persona(), ...[...this.foreign].flatMap((sid) => persona(sid).map((p) => p.catch(() => {}))), this.t.send(method, metrics)]);
    this.device = device;
    this.adrift = false;
    // The page hears of its new size with the next frame it draws, which on a
    // busy machine is later than the answer. One that draws none is not waited for.
    await this.evaluate("new Promise((r) => { setTimeout(r, 1000); requestAnimationFrame(() => requestAnimationFrame(() => r())); })").catch(() => {});
  }

  /** Touch instead of a mouse (so no hover), and the browser name that goes with it. */
  private async prepare(device: Screen["device"]): Promise<void> {
    const version = device && ((await this.t.send<{ product: string }>("Browser.getVersion")).product.match(/\d+/)?.[0] ?? "150");
    const name = device
      ? {
          userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 ${device === "phone" ? "Mobile " : ""}Safari/537.36`,
          platform: "Linux armv81",
          userAgentMetadata: { platform: "Android", platformVersion: "10", architecture: "", model: "", mobile: device === "phone" },
        }
      : { userAgent: "" };
    this.persona = (sid) => [
      this.t.send("Emulation.setTouchEmulationEnabled", device ? { enabled: true, maxTouchPoints: 5 } : { enabled: false }, sid),
      this.t.send("Emulation.setUserAgentOverride", name, sid),
    ];
  }

  /** The handle of the object an expression of ours evaluates to. */
  async handle(expression: string): Promise<string | undefined> {
    const contextId = await this.world(this.frames.mainFrame);
    const r = await this.t.send<{ result?: RemoteObject }>("Runtime.evaluate", { expression, ...(contextId !== undefined ? { contextId } : {}) });
    return r.result?.objectId;
  }

  /**
   * A picture of the visible page, or of one element, as base64 PNG. One pixel
   * for each point of the window, also on a dense display: a model pays by the
   * pixel, and twice as many each way cost it three to four times as much.
   */
  async screenshot(encoded: number | undefined, label: string): Promise<string> {
    let box: { x: number; y: number; w: number; h: number } | undefined;
    if (encoded !== undefined) {
      const target = await this.resolve(encoded, label);
      const { value: b } = await this.call<{ x: number; y: number; w: number; h: number; iw: number; ih: number }>(
        target,
        `async function(){ const e = this.nodeType === 1 ? this : this.parentElement; e.scrollIntoView({ block: "center", behavior: "instant" });
          await new Promise((r) => setTimeout(r, 50)); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, iw: innerWidth, ih: innerHeight }; }`,
      );
      if (!b.w || !b.h) throw new ActionError(`${label} has no visible box to take a picture of`);
      const at = target.frame.parent ? await this.frames.toPage(target.frame, b.x, b.y, { w: b.iw, h: b.ih }) : b;
      const pad = 8;
      box = { x: at.x - pad, y: at.y - pad, w: b.w + 2 * pad, h: Math.min(b.h + 2 * pad, 2000) };
    }
    const { cssVisualViewport: v } = await this.t.send<{ cssVisualViewport: { pageX: number; pageY: number; clientWidth: number; clientHeight: number; scale: number; zoom?: number } }>("Page.getLayoutMetrics");
    // The browser's own zoom is part of the ratio, but not of the display.
    const zoom = v.zoom ?? 1;
    const win = await this.evaluate<{ w: number; h: number; ratio: number }>("({ w: innerWidth, h: innerHeight, ratio: devicePixelRatio })");
    const density = (win?.ratio ?? zoom) / zoom;
    // The visual viewport leaves out scrollbars that take room; the window has them.
    const { w, h } = win && v.scale === 1 ? win : { w: v.clientWidth, h: v.clientHeight };
    // The clip counts from the top of the document, not of the window, and in zoomed pixels.
    const clip = (x: number, y: number, width: number, height: number, scale: number) => ({ x: Math.max(0, x + v.pageX) * zoom, y: Math.max(0, y + v.pageY) * zoom, width: width * zoom, height: height * zoom, scale: scale / density });
    const { data } = await this.t.send<{ data: string }>("Page.captureScreenshot", {
      format: "png",
      ...(box
        ? { clip: clip(box.x, box.y, box.w, box.h, 1), captureBeyondViewport: true }
        : // A phone shows a page that is too wide for it smaller; so does the picture.
          density !== 1 && { clip: clip(0, 0, w, h, v.scale) }),
    });
    return data;
  }

  async reload(): Promise<void> {
    this.loading = true;
    await this.t.send("Page.reload");
  }
}
