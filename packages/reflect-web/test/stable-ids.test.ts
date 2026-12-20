import { describe, it, expect } from "vitest";
import { reflectPage } from "../src/node/reflect-page.js";
import { reflectAXTree } from "../src/reflect.js";
import { StableIds } from "../src/stable-ids.js";
import type { AXNode, AXTreeResult, CDPTransport } from "../src/transport.js";

const n = (nodeId: string, role: string, name: string, backendDOMNodeId?: number, childIds: string[] = []): AXNode => ({
  nodeId,
  role: { type: "role", value: role },
  name: { type: "computedString", value: name },
  childIds,
  backendDOMNodeId,
});
const page = (...kids: AXNode[]): AXTreeResult => ({
  nodes: [n("1", "RootWebArea", "Page", 1, kids.map((k) => k.nodeId)), ...kids],
});
const idOf = (r: ReturnType<typeof reflectAXTree>, name: string) => r.tree.nodes.find((x) => x.name === name)?.id;

const save = n("10", "button", "Save", 10);
const submit = n("11", "button", "Submit", 11);
const extra = n("12", "button", "Extra", 12);

describe("StableIds", () => {
  it("numbers a first capture exactly as a capture without it", () => {
    const ax = page(save, submit);
    expect(reflectAXTree(ax, { ids: new StableIds() }).tree).toEqual(reflectAXTree(ax).tree);
  });

  it("keeps every id when a node is inserted ahead of it", () => {
    const ids = new StableIds();
    const before = reflectAXTree(page(save, submit), { ids });
    const after = reflectAXTree(page(extra, save, submit), { ids });
    expect(idOf(after, "Submit")).toBe(idOf(before, "Submit"));
    expect(after.backendIds.get(idOf(before, "Submit")!)).toBe(11);
    expect([...before.backendIds.keys()]).not.toContain(idOf(after, "Extra"));
  });

  it("never reuses the id of a removed node", () => {
    const ids = new StableIds();
    const gone = idOf(reflectAXTree(page(save, submit), { ids }), "Submit")!;
    const after = reflectAXTree(page(save, extra), { ids });
    expect(after.tree.nodes.map((x) => x.id)).not.toContain(gone);
    // …and the node gets it back if it returns (hidden, then shown again).
    expect(idOf(reflectAXTree(page(save, submit), { ids }), "Submit")).toBe(gone);
  });

  it("tracks text that has no DOM node of its own by its AX id", () => {
    const ids = new StableIds();
    const marker = n("-5", "StaticText", "1.");
    const before = reflectAXTree(page(save, marker), { ids });
    const after = reflectAXTree(page(extra, save, marker), { ids });
    expect(idOf(after, "1.")).toBe(idOf(before, "1."));
  });

  it("gives two nodes sharing one DOM node different ids", () => {
    const r = reflectAXTree(page(save, n("99", "link", "Twin", 10)), { ids: new StableIds() });
    expect(idOf(r, "Twin")).toBeTruthy();
    expect(idOf(r, "Twin")).not.toBe(idOf(r, "Save"));
  });

  it("never repeats an id over many pages, and keeps them short", () => {
    const ids = new StableIds();
    const seen = new Set<string>();
    const pages = 800; // past e…z (22) and aa…zz (676)
    for (let p = 0; p < pages; p++) {
      for (const id of reflectAXTree(page(save, submit), { ids }).backendIds.keys()) {
        if (id !== "root") seen.add(id);
      }
      ids.navigated();
    }
    expect(seen.size).toBe(pages * 2);
    expect(Math.max(...[...seen].map((id) => id.length))).toBe(4);
    expect([...seen].slice(0, 4)).toEqual(["e1", "e2", "f1", "f2"]);
  });

  it("does not carry ids across a navigation", () => {
    const ids = new StableIds();
    const before = reflectAXTree(page(save, submit), { ids });
    ids.navigated();
    // A new document may hand out the same backend ids to unrelated elements.
    const after = reflectAXTree(page(save, submit), { ids });
    expect(after.tree.nodes.filter((x) => x.id !== "root" && before.backendIds.has(x.id))).toEqual([]);
  });
});

describe("reflectPage with a navigation landing mid-capture", () => {
  it("re-reads, so the old document is never numbered under the new one's ids", async () => {
    const ids = new StableIds();
    let reads = 0;
    const t: CDPTransport = {
      on: () => () => {},
      async send<T>(method: string): Promise<T> {
        if (method !== "Accessibility.getFullAXTree") return {} as T;
        if (++reads === 1) {
          ids.navigated(); // the frameNavigated event arrives while we wait
          return page(save) as T;
        }
        return page(submit) as T;
      },
    };
    const r = await reflectPage(t, { ids });
    expect(reads).toBe(2);
    expect(idOf(r, "Save")).toBeUndefined();
    expect(idOf(r, "Submit")).toBeTruthy();
  });
});
