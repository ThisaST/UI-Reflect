/**
 * ReflectSession — the stateful bridge between the MCP tools and one browser
 * session. Owns the snapshot store, the element resolver, and navigation
 * tracking. The CDPTransport is injected, so the whole session is testable with
 * a fake transport (no live browser required).
 *
 * SECURITY: every result that carries page content is wrapped in
 * `{ trust: "untrusted-page-content", ... }`. Page content NEVER appears in tool
 * descriptions or thrown error messages — those are trusted context.
 */

import { sentinelParent, serializeText, type TextMode, type UINode, type UITree } from "@ui-reflect/schema";
import { ElementResolver, StableIds, type CDPTransport } from "@ui-reflect/reflect-web";
import { reflectPage } from "@ui-reflect/reflect-web/node";
import { SnapshotStore, type ResetReason } from "./snapshot-store.js";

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
}

export type Action = "click" | "type" | "scroll" | "submit";

/** A native dropdown could not be set to the requested option. */
export class OptionError extends Error {
  constructor(id: string, reason: "no-match" | "disabled") {
    // No page content: the option labels are in the snapshot the agent holds.
    super(
      reason === "disabled"
        ? `${id}: that dropdown or option is disabled; nothing was changed`
        : `${id}: no option with that label or value; nothing was changed. The options are listed under the dropdown in the snapshot`,
    );
    this.name = "OptionError";
  }
}

/**
 * Runs in the page. A native `<select>` ignores both `option.click()` and
 * `Input.insertText` (whose text then lands in the last edited field), so set
 * the option directly and fire the events a user's choice would.
 *
 * With `text`, picks the option with that label or value. Without it (a click),
 * `this` must be the option itself. Returns null for anything else.
 */
const PICK_OPTION = `function(text){
  const select = this.closest && this.closest("select");
  const byClick = text === undefined;
  if (!select || (byClick && this.localName !== "option")) return null;
  let option = this;
  if (!byClick) {
    const want = text.trim(), options = [...select.options];
    const find = (test) => { const hits = options.filter(test); return hits.find((o) => !o.matches(":disabled")) || hits[0]; };
    option = find((o) => o.label.trim() === want) || find((o) => o.value === want) ||
      find((o) => o.label.trim().toLowerCase() === want.toLowerCase());
    if (!option) return "no-match";
  }
  if (select.matches(":disabled") || option.matches(":disabled")) return "disabled";
  select.scrollIntoView({block:"center"});
  select.focus();
  if (select.multiple && byClick) option.selected = !option.selected;
  else if (option.selected && select.selectedOptions.length === 1) return "ok";
  else select.selectedIndex = option.index;
  select.dispatchEvent(new Event("input", {bubbles:true, composed:true}));
  select.dispatchEvent(new Event("change", {bubbles:true}));
  return "ok";
}`;

export class UnknownElementError extends Error {
  constructor(public readonly id: string) {
    // No page content — just the id, which the agent already holds.
    super(`element id not present in the current snapshot: ${id}`);
    this.name = "UnknownElementError";
  }
}

export class ReflectSession {
  private store = new SnapshotStore();
  private resolver = new ElementResolver();
  /** Keeps a node's id the same from one capture to the next. */
  private ids = new StableIds();
  private navWired = false;
  /**
   * Parent ids whose `…×N more` collapse the agent has lifted by acting on the
   * sentinel. Cleared on main-frame navigation: an id never outlives its page.
   */
  private expanded = new Set<string>();

  constructor(private readonly transport: CDPTransport) {}

  /** Subscribe to main-frame navigations (diffs across them reset). */
  private wireNavigation(): void {
    if (this.navWired) return;
    this.navWired = true;
    this.transport.on("Page.frameNavigated", (params) => {
      const frame = (params as { frame?: { parentId?: string } })?.frame;
      // Only the main frame (no parent) invalidates the whole session.
      if (frame && !frame.parentId) {
        this.store.markNavigated();
        this.resolver.invalidateAll();
        this.ids.navigated();
        this.expanded.clear();
      }
    });
  }

  private async capture(args: SnapshotArgs): Promise<UITree> {
    this.wireNavigation();
    const { tree, backendIds } = await reflectPage(this.transport, {
      url: args.url,
      spatial: args.spatial,
      settleMs: args.url ? 500 : 0,
      expand: this.expanded,
      ids: this.ids,
    });
    const v = this.store.record(tree, backendIds);
    this.resolver.update(backendIds, v);
    return this.store.current!.tree;
  }

