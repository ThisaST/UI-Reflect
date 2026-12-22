import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ReflectSession } from "../src/session.js";
import { buildServer } from "../src/server.js";
import { FakeTransport, refFor, shopTreeA, shopTreeB } from "./fake-transport.js";

/**
 * End-to-end through the real MCP protocol: a Client talks to the UI-Reflect
 * server over an in-memory transport, backed by a FakeTransport browser. This is
 * the automatable proxy for the Phase 3 gate (an agent drives the page using
 * only the IR tools).
 */
async function connectedClient(fake: FakeTransport): Promise<Client> {
  const server = buildServer(new ReflectSession(fake));
  const client = new Client({ name: "test-agent", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function envelopeOf(result: unknown): Record<string, unknown> {
  const content = (result as { content: Array<{ type: string; text: string }> }).content;
  return JSON.parse(content[0]!.text);
}

describe("MCP protocol round-trip", () => {
  it("lists the UI-Reflect tools", async () => {
    const fake = new FakeTransport();
    fake.axTree = shopTreeA();
    const client = await connectedClient(fake);

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(["act", "browser", "check_ui", "describe_element", "get_ui_diff", "get_ui_snapshot", "run_steps"]);
  });

  it("reports the package's real version in serverInfo", async () => {
    const fake = new FakeTransport();
    fake.axTree = shopTreeA();
    const client = await connectedClient(fake);
    const { readFileSync } = await import("node:fs");
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(client.getServerVersion()).toMatchObject({ name: "ui-reflect", version: pkg.version });
    expect(pkg.version).not.toBe("0.0.0");
  });

  it("get_ui_snapshot returns the untrusted IR envelope over the wire", async () => {
    const fake = new FakeTransport();
    fake.axTree = shopTreeA();
    const client = await connectedClient(fake);

    const result = await client.callTool({ name: "get_ui_snapshot", arguments: {} });
    const env = envelopeOf(result);
    expect(env.trust).toBe("untrusted-page-content");
    expect(env.fmt).toBe("text");
    expect(env.ir as string).toContain('btn "Buy"');
  });

  it("get_ui_snapshot(url) reports an aborted load instead of returning the old page", async () => {
    const fake = new FakeTransport();
    fake.axTree = shopTreeA();
    const client = await connectedClient(fake);
    await client.callTool({ name: "get_ui_snapshot", arguments: {} });

    fake.navigateError = "net::ERR_ABORTED";
    const url = "https://shop.example/export.csv";
    const result = await client.callTool({ name: "get_ui_snapshot", arguments: { url } });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0]!.text;
    expect(text).toContain("net::ERR_ABORTED");
    // Error text is trusted context: no page content, and not the URL either.
    expect(text).not.toContain("Buy");
    expect(text).not.toContain("shop.example");
  });

  it("drives a snapshot → act → diff loop end to end", async () => {
    const fake = new FakeTransport();
    fake.axTree = shopTreeA();
    const client = await connectedClient(fake);

    const snap = envelopeOf(await client.callTool({ name: "get_ui_snapshot", arguments: {} }));
    const btnId = refFor(snap.ir as string, 'btn "Buy"');

    const act = envelopeOf(await client.callTool({ name: "act", arguments: { id: btnId, action: "click" } }));
    expect(act.ok).toBe(true);

    // The page changed after the click.
    fake.axTree = shopTreeB();
    const diff = envelopeOf(await client.callTool({ name: "get_ui_diff", arguments: { since: 1 } }));
    expect(diff.trust).toBe("untrusted-page-content");
    expect((diff.diff as string)).toContain("Cart");
  });

  it("act on an unknown id returns a tool error (no blind click)", async () => {
    const fake = new FakeTransport();
    fake.axTree = shopTreeA();
    const client = await connectedClient(fake);
    await client.callTool({ name: "get_ui_snapshot", arguments: {} });

    const result = await client.callTool({ name: "act", arguments: { id: "ghost", action: "click" } });
    expect((result as { isError?: boolean }).isError).toBe(true);
  });
});
