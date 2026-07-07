import { describe, it, expect } from "vitest";
import { toA2UI } from "../src/a2ui.js";
import type { UITree } from "../src/types.js";

describe("toA2UI — authored subset export", () => {
  const authored: UITree = {
    v: 1,
    root: "root",
    nodes: [
      { id: "root", role: "doc", catalogRef: "Screen", name: "Home", ch: ["stack", "reflected"] },
      { id: "stack", role: "grp", catalogRef: "VStack", ch: ["title", "cta"] },
      { id: "title", role: "hdg", catalogRef: "Heading", name: "Welcome" },
      { id: "cta", role: "btn", catalogRef: "Button", name: "Get started", bbox: [10, 20, 100, 40], aff: ["c"], src: "dom" },
      // A reflected-only node (no catalogRef) must be excluded from the export.
      { id: "reflected", role: "img", name: "hero", bbox: [0, 0, 300, 200] },
    ],
  };

  it("includes only authored nodes", () => {
    const doc = toA2UI(authored);
    const ids = doc.nodes.map((n) => n.id).sort();
    expect(ids).toEqual(["cta", "root", "stack", "title"]);
    expect(doc.root).toBe("root");
  });

  it("maps catalogRef → component and name → accessibility.label", () => {
    const doc = toA2UI(authored);
    const cta = doc.nodes.find((n) => n.id === "cta")!;
    expect(cta.component).toBe("Button");
    expect(cta.accessibility?.label).toBe("Get started");
  });

  it("filters child links to authored nodes only", () => {
    const doc = toA2UI(authored);
    const root = doc.nodes.find((n) => n.id === "root")!;
    // "reflected" was a child of root but is dropped from children.
    expect(root.children).toEqual(["stack"]);
  });

  it("drops reflected-only fields (bbox, src, aff) by design", () => {
    const doc = toA2UI(authored);
    const cta = doc.nodes.find((n) => n.id === "cta")! as Record<string, unknown>;
    expect("bbox" in cta).toBe(false);
    expect("src" in cta).toBe(false);
    expect("aff" in cta).toBe(false);
  });
});
