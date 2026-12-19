import { describe, it, expect } from "vitest";
import { NavigationAbortedError, reflectPage } from "../src/node/index.js";
import type { CDPTransport } from "../src/transport.js";

/**
 * A browser whose Page.navigate answers as Chrome does. `jump` is a URL that
 * stays in the open document: no loaderId, and no load event of its own.
 */
function browser({ errorText, jump, readyState = "complete" }: { errorText?: string; jump?: boolean; readyState?: string } = {}) {
  const handlers = new Set<(p: unknown) => void>();
  const sent: string[] = [];
  const transport: CDPTransport = {
    on: (_method, handler) => {
      handlers.add(handler);
      return () => void handlers.delete(handler);
    },
    async send<T>(method: string): Promise<T> {
      sent.push(method);
      if (method === "Accessibility.getFullAXTree") {
        return { nodes: [{ nodeId: "1", role: { type: "role", value: "RootWebArea" } }] } as T;
      }
      if (method === "Runtime.evaluate") return { result: { value: readyState } } as T;
      if (method !== "Page.navigate") return {} as T;
      // An aborted load fires no load event; any other failure loads an error page.
      if (!jump && errorText !== "net::ERR_ABORTED") queueMicrotask(fireLoad);
      return { frameId: "main", errorText, ...(jump ? {} : { loaderId: "L1" }) } as T;
    },
  };
  const fireLoad = () => handlers.forEach((h) => h({}));
  return { transport, handlers, sent, fireLoad };
}

describe("reflectPage({ url })", () => {
  it("throws when Chrome aborts the load, without reading the page still open", async () => {
    const b = browser({ errorText: "net::ERR_ABORTED" });
    await expect(reflectPage(b.transport, { url: "https://x.example/204" })).rejects.toBeInstanceOf(
      NavigationAbortedError,
    );
    expect(b.sent).not.toContain("Accessibility.getFullAXTree");
    expect(b.handlers.size).toBe(0);
  });

  it.each([undefined, "net::ERR_NAME_NOT_RESOLVED"])(
    "reads the page Chrome moved to when errorText is %s",
    async (errorText) => {
      const b = browser({ errorText });
      await expect(reflectPage(b.transport, { url: "https://x.example/" })).resolves.toBeTruthy();
      expect(b.handlers.size).toBe(0);
    },
  );

  it("does not wait for a load event when the URL only jumps within the open page", async () => {
    // Fails by timeout (5 s) if it waits: no load event ever comes.
    const b = browser({ jump: true });
    await expect(reflectPage(b.transport, { url: "https://x.example/#faq" })).resolves.toBeTruthy();
    expect(b.handlers.size).toBe(0);
  });

  it("still waits after such a jump while the open page is loading", async () => {
    const b = browser({ jump: true, readyState: "interactive" });
    const read = reflectPage(b.transport, { url: "https://x.example/#faq" });
    await new Promise((r) => setTimeout(r, 20));
    expect(b.sent).not.toContain("Accessibility.getFullAXTree");
    b.fireLoad();
    await expect(read).resolves.toBeTruthy();
  });
});
