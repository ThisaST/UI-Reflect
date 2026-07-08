import { describe, it, expect } from "vitest";
import { measureTokens } from "@ui-reflect/schema";
import type { CDPTransport, AXTreeResult, AXNode } from "@ui-reflect/reflect-web";
import {
  rawAxResult,
  rawAxArm,
  reflectArm,
  ariaSnapshotArm,
  type AriaSnapshotPage,
} from "../src/arms.js";

// --- tiny AX-node + transport fakes (no browser) ----------------------------

function ax(role: string, opts: { name?: string; children?: string[]; backendId?: number } = {}): AXNode {
  return {
    nodeId: role + Math.random().toString(36).slice(2, 7),
    role: { type: "role", value: role },
    name: opts.name !== undefined ? { type: "computedString", value: opts.name } : undefined,
    childIds: opts.children ?? [],
    backendDOMNodeId: opts.backendId,
  };
}

function tree(): AXTreeResult {
  const btn = { ...ax("button", { name: "Search", backendId: 2 }), nodeId: "n1" };
  const root = { ...ax("RootWebArea", { name: "Doc", children: ["n1"] }), nodeId: "root" };
  return { nodes: [root, btn] };
}

/** A CDP transport that serves a fixed AXTree and no-ops everything else. */
function fakeTransport(ax: AXTreeResult): CDPTransport {
  return {
    send: (async (method: string) =>
      method === "Accessibility.getFullAXTree" ? ax : {}) as CDPTransport["send"],
    on: () => () => {},
  };
}

/** A transport that throws on every send (to exercise arm resilience). */
function throwingTransport(): CDPTransport {
  return {
    send: (async () => {
      throw new Error("CDP down");
    }) as CDPTransport["send"],
    on: () => () => {},
  };
}

// --- Arm C (raw AXTree, strawman) -------------------------------------------

describe("rawAxResult (Arm C, pure)", () => {
  it("measures real tokens on the raw AXTree JSON and counts nodes", () => {
    const t = tree();
    const r = rawAxResult(t);
    expect(r.arm).toBe("C");
    expect(r.nodes).toBe(2);
    expect(r.payload).toBe(JSON.stringify(t));
    // Real tokenizer, not char count.
    expect(r.tokens.o200k).toBe(measureTokens(r.payload, "o200k_base"));
    expect(r.tokens.cl100k).toBe(measureTokens(r.payload, "cl100k_base"));
    expect(r.tokens.o200k).toBeGreaterThan(0);
  });
});

describe("rawAxArm", () => {
  it("fetches over the transport and measures", async () => {
    const r = await rawAxArm(fakeTransport(tree()));
    expect(r.arm).toBe("C");
    expect(r.error).toBeUndefined();
    expect(r.tokens.o200k).toBeGreaterThan(0);
  });

  it("records an error and never throws when the transport dies", async () => {
    const r = await rawAxArm(throwingTransport());
    expect(r.error).toBe("CDP down");
    expect(r.payload).toBe("");
    expect(r.tokens).toEqual({ cl100k: 0, o200k: 0 });
  });
});

// --- Arm A (UI-Reflect IR, ours) --------------------------------------------

describe("reflectArm (Arm A)", () => {
  it("reflects, serializes, and measures the IR", async () => {
    const r = await reflectArm(fakeTransport(tree()));
    expect(r.arm).toBe("A");
    expect(r.error).toBeUndefined();
    expect(r.nodes ?? 0).toBeGreaterThan(0);
    expect(r.payload).toContain("Search");
    expect(r.tokens.o200k).toBe(measureTokens(r.payload, "o200k_base"));
  });

  it("is smaller than the raw AXTree strawman on the same tree", async () => {
    const t = tree();
    const a = await reflectArm(fakeTransport(t));
    const c = rawAxResult(t);
    expect(a.tokens.o200k).toBeLessThan(c.tokens.o200k);
  });

  it("records an error and never throws when reflection fails", async () => {
    const r = await reflectArm(throwingTransport());
    expect(r.error).toBeTruthy();
    expect(r.payload).toBe("");
  });
});

// --- Arm B (Playwright ARIA snapshot, incumbent) ----------------------------

describe("ariaSnapshotArm (Arm B)", () => {
  it("uses the page's real ariaSnapshot output and measures it", async () => {
    const yaml = '- button "Search"\n- heading "Doc"';
    let navigated = "";
    const page: AriaSnapshotPage = {
      goto: async (url) => {
        navigated = url;
      },
      locator: () => ({ ariaSnapshot: async () => yaml }),
    };
    const r = await ariaSnapshotArm(page, "https://example.com");
    expect(navigated).toBe("https://example.com");
    expect(r.arm).toBe("B");
    expect(r.payload).toBe(yaml);
    expect(r.tokens.o200k).toBe(measureTokens(yaml, "o200k_base"));
    expect(r.nodes).toBe(2); // two YAML lines ≈ two nodes
  });

  it("records an error when the snapshot throws", async () => {
    const page: AriaSnapshotPage = {
      goto: async () => {},
      locator: () => ({
        ariaSnapshot: async () => {
          throw new Error("detached");
        },
      }),
    };
    const r = await ariaSnapshotArm(page, "https://example.com");
    expect(r.error).toBe("detached");
    expect(r.payload).toBe("");
  });
});
