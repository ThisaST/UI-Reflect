/**
 * Files the page downloads, kept where an agent can read them.
 *
 * A page chooses the name and the content, so neither is trusted: Chrome writes
 * to a random name in a folder of ours, and only a finished file gets a cleaned
 * version of the page's name, never replacing a file that is there.
 */

import { chmodSync, closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type { CDPTransport } from "@ui-reflect/reflect-web";
import { ActionError } from "./errors.js";
import { DOWNLOADS_PREFIX } from "./launch-browser.js";
import { expandHome } from "./profile.js";

/** A page must not be able to fill the disk. */
const MAX_BYTES = 500 * 1024 * 1024;
const MAX_TOTAL = 5 * 1024 * 1024 * 1024;
const MAX_RUNNING = 20;
const MAX_PER_SESSION = 500;

export interface Download {
  name: string;
  state: "running" | "saved" | "failed" | "stopped";
  received: number;
  total: number;
  /** Where the finished file is. */
  path?: string;
  startedAt: number;
  /** The state the agent last heard of. */
  told?: Download["state"];
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i;

/** The page's name for a file, without anything that has a meaning to a file system or a terminal. */
export function safeName(name: string): string {
  const base = name
    .split(/[/\\]/)
    .at(-1)!
    // Control and format characters: line breaks, and marks that make "fdp.exe" read "exe.pdf".
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "")
    .replace(/[<>:"'|?*%$`;&!]/g, "_")
    .replace(/^[\s.\-~]+|[\s.]+$/g, "")
    .replace(RESERVED, "_$1");
  const ext = extname(base).slice(0, 20);
  // File systems count bytes, and allow 255.
  let stem = base.slice(0, base.length - extname(base).length);
  while (Buffer.byteLength(stem) > 150) stem = [...stem].slice(0, -1).join("");
  return stem + ext || "download";
}

export function size(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  const units = ["kB", "MB", "GB"];
  let n = bytes / 1000;
  let i = 0;
  for (; n >= 999.95 && i < 2; i++) n /= 1000;
  return `${n.toFixed(1)} ${units[i]}`;
}

export class Downloads {
  private readonly all: Download[] = [];
  private byGuid = new Map<string, Download>();
  private temp: string | undefined;
  private waiting = new Set<() => void>();

  constructor(private readonly dir?: string) {}

  /** Start keeping what this browser downloads. Again for every new browser. */
  async watch(browser: CDPTransport): Promise<void> {
    // What ran in the browser before this one will not finish.
    for (const d of this.byGuid.values()) if (d.state === "running") d.state = "failed";
    this.byGuid = new Map();
    const byGuid = this.byGuid;
    const cancel = (guid: string) => void browser.send("Browser.cancelDownload", { guid }).catch(() => {});

    browser.on("Browser.downloadWillBegin", (p) => {
      const { guid, suggestedFilename } = p as { guid: string; suggestedFilename: string };
      const running = [...byGuid.values()].filter((d) => d.state === "running").length;
      const d: Download = { name: safeName(suggestedFilename), state: "running", received: 0, total: 0, startedAt: Date.now() };
      if (running >= MAX_RUNNING || this.all.length >= MAX_PER_SESSION) {
        d.state = "stopped";
        cancel(guid);
      }
      byGuid.set(guid, d);
      this.all.push(d);
      this.changed();
    });
    browser.on("Browser.downloadProgress", (p) => {
      const { guid, receivedBytes, totalBytes, state } = p as { guid: string; receivedBytes: number; totalBytes: number; state: string };
      const d = byGuid.get(guid);
      if (!d) return;
      const file = join(this.staging(), guid);
      if (d.state !== "running") {
        // One we stopped may have been quicker than that.
        if (state === "completed" && d.state === "stopped") rmSync(file, { force: true });
        return;
      }
      d.received = receivedBytes;
      d.total = totalBytes;
      if (Math.max(receivedBytes, totalBytes) > MAX_BYTES || this.all.reduce((sum, x) => sum + (x.state === "stopped" ? 0 : x.received), 0) > MAX_TOTAL) {
        d.state = "stopped";
        cancel(guid);
        rmSync(file, { force: true });
      } else if (state === "canceled") d.state = "failed";
      else if (state === "completed") this.keep(d, file);
      if (d.state !== "running") this.changed();
    });
    await browser.send("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: this.staging(), eventsEnabled: true });
  }

  private staging(): string {
    return (this.temp ??= mkdtempSync(join(tmpdir(), `${DOWNLOADS_PREFIX}${process.pid}-`)));
  }

  private keep(d: Download, file: string): void {
    try {
      d.received = statSync(file).size;
      const dir = this.dir ? expandHome(this.dir) : this.staging();
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const ext = extname(d.name);
      const stem = d.name.slice(0, d.name.length - ext.length);
      for (let n = 0; ; n++) {
        const path = join(dir, n ? `${stem} (${n})${ext}` : d.name);
        try {
          // Takes the name, or fails if there is anything there, a link included.
          closeSync(openSync(path, "wx", 0o600));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "EEXIST" && n < 1000) continue;
          throw e;
        }
        try {
          renameSync(file, path);
        } catch {
          copyFileSync(file, path); // another disk
          rmSync(file, { force: true });
        }
        chmodSync(path, 0o600);
        d.path = path;
        d.state = "saved";
        return;
      }
    } catch (e) {
      console.error("ui-reflect: could not keep a download:", e);
      rmSync(file, { force: true });
      d.state = "failed";
    }
  }

  private changed(): void {
    for (const f of [...this.waiting]) f();
  }

  /** A point in time, for `since`. */
  mark(): number {
    return this.all.length;
  }

  /** One line for each download, or only for those that did something since they were last told of. */
  tell(which: "all" | "new"): string[] {
    const list = this.all.filter((d) => which === "all" || d.state !== d.told);
    for (const d of list) d.told = d.state;
    return list.map(Downloads.line);
  }

  private wait(test: () => boolean, ms: number): Promise<boolean> {
    if (test()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const end = (ok: boolean) => {
        clearTimeout(timer);
        this.waiting.delete(look);
        resolve(ok);
      };
      const look = () => test() && end(true);
      const timer = setTimeout(() => end(false), ms);
      this.waiting.add(look);
    });
  }

  /** Did a download start after `mark`, or does one within `ms`? */
  started(mark: number, ms: number): Promise<boolean> {
    return this.wait(() => this.all.length > mark, ms);
  }

  /** Wait until those started after `mark` are done, but for none longer than `ms` from its start. */
  async finished(mark: number, ms: number): Promise<void> {
    for (;;) {
      const next = this.all.slice(mark).find((d) => d.state === "running" && Date.now() - d.startedAt < ms);
      if (!next) return;
      await this.wait(() => next.state !== "running", next.startedAt + ms - Date.now());
    }
  }

  /** One line for an agent. Page data: the name is the page's. */
  private static line(d: Download): string {
    switch (d.state) {
      case "saved":
        return `downloaded ${size(d.received)} to ${d.path}`;
      case "running":
        return `still downloading ${d.name} (${size(d.received)}${d.total ? ` of ${size(d.total)}` : ""}); a later result tells when it is done`;
      case "stopped":
        return `download of ${d.name} stopped: too large or too many`;
      case "failed":
        return `download of ${d.name} failed`;
    }
  }

  /** Remove the temporary folder. Files in a folder that was asked for stay. */
  dispose(): void {
    if (this.temp) rmSync(this.temp, { recursive: true, force: true });
    this.temp = undefined;
  }
}

/** Fail early, with a reason, when files could not be kept there. */
export function checkDownloadDir(dir: string): void {
  try {
    mkdirSync(expandHome(dir), { recursive: true, mode: 0o700 });
  } catch {
    throw new ActionError("UIR_DOWNLOAD_DIR cannot be created");
  }
}
