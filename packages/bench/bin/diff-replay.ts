/**
 * diff-replay — what would get_ui_diff save on the task sweep? NO API spend.
 *
 * Replays a sweep's recorded Arm A trajectories live, with no model: each
 * recorded action is re-executed on a fresh ReflectSession, and after each
 * action the page is perceived ONCE (`session.diff`) and the same stored
 * state rendered in full (`session.render`, no capture, no version bump).
 *
 * Recorded ids are stale (ids are positional per capture), so each target is
 * resolved by its LINE: the recorded perception's line for `#eN`, minus the
 * handle, looked up in the live render. A step that cannot be resolved ends
 * that task's replay and is reported.
 *
 * Two accountings, because they answer different questions:
 *
 *   new tokens per step   what session-bench reports: full snapshot vs the
 *                         diff (a reset charged as the full re-read). This is
 *                         the saving for a client whose context keeps every
 *                         earlier tool result (a typical MCP chat client).
 *   latest-only           what task-bench's harness sends: one perception per
 *                         call and nothing earlier. A diff is only usable with
 *                         its baseline, so a diff-mode call must carry the last
 *                         full snapshot plus every diff since.
 *
 * Id check: a diff reports unchanged nodes under the ids the client already
 * holds, but `act` only accepts ids of the CURRENT snapshot (and checks only
 * that the id exists). For every replayed target we work out the id a
 * diff-only agent would hold (its id in the last full snapshot, or in the diff
 * that added it) and compare it with the live id.
 *
 * Usage:
 *   pnpm --filter @ui-reflect/bench diff-replay [--sweep report/claude-opus-5-5-r2] [--limit N]
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser, ReflectSession } from "@ui-reflect/mcp-server";
import { connectCDP } from "@ui-reflect/reflect-web/node";
import { measureTokens, type UIDiff } from "@ui-reflect/schema";
import { median, parseAction } from "../dist/index.js";

const TOK = (s: string): number => measureTokens(s, "o200k_base");
const SETTLE_MS = 1500;
const here = dirname(fileURLToPath(import.meta.url));

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** A line's identity without its handle: `  lnk "Poetry" #e83` → `lnk "Poetry"`. */
const lineKey = (line: string): string => line.replace(/\s+#\S+\s*$/, "").trim();
const HANDLE = /#(\S+)\s*$/;

/** id → line key, and key → ids (keys can repeat). */
function index(ir: string): { keyOf: Map<string, string>; idsOf: Map<string, string[]> } {
  const keyOf = new Map<string, string>();
  const idsOf = new Map<string, string[]>();
  for (const line of ir.split("\n")) {
    const m = HANDLE.exec(line);
    if (!m) continue;
    const key = lineKey(line);
    keyOf.set(m[1]!, key);
    idsOf.set(key, [...(idsOf.get(key) ?? []), m[1]!]);
  }
  return { keyOf, idsOf };
}

interface RecordedStep {
  perception: string; // what the agent saw before acting
  action: string; // canonical action line
}

/** Recorded (perception, action) pairs, in order, up to `done`. */
function recordedSteps(transcript: string[]): RecordedStep[] {
  const out: RecordedStep[] = [];
  let perception = "";
  for (let i = 0; i < transcript.length; i++) {
    const line = transcript[i]!;
    if (/^--- step \d+: perception/.test(line)) perception = transcript[i + 1] ?? "";
    const m = /^step \d+: (.+?) -> (ok|ERROR)/.exec(line);
    if (m && m[2] === "ok") out.push({ perception, action: m[1]! });
  }
  return out;
}

type StepKind = "navigation" | "same-page";
interface StepRow {
  kind: StepKind;
  full: number; // full snapshot of this state
  diff: number; // diff payload (= full on reset)
  best: number; // min(diff, full): a server that sends whichever is smaller
  sinceReset: number; // last full snapshot + every diff since (latest-only accounting)
  resetReason?: string;
}
interface IdCheck {
  held?: string; // id a diff-only agent would hold
  live: string; // id in the current snapshot
  ok: boolean;
  why: string;
}
interface TaskRow {
  taskId: string;
  initial: number;
  steps: StepRow[];
  ids: IdCheck[];
  stoppedAt?: string;
}

async function replay(session: ReflectSession, send: (m: string, p?: object) => Promise<unknown>, taskId: string, startUrl: string, steps: RecordedStep[]): Promise<TaskRow> {
  let first = await session.snapshot({ url: startUrl });
  // A page caught before it rendered gives a near-empty tree: wait and re-read
  // (the same stabilizer task-bench applies to both arms).
  for (let i = 0; i < 3 && first.ir.trim().length < 80; i++) {
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    first = await session.snapshot({});
  }
  let version = first.v;
  let live = first.ir;
  const row: TaskRow = { taskId, initial: TOK(first.ir), steps: [], ids: [] };

  // What a diff-only agent knows: the last full snapshot, plus ids from adds.
  let baseline = first.ir;
  let addedSinceBaseline = new Map<string, string>(); // key → id from the diff that added it
  let sinceReset = TOK(first.ir);

  for (const [n, rec] of steps.entries()) {
    const action = parseAction(rec.action);
    if (!action || action.kind === "done" || action.kind === "read") continue;

    if (action.kind !== "scroll") {
      const recordedId = action.target.replace(/^#/, "");
      const key = index(rec.perception).keyOf.get(recordedId);
      if (!key) {
        row.stoppedAt = `step ${n + 1}: #${recordedId} not in the recorded perception`;
        break;
      }
      const liveIds = index(live).idsOf.get(key) ?? [];
      if (liveIds.length === 0) {
        row.stoppedAt = `step ${n + 1}: "${key}" not on the live page`;
        break;
      }
      const liveId = liveIds[0]!;
      // The id a diff-only agent holds for this element.
      if (n > 0) {
        const fromAdd = addedSinceBaseline.get(key);
        const baseIds = index(baseline).idsOf.get(key) ?? [];
        const held = fromAdd ?? baseIds[0];
        if (held === undefined) row.ids.push({ live: liveId, ok: false, why: "untraceable by this check (changed in place, or not in any diff)" });
        else if (held === liveId) row.ids.push({ held, live: liveId, ok: true, why: "same id" });
        else row.ids.push({ held, live: liveId, ok: false, why: index(live).keyOf.has(held) ? "held id now names a DIFFERENT element" : "held id no longer exists" });
      }
      if (action.kind === "type") await session.act(liveId, "type", action.text);
      else await session.act(liveId, action.kind);
    } else {
      await send("Runtime.evaluate", { expression: `window.scrollBy(0, ${action.dir === "up" ? "-" : ""}0.8 * innerHeight)` });
    }

    await new Promise((r) => setTimeout(r, SETTLE_MS));
    const d = await session.diff(version);
    version = d.v;
    live = session.render({ text: "bare" }) ?? "";
    const full = TOK(live);
    if (d.reset) {
      baseline = live;
      addedSinceBaseline = new Map();
      sinceReset = full;
      row.steps.push({ kind: "navigation", full, diff: full, best: full, sinceReset, resetReason: d.resetReason });
    } else {
      const parsed = JSON.parse(d.diff) as UIDiff;
      const liveIdx = index(live).keyOf;
      for (const a of parsed.add ?? []) {
        const k = liveIdx.get(a.id);
        if (k) addedSinceBaseline.set(k, a.id);
      }
      const cost = TOK(d.diff);
      sinceReset += cost;
      row.steps.push({ kind: "same-page", full, diff: cost, best: Math.min(cost, full), sinceReset });
    }
  }
  return row;
}

async function main(): Promise<void> {
  const sweep = resolve(here, "..", flag("--sweep") ?? "report/claude-opus-5-5-r2");
  const limit = Number(flag("--limit") ?? Infinity);
  const tasks = JSON.parse(readFileSync(resolve(here, "../tasks/live-tasks.json"), "utf8")) as Array<{ id: string; startUrl: string }>;
  const files = new Set(readdirSync(join(sweep, "transcripts")));

  const browser = await launchBrowser();
  const cdp = await connectCDP({ port: browser.port });
  const session = new ReflectSession(cdp.transport);
  const send = (m: string, p?: object) => cdp.transport.send(m, p as Record<string, unknown>);
  const rows: TaskRow[] = [];
  try {
    for (const task of tasks.slice(0, limit)) {
      const f = `${task.id}-A.json`;
      if (!files.has(f)) continue;
      const rec = JSON.parse(readFileSync(join(sweep, "transcripts", f), "utf8")) as { transcript: string[] };
      try {
        const r = await replay(session, send, task.id, task.startUrl, recordedSteps(rec.transcript));
        rows.push(r);
        const fullSum = r.initial + r.steps.reduce((a, s) => a + s.full, 0);
        const diffSum = r.initial + r.steps.reduce((a, s) => a + s.diff, 0);
        console.log(task.id.padEnd(28), `steps ${r.steps.length}`, `full ${fullSum}`, `diff ${diffSum}`, r.ids.map((i) => (i.ok ? "✓" : "✗")).join(""), r.stoppedAt ?? "");
      } catch (err) {
        rows.push({ taskId: task.id, initial: 0, steps: [], ids: [], stoppedAt: `error: ${(err as Error).message.slice(0, 120)}` });
        console.log(task.id.padEnd(28), "ERROR", (err as Error).message.slice(0, 120));
      }
    }
  } finally {
    await cdp.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  // ---- aggregate ----
  const done = rows.filter((r) => r.initial > 0);
  const allSteps = done.flatMap((r) => r.steps);
  const sp = allSteps.filter((s) => s.kind === "same-page");
  const nav = allSteps.filter((s) => s.kind === "navigation");
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const pct = (a: number, b: number) => (b > 0 ? 100 * (1 - a / b) : 0);

  // new-tokens accounting: initial + every step
  const newFull = sum(done.map((r) => r.initial + sum(r.steps.map((s) => s.full))));
  const newDiff = sum(done.map((r) => r.initial + sum(r.steps.map((s) => s.diff))));
  // latest-only accounting: per call, what must be sent (initial call + one per step)
  const latestFull = sum(done.map((r) => r.initial + sum(r.steps.map((s) => s.full))));
  const latestDiff = sum(done.map((r) => r.initial + sum(r.steps.map((s) => s.sinceReset))));
  const perTaskNew = done.map((r) => pct(r.initial + sum(r.steps.map((s) => s.diff)), r.initial + sum(r.steps.map((s) => s.full))));

  const ids = done.flatMap((r) => r.ids);
  const idBad = ids.filter((i) => !i.ok);
  const wrongEl = idBad.filter((i) => /DIFFERENT/.test(i.why)).length;
  const stale = idBad.filter((i) => /no longer exists/.test(i.why)).length;

  const lines: string[] = [
    "# Diff replay — what get_ui_diff would save on the task sweep",
    "",
    `- date: ${new Date().toISOString().slice(0, 10)} · sweep replayed: \`${sweep.split(/[\\/]/).slice(-1)[0]}\` (Arm A, recorded actions re-run live, no model)`,
    `- tasks replayed: ${done.length}${rows.length > done.length ? ` (${rows.length - done.length} errored)` : ""}; stopped early (target not found live): ${done.filter((r) => r.stoppedAt).length}`,
    `- perceptions after an action: ${allSteps.length} — navigation (diff resets to a full snapshot): ${nav.length}, same-page: ${sp.length}`,
    "- tokenizer o200k_base; a reset diff is charged as the full re-read it is",
    "",
    "## Tokens",
    "",
    "| Accounting | Full snapshot every step | `get_ui_diff` | Saving |",
    "|---|---:|---:|---:|",
    `| new tokens per step (context keeps earlier results) | ${newFull} | ${newDiff} | **${pct(newDiff, newFull).toFixed(1)}%** |`,
    `| latest-only (task-bench: baseline + diffs since resent each call) | ${latestFull} | ${latestDiff} | **${pct(latestDiff, latestFull).toFixed(1)}%** |`,
    `| new tokens, server sends min(diff, full) | ${newFull} | ${sum(done.map((r) => r.initial + sum(r.steps.map((s) => s.best))))} | **${pct(sum(done.map((r) => r.initial + sum(r.steps.map((s) => s.best)))), newFull).toFixed(1)}%** |`,
    `| same-page steps only, new tokens | ${sum(sp.map((s) => s.full))} | ${sum(sp.map((s) => s.diff))} | ${pct(sum(sp.map((s) => s.diff)), sum(sp.map((s) => s.full))).toFixed(1)}% |`,
    "",
    `Median per-task saving (new tokens): ${median(perTaskNew).toFixed(1)}%. Same-page diffs larger than the full snapshot: ${sp.filter((s) => s.diff > s.full).length} of ${sp.length}.`,
    "",
    "Caveat: `computeDiff` does not emit parent `ch` deltas, so a diff omits where added nodes sit. A diff that carried placement would cost more than measured here.",
    "",
    "## Can a diff-only agent act on what it holds?",
    "",
    `Of ${ids.length} replayed targets after the first perception, the id a diff-only agent would hold matched the live id ${ids.length - idBad.length} times.`,
    `${wrongEl} times the held id named a DIFFERENT element in the current snapshot (\`act\` would accept it and hit the wrong element); ` +
      `${stale} times it no longer existed (\`act\` refuses it); ${idBad.length - wrongEl - stale} untraceable by this check.`,
    "",
    "## Per task",
    "",
    "| Task | Steps (nav / same-page) | Full | Diff | Id checks | Stopped |",
    "|---|---|---:|---:|---|---|",
  ];
  for (const r of rows) {
    const f = r.initial + sum(r.steps.map((s) => s.full));
    const d = r.initial + sum(r.steps.map((s) => s.diff));
    const nv = r.steps.filter((s) => s.kind === "navigation").length;
    lines.push(`| ${r.taskId} | ${nv} / ${r.steps.length - nv} | ${f} | ${d} | ${r.ids.map((i) => (i.ok ? "✓" : `✗ ${i.why}`)).join("; ")} | ${r.stoppedAt ?? ""} |`);
  }
  const out = resolve(here, "..", "report", "diff-replay.md");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, lines.join("\n") + "\n");
  console.log("\n" + lines.slice(0, 22).join("\n"));
  console.log(`\nwrote ${out}`);
}

main().catch((err) => {
  console.error("diff-replay failed:", err?.message ?? err);
  process.exit(1);
});
