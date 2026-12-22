import { FILL, FOCUS, LANDED, LOCATE } from "../src/in-page.js";
import type { CDPTransport } from "@ui-reflect/reflect-web";

interface AXNodeLite {
  nodeId: string;
  role?: { type: string; value: string };
  name?: { type: string; value: string };
  value?: { type: string; value: string };
  properties?: Array<{ name: string; value: { type: string; value: unknown } }>;
  childIds?: string[];
  backendDOMNodeId?: number;
  ignored?: boolean;
}

/**
 * Scriptable CDP transport for tests: returns a settable AXTree, records every
 * command sent, and lets a test fire CDP events (e.g. Page.frameNavigated).
 */
export class FakeTransport implements CDPTransport {
  axTree: { nodes: AXNodeLite[] } = { nodes: [] };
  /** What Page.navigate reports as `errorText`, as Chrome does for a failed load. */
  navigateError?: string;
  readonly sent: Array<{ method: string; params?: Record<string, unknown> }> = [];
  private handlers = new Map<string, Array<(p: unknown) => void>>();

  async send<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    this.sent.push({ method, params });
    switch (method) {
      case "Accessibility.getFullAXTree":
        return this.axTree as T;
      case "Page.navigate":
        return { frameId: "main", ...(this.navigateError ? { errorText: this.navigateError } : {}) } as T;
      case "Page.getLayoutMetrics":
        return { cssVisualViewport: { clientWidth: 1000, clientHeight: 800, pageX: 0, pageY: 0 } } as T;
      case "DOM.getBoxModel":
        return { model: { content: [0, 0, 100, 0, 100, 40, 0, 40] } } as T;
      case "DOM.resolveNode":
        return { object: { objectId: `obj-${params?.backendNodeId}` } } as T;
      case "Runtime.callFunctionOn": {
        // What the in-page helpers answer for an ordinary, visible, editable element.
        const fn = String(params?.functionDeclaration);
        const value =
          fn === LOCATE ? { s: "ok", x: 50, y: 20, w: 1000, h: 800 } : fn === FILL ? "insert" : fn === FOCUS ? "ok" : fn === LANDED ? true : null;
        return { result: { value } } as T;
      }
      case "DOM.getOuterHTML":
        return { outerHTML: `<button id="n${params?.backendNodeId}">content</button>` } as T;
      default:
        return {} as T; // enable/navigate/callFunctionOn/insertText → ack
    }
  }

  on(method: string, handler: (p: unknown) => void): () => void {
    const list = this.handlers.get(method) ?? [];
    list.push(handler);
    this.handlers.set(method, list);
    return () => {
      const l = this.handlers.get(method);
      if (l) this.handlers.set(method, l.filter((h) => h !== handler));
    };
  }

  /** Fire a CDP event to all subscribers. */
  emit(method: string, params: unknown): void {
    for (const h of this.handlers.get(method) ?? []) h(params);
  }

  methodsSent(): string[] {
    return this.sent.map((s) => s.method);
  }
}

// ---- AX tree builders ------------------------------------------------------

/**
 * Extract the ` #id` handle from the first text-IR line containing `needle`.
 * Mirrors how an agent reads a ref off the compact snapshot.
 */
export function refFor(ir: string, needle: string): string {
  const line = ir.split("\n").find((l) => l.includes(needle) && /#\S+/.test(l));
  const m = line?.match(/#(\S+)\s*$/);
  if (!m) throw new Error(`no #id handle for "${needle}" in IR:\n${ir}`);
  return m[1]!;
}

export function node(
  nodeId: string,
  role: string,
  opts: Partial<AXNodeLite> & { name?: string } = {},
): AXNodeLite {
  const { name, ...rest } = opts;
  return {
    nodeId,
    role: { type: "role", value: role },
    name: name !== undefined ? { type: "computedString", value: name } : undefined,
    ...rest,
  };
}

/** A small shop page: root > Buy button + Home link. */
export function shopTreeA(): { nodes: AXNodeLite[] } {
  return {
    nodes: [
      node("1", "RootWebArea", { name: "Shop", backendDOMNodeId: 1, childIds: ["2", "3"] }),
      node("2", "button", { name: "Buy", backendDOMNodeId: 2 }),
      node("3", "link", { name: "Home", backendDOMNodeId: 3 }),
    ],
  };
}

/** A category sidebar: 20 unnamed list items, each with a different link. */
export function categoryTree(): { nodes: AXNodeLite[] } {
  const items: AXNodeLite[] = [];
  const ids: string[] = [];
  for (let i = 0; i < 20; i++) {
    const item = String(100 + i);
    const link = String(200 + i);
    ids.push(item);
    items.push(node(item, "listitem", { backendDOMNodeId: Number(item), childIds: [link] }));
    items.push(node(link, "link", { name: `Category ${i}`, backendDOMNodeId: Number(link) }));
  }
  return {
    nodes: [
      node("1", "RootWebArea", { name: "Books", backendDOMNodeId: 1, childIds: ["2"] }),
      node("2", "list", { backendDOMNodeId: 2, childIds: ids }),
      ...items,
    ],
  };
}

/** Same page after an action: button relabeled + a Cart link added. */
export function shopTreeB(): { nodes: AXNodeLite[] } {
  return {
    nodes: [
      node("1", "RootWebArea", { name: "Shop", backendDOMNodeId: 1, childIds: ["2", "3", "4"] }),
      node("2", "button", { name: "Buy now", backendDOMNodeId: 2 }),
      node("3", "link", { name: "Home", backendDOMNodeId: 3 }),
      node("4", "link", { name: "Cart", backendDOMNodeId: 4 }),
    ],
  };
}