  /** get_ui_snapshot — full compact IR of the current (or navigated) page. */
  async snapshot(args: SnapshotArgs = {}): Promise<SnapshotEnvelope> {
    const tree = await this.capture(args);
    // Compact text format with #id handles on actionable nodes — the token
    // savings that beat ARIA live here (see docs/schema-spec.md, Phase 4).
    // Default is "bare": lossless, and measurably cheaper than the wrapper form.
    return {
      trust: TRUST,
      v: tree.v,
      fmt: "text",
      ir: serializeText(tree, { refs: true, text: args.text ?? "bare" }),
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
    const cur = this.store.current;
    if (!cur) throw new Error("no snapshot recorded yet — call get_ui_snapshot first");
    const node = cur.tree.nodes.find((n) => n.id === id);
    if (!node) throw new UnknownElementError(id);

    const children = (node.ch ?? [])
      .map((cid) => cur.tree.nodes.find((n) => n.id === cid))
      .filter((n): n is UINode => !!n);

    let outerHTML: string | undefined;
    const backendId = this.resolver.resolveBackendId(id);
    if (backendId !== undefined) {
      try {
        const res = await this.transport.send<{ outerHTML: string }>("DOM.getOuterHTML", {
          backendNodeId: backendId,
        });
        outerHTML = res.outerHTML.slice(0, 500);
      } catch {
        // Node may be gone; describe still returns the IR-level detail.
      }
    }
    return { trust: TRUST, node, children, outerHTML };
  }

  /**
   * act — perform an action on a node addressed by id. Refuses ids absent from
   * the current snapshot version (no blind coordinate clicking).
   */
  async act(id: string, action: Action, text?: string): Promise<{ ok: true; expanded?: string }> {
    // A `…×N more` sentinel is not a DOM node: acting on it lifts the collapse,
    // so the NEXT snapshot (or diff) lists every item of that parent.
    const parent = sentinelParent(id);
    if (parent !== undefined) {
      if (!this.store.current?.tree.nodes.some((n) => n.id === id)) throw new UnknownElementError(id);
      this.expanded.add(parent);
      return { ok: true, expanded: parent };
    }
    if (!this.resolver.has(id)) throw new UnknownElementError(id);
    const backendId = this.resolver.resolveBackendId(id)!;

    const { object } = await this.transport.send<{ object: { objectId?: string } }>(
      "DOM.resolveNode",
      { backendNodeId: backendId },
    );
    const objectId = object.objectId;
    if (!objectId) throw new Error(`could not resolve a live DOM node for ${id}`);

    if (action === "scroll") {
      await this.callOn(objectId, "function(){this.scrollIntoView({block:'center'});}");
    } else if (action === "click") {
      if (await this.pickOption(id, objectId)) return { ok: true };
      await this.callOn(objectId, "function(){this.scrollIntoView({block:'center'});this.click();}");
    } else if (action === "submit") {
      // Focus the element, then press Enter — submits a search box / form the way
      // a keyboard user would (implicit form submission), which a click can't do.
      await this.callOn(objectId, "function(){this.focus&&this.focus();}");
      await this.pressEnter();
    } else {
      if (await this.pickOption(id, objectId, text ?? "")) return { ok: true };
      // type: focus + select existing, then insert text via the input pipeline.
      await this.callOn(objectId, "function(){this.focus&&this.focus();this.select&&this.select();}");
      await this.transport.send("Input.insertText", { text: text ?? "" });
    }
    return { ok: true };
  }

  /** Set a native dropdown. False when the element is not a select or option. */
  private async pickOption(id: string, objectId: string, text?: string): Promise<boolean> {
    const { result } = await this.transport.send<{ result?: { value?: unknown } }>("Runtime.callFunctionOn", {
      objectId,
      functionDeclaration: PICK_OPTION,
      arguments: text === undefined ? [] : [{ value: text }],
      returnByValue: true,
    });
    const outcome = result?.value;
    if (outcome === "no-match" || outcome === "disabled") throw new OptionError(id, outcome);
    return outcome === "ok";
  }

  private async callOn(objectId: string, functionDeclaration: string): Promise<void> {
    await this.transport.send("Runtime.callFunctionOn", { objectId, functionDeclaration });
  }

  /** Dispatch a real Enter keydown+keyup to the focused element. */
  private async pressEnter(): Promise<void> {
    const key = {
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    };
    await this.transport.send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...key });
    await this.transport.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  }
}
