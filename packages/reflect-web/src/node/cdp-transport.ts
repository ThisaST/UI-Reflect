/**
 * Node CDP transport backed by `chrome-remote-interface`, talking RAW CDP.
 *
 * We deliberately do NOT depend on Playwright's tree processing here — the whole
 * project benchmarks AGAINST Playwright's ARIA snapshot, so reusing its
 * machinery would invalidate the comparison. We only ever use a browser binary
 * (which may be Playwright's chromium) as a process to attach raw CDP to.
 *
 * The package type of chrome-remote-interface is intentionally treated as `any`
 * via dynamic import so the core build never depends on its d.ts.
 */

import type { CDPTransport } from "../transport.js";

/** Minimal shape we use from a chrome-remote-interface client. */
interface CriClient {
  setMaxListeners(n: number): void;
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<unknown>;
  on(event: string, handler: (...args: unknown[]) => void): void;
  removeListener(event: string, handler: (...args: unknown[]) => void): void;
  close(): Promise<void>;
}

export interface ConnectOptions {
  host?: string; // default "localhost"
  port?: number; // default 9222
  target?: string | ((targets: unknown[]) => unknown);
}

export interface CDPConnection {
  transport: CDPTransport;
  close(): Promise<void>;
  /** Called once when the browser or tab goes away (not after `close()`). */
  onClose(handler: () => void): void;
}

/**
 * Connect to a running Chrome/Chromium exposing `--remote-debugging-port`.
 * Launch one with, e.g.:
 *   chrome --remote-debugging-port=9222 --user-data-dir=/tmp/uir
 */
export async function connectCDP(opts: ConnectOptions = {}): Promise<CDPConnection> {
  // Dynamic import + `any` cast: keeps the core build free of the package's types.
  const mod = (await import("chrome-remote-interface")) as unknown as {
    default: (o?: unknown) => Promise<CriClient>;
  };
  const client = await mod.default({
    host: opts.host ?? "localhost",
    port: opts.port ?? 9222,
    target: opts.target,
  });

  // One listener per event and tab is normal here, not a leak.
  client.setMaxListeners(0);

  const transport: CDPTransport = {
    send<T>(method: string, params?: Record<string, unknown>, sessionId?: string) {
      return client.send(method, params, sessionId) as Promise<T>;
    },
    on(method, handler) {
      const wrapped = (params: unknown, sessionId?: unknown) =>
        handler(params, sessionId as string | undefined);
      client.on(method, wrapped as (...args: unknown[]) => void);
      return () => client.removeListener(method, wrapped as (...args: unknown[]) => void);
    },
  };

  let closing = false;
  return {
    transport,
    close: () => {
      closing = true;
      return client.close();
    },
    onClose: (handler) => client.on("disconnect", () => void (closing || handler())),
  };
}
