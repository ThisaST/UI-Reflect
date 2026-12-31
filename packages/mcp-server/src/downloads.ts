/**
 * Files the page downloads, kept where an agent can read them.
 *
 * A page chooses the name and the content, so neither is trusted: Chrome writes
 * to a random name in a folder of ours, and only a finished file gets a cleaned
 * version of the page's name, never replacing a file that is there.
 */

import { chmodSync, closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, renameSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, isAbsolute, join, relative } from "node:path";
import type { CDPTransport } from "@ui-reflect/reflect-web";
import { ActionError } from "./errors.js";
import { DOWNLOADS_PREFIX, throwaway } from "./launch-browser.js";
import { expandHome } from "./profile.js";

/** A page must not be able to fill the disk. */
const MAX_BYTES = 500e6;
const MAX_TOTAL = 5e9;
const MAX_RUNNING = 20;
const MAX_PER_SESSION = 500;

export interface Download {
  name: string;
  url: string;
  state: "running" | "saved" | "failed" | "stopped";
  received: number;
  total: number;
  /** Where the finished file is. */
  path?: string;
  /** Why it failed or was stopped, in our own words. */
  why?: string;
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
  private browser: { cancel: (guid: string) => Promise<unknown>; connected: () => boolean } | undefined;

  constructor(private readonly dir?: string) {}

  /** Start keeping what this browser downloads. Again for every new browser. */
  async watch(browser: CDPTransport, connected: () => boolean = () => true): Promise<void> {
    this.lost(); // what ran in the browser before this one
    this.byGuid = new Map();
    const byGuid = this.byGuid;
    const cancel = (guid: string) => browser.send("Browser.cancelDownload", { guid }).catch(() => {});
    this.browser = { cancel, connected };
    const stop = (guid: string, d: Download, why: string) => {
      d.state = "stopped";
      d.why = why;
      void cancel(guid);
      this.discard(guid);
    };

    browser.on("Browser.downloadWillBegin", (p) => {
      const { guid, url, suggestedFilename } = p as { guid: string; url: string; suggestedFilename: string };
      const running = [...byGuid.values()].filter((d) => d.state === "running").length;
      const d: Download = { name: safeName(suggestedFilename), url, state: "running", received: 0, total: 0, startedAt: Date.now() };
      if (running >= MAX_RUNNING) stop(guid, d, `${MAX_RUNNING} others are still running`);
      else if (this.all.length >= MAX_PER_SESSION) stop(guid, d, `this server has downloaded ${MAX_PER_SESSION} files, the most it takes; restart it for more`);
      byGuid.set(guid, d);
      this.all.push(d);
      this.changed();
    });
    browser.on("Browser.downloadProgress", (p) => {
      const { guid, receivedBytes, totalBytes, state } = p as { guid: string; receivedBytes: number; totalBytes: number; state: string };
      const d = byGuid.get(guid);
      if (!d) return;
      if (d.state !== "running") {
        // One we stopped may have been quicker than that.
        if (state !== "inProgress" && d.state === "stopped") this.discard(guid);
        return;
      }
      d.received = receivedBytes;
      d.total = totalBytes;
      if (Math.max(receivedBytes, totalBytes) > MAX_BYTES) stop(guid, d, `larger than ${size(MAX_BYTES)}, the most this server takes`);
      else if (this.all.reduce((sum, x) => sum + (x.state === "stopped" ? 0 : x.received), 0) > MAX_TOTAL) stop(guid, d, `this server has downloaded ${size(MAX_TOTAL)}, the most it takes; restart it for more`);
      else if (state === "canceled") {
        d.state = "failed";
        d.why = "it broke off";
        this.discard(guid);
      } else if (state === "completed") this.keep(d, join(this.staging(), guid));
      if (d.state !== "running") this.changed();
    });
    await browser.send("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: this.staging(), eventsEnabled: true });
  }

  private discard(guid: string): void {
    if (this.temp) for (const end of ["", ".crdownload"]) rmSync(join(this.temp, guid + end), { force: true });
  }

  /** The browser is gone, and what was running with it. */
  private lost(): void {
    for (const [guid, d] of this.byGuid) {
      if (d.state !== "running") continue;
      d.state = "failed";
      d.why = "the browser closed";
      this.discard(guid);
    }
  }

  /** Chrome does not close while a download runs. */
  async cancelAll(): Promise<void> {
    await Promise.all([...this.byGuid].filter(([, d]) => d.state === "running").map(([guid]) => this.browser!.cancel(guid)));
  }

  private staging(): string {
    if (!this.temp) throwaway.add((this.temp = mkdtempSync(join(tmpdir(), `${DOWNLOADS_PREFIX}${process.pid}-`))));
    return this.temp;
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
      d.why = "it could not be written to the download folder";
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
    if (ms <= 0 || test()) return Promise.resolve(test());
    return new Promise((resolve) => {
      const end = (ok: boolean) => {
        clearTimeout(timer);
        clearInterval(gone);
        this.waiting.delete(look);
        resolve(ok);
      };
      const look = () => test() && end(true);
      const timer = setTimeout(() => end(false), ms);
      const gone = setInterval(() => {
        if (this.browser?.connected()) return;
        this.lost();
        end(test());
      }, 200);
      this.waiting.add(look);
    });
  }

  /** Did a download start after `mark`, or does one within `ms`? */
  started(mark: number, ms: number): Promise<boolean> {
    return this.wait(() => this.all.length > mark, ms);
  }

  /**
   * Wait until those started after `mark` are done, but no longer than `ms` from
   * the start of the first: a page may go on starting more for ever.
   */
  async finished(mark: number, ms: number): Promise<void> {
    const first = this.all[mark];
    if (first) await this.wait(() => this.all.slice(mark).every((d) => d.state !== "running"), first.startedAt + ms - Date.now());
  }

  /** The download that opening `url` led to. `sure` when Chrome said it was one, so that a redirect counts. */
  from(mark: number, url: string, sure: boolean): Download | undefined {
    const later = this.all.slice(mark);
    return later.find((d) => d.url === new URL(url).href) ?? (sure ? later[0] : undefined);
  }

  /** One line for an agent. Page data: the name is the page's. */
  private static line(d: Download): string {
    switch (d.state) {
      case "saved":
        return `downloaded ${size(d.received)} to ${d.path}`;
      case "running":
        return `still downloading ${d.name} (${size(d.received)}${d.total ? ` of ${size(d.total)}` : ""}); a later result tells when it is done`;
      case "stopped":
        return `download of ${d.name} stopped: ${d.why}`;
      case "failed":
        return `download of ${d.name} failed: ${d.why}`;
    }
  }

  /** Remove the temporary folder. Files in a folder that was asked for stay. */
  dispose(): void {
    if (!this.temp) return;
    try {
      rmSync(this.temp, { recursive: true, force: true });
      throwaway.delete(this.temp);
    } catch {
      // Chrome may still write to it; tried again when the process ends.
    }
    this.temp = undefined;
  }
}

/** Fail early, with a reason, when files could not be kept there. */
export function checkDownloadDir(dir: string, profileDir?: string): void {
  const path = expandHome(dir);
  if (profileDir) {
    const inside = relative(expandHome(profileDir), path);
    if (!inside.startsWith("..") && !isAbsolute(inside)) throw new ActionError("UIR_DOWNLOAD_DIR must not be inside UIR_PROFILE_DIR, which holds your logins");
  }
  try {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    rmSync(mkdtempSync(join(path, ".ui-reflect-")), { recursive: true });
  } catch {
    throw new ActionError("UIR_DOWNLOAD_DIR cannot be created or written to");
  }
}
