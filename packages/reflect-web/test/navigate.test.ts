import { describe, it, expect } from "vitest";
import { NavigationAbortedError, reflectPage } from "../src/node/index.js";
import type { CDPTransport } from "../src/transport.js";

/** A browser whose Page.navigate reports `errorText`, as Chrome does. */
function browser(errorText?: string) {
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
      if (method !== "Page.navigate") return {} as T;
      // An aborted load fires no load event; any other failure loads an error page.
      if (errorText !== "net::ERR_ABORTED") queueMicrotask(() => handlers.forEach((h) => h({})));
      return { frameId: "main", errorText } as T;
    },
  };
  return { transport, handlers, sent };
}

describe("reflectPage({ url })", () => {
  it("throws when Chrome aborts the load, without reading the page still open", async () => {
    const b = browser("net::ERR_ABORTED");
    await expect(reflectPage(b.transport, { url: "https://x.example/204" })).rejects.toBeInstanceOf(
      NavigationAbortedError,
    );
    expect(b.sent).not.toContain("Accessibility.getFullAXTree");
    expect(b.handlers.size).toBe(0);
  });

  it.each([undefined, "net::ERR_NAME_NOT_RESOLVED"])(
    "reads the page Chrome moved to when errorText is %s",
    async (errorText) => {
      const b = browser(errorText);
      await expect(reflectPage(b.transport, { url: "https://x.example/" })).resolves.toBeTruthy();
      expect(b.handlers.size).toBe(0);
    },
  );
});
