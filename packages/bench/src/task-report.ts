/**
 * Task-success report — the second half of the go/no-go gate.
 *
 * Statistical honesty (docs/benchmark-harness.md): success is x/N with a 95%
 * Wilson interval (small N ⇒ wide intervals, and we say so); token reductions
 * report BOTH median and mean of the per-task distribution.
 *
 * Gate (A vs B):
 *   1. token half  — ≥30% reduction in median per-task perception tokens
 *   2. success half — Arm A success within 3 points of Arm B (or better)
 */

import type { ArmId } from "./arms.js";
import { ARM_LABELS } from "./arms.js";
import {
  clusteredInterval,
  mean,
  median,
  pairedDifference,
  pairedHalfWidthAt,
  pctReduction,
  wilsonInterval,
  type PairedDifference,
  type Proportion,
} from "./stats.js";
import type { TaskResult } from "./task-runner.js";

/* ----------------------------------------------------------------------------
 * Failure taxonomy.
 *
 * "A 8/10 vs B 8/10" says the arms tie but not WHY either lost. The interesting
 * question for a perception format is whether its failures are perception
 * failures (the agent could not find or address the element) or something the
 * format has no bearing on (the site 503'd, the model answered wrongly from a
 * page it saw perfectly well). Only the first kind is evidence about the format.
 * ------------------------------------------------------------------------- */

export type FailureKind =
  | "site-error"
  | "addressing"
  | "step-budget"
  | "wrong-answer"
  | "no-answer"
  | "harness-error";

const FAILURE_LABELS: Record<FailureKind, string> = {
  "site-error": "site error (5xx / navigation failed) — symmetric, not about the format",
  addressing: "could not find or address the target element — perception-format evidence",
  "step-budget": "ran out of steps — perception-format evidence (weakly)",
  "wrong-answer": "answered, but wrongly — the page was seen; not a format failure",
  "no-answer": "ended without an answer",
  "harness-error": "model/harness error — not about either arm",
};

/**
 * Classify ONE failed episode from its transcript and judge rationale.
 * Order matters: the most specific, most defensible signal wins.
 */
export function classifyFailure(r: TaskResult): FailureKind | undefined {
  if (r.success) return undefined;
  const t = r.transcript.join("\n");

  if (/CRASH:|MODEL ERROR:|judge error:/i.test(t) || /judge error:/i.test(r.judgeRationale)) {
    return "harness-error";
  }
  // Anchored: page text is in the transcript too, and an unanchored "503"
  // matched inside an ISBN (9781892005038) and mislabelled a failure.
  if (
    /\b50[0-9]\b[^\n]{0,40}(error|unavailable|gateway|service|internal|timeout)|Service (Temporarily )?Unavailable|net::ERR_|\bERR_[A-Z_]{3,}\b|navigation failed|PERCEPTION ERROR/i.test(
      t,
    )
  ) {
    return "site-error";
  }
  if (/-> ERROR:/.test(t) || rejectedTargetSteps(r.transcript) >= 2) {
    // The agent issued actions the driver could not carry out, or kept writing
    // actions whose target the grammar rejects (e.g. a `#e17~more0` collapse
    // sentinel, or an empty-name role target) — either way, the format did not
    // let it address the element it wanted. Two or more such steps, so one
    // stray malformed reply doesn't count.
    return "addressing";
  }
  if (r.finalAnswer !== undefined) return "wrong-answer";
  if (/step budget exhausted|episode ended without/.test(t)) return "step-budget";
  return "no-answer";
}

/**
 * Count steps where the model's reply ENDED in an action line (click/type/
 * submit + something) that the harness still rejected as "no valid action".
 * That is an addressing attempt with a target the grammar or perception could
 * not express — not prose, and not a missing answer.
 */
export function rejectedTargetSteps(transcript: string[]): number {
  let n = 0;
  for (let i = 0; i + 1 < transcript.length; i++) {
    const reply = transcript[i]!;
    if (!reply.startsWith("model>")) continue;
    if (!/no valid action line/.test(transcript[i + 1]!)) continue;
    const lines = reply.slice("model>".length).trim().split("\n").map((l) => l.trim()).filter(Boolean);
    const last = (lines[lines.length - 1] ?? "").replace(/^`+|`+$/g, "");
    if (/^(click|type|submit)\s+\S/i.test(last)) n++;
  }
  return n;
}

/** Failure counts per arm, keyed by kind. */
export function failureTaxonomy(
  results: readonly TaskResult[],
): Map<ArmId, Map<FailureKind, string[]>> {
  const out = new Map<ArmId, Map<FailureKind, string[]>>();
  for (const r of results) {
    const kind = classifyFailure(r);
    if (!kind) continue;
    const perArm = out.get(r.arm) ?? new Map<FailureKind, string[]>();
    const ids = perArm.get(kind) ?? [];
    ids.push(r.taskId);
    perArm.set(kind, ids);
    out.set(r.arm, perArm);
  }
  return out;
}

export const SUCCESS_GATE_MARGIN = 0.03;
export const TASK_TOKEN_GATE_THRESHOLD = 30;

export interface TaskBenchMeta {
  model: string;
  judgeModel: string;
  dateISO: string;
  maxSteps: number;
  /** provider/billing note, task-source caveats, etc. */
  notes?: string[];
}

export interface ArmTaskSummary {
  arm: ArmId;
  n: number;
  successes: number;
  prop: Proportion;
  medianPerceptionTokens: number;
  meanPerceptionTokens: number;
  medianTotalInputTokens: number;
  medianOutputTokens: number;
  medianSteps: number;
  totalUsd: number;
  /** Arm B, if every episode has it: the same pages in Playwright's plain snapshot */
  medianPlainPerceptionTokens?: number;
}

export function summarizeTasks(results: readonly TaskResult[]): ArmTaskSummary[] {
  const byArm = new Map<ArmId, TaskResult[]>();
  for (const r of results) {
    const list = byArm.get(r.arm) ?? [];
    list.push(r);
    byArm.set(r.arm, list);
  }
  const out: ArmTaskSummary[] = [];
  for (const [arm, rs] of [...byArm.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const successes = rs.filter((r) => r.success).length;
    const perc = rs.map((r) => r.perceptionInputTokens);
    const totalIn = rs.map((r) => r.perceptionInputTokens + r.otherInputTokens);
    out.push({
      arm,
      n: rs.length,
      successes,
      prop: wilsonInterval(successes, rs.length),
      medianPerceptionTokens: median(perc),
      meanPerceptionTokens: mean(perc),
      medianTotalInputTokens: median(totalIn),
      medianOutputTokens: median(rs.map((r) => r.outputTokens)),
      medianSteps: median(rs.map((r) => r.steps)),
      totalUsd: rs.reduce((s, r) => s + r.usd, 0),
      ...(rs.every((r) => r.plainPerceptionTokens !== undefined)
        ? { medianPlainPerceptionTokens: median(rs.map((r) => r.plainPerceptionTokens!)) }
        : {}),
    });
  }
  return out;
}

export interface TaskGateVerdict {
  tokenReductionPct: number;
  tokenPass: boolean;
  successDelta: number;
  successPass: boolean;
  pass: boolean;
  detail: string;
  /** paired inference on the A−B difference (present when per-task pairs are supplied) */
  paired?: PairedDifference;
  /**
   * True when the paired interval is too wide to distinguish "within 3 points"
   * from a real regression — i.e. the run is underpowered for the claim it makes.
   */
  underpowered?: boolean;
  /** the interval that allows for families of tasks (present when tasks have families) */
  clustered?: { low: number; high: number; families: number };
}

/**
 * Pair up per-task outcomes across arms. Only tasks with BOTH arms present are
 * paired — an unpaired task carries no information about the difference.
 */
function pairsFrom(results: readonly TaskResult[]): { a: boolean; b: boolean; family: string }[] {
  const byTask = new Map<string, { a?: boolean; b?: boolean; family?: string }>();
  for (const r of results) {
    if (r.arm !== "A" && r.arm !== "B") continue;
    const e = byTask.get(r.taskId) ?? {};
    if (r.arm === "A") e.a = r.success;
    else e.b = r.success;
    if (r.family !== undefined) e.family = r.family;
    byTask.set(r.taskId, e);
  }
  const out: { a: boolean; b: boolean; family: string }[] = [];
  for (const [id, { a, b, family }] of byTask) {
    // A task without a family is one of its own.
    if (a !== undefined && b !== undefined) out.push({ a, b, family: family ?? id });
  }
  return out;
}

/**
 * Decide the gate from the A and B summaries. Throws if either arm is absent.
 *
 * Pass `results` to get PAIRED inference on the success difference. The arms run
 * the same tasks, so the difference is a paired quantity: a point estimate with
 * no interval (what a bare "Δ 0.0 pts" is) cannot support a "within 3 points"
 * claim, and independent per-arm intervals answer a different question.
 */
export function taskGate(
  summaries: readonly ArmTaskSummary[],
  results?: readonly TaskResult[],
): TaskGateVerdict {
  const A = summaries.find((s) => s.arm === "A");
  const B = summaries.find((s) => s.arm === "B");
  if (!A || !B) throw new Error("taskGate needs both Arm A and Arm B results");

  // Arm B acts on Playwright's longer form, with references. The gate counts
  // against the plain one, so that the references do not make our saving larger.
  const plain = B.medianPlainPerceptionTokens;
  const tokenReductionPct = pctReduction(plain ?? B.medianPerceptionTokens, A.medianPerceptionTokens);
  const tokenPass = tokenReductionPct >= TASK_TOKEN_GATE_THRESHOLD;

  const pairs = results ? pairsFrom(results) : [];
  const paired = pairs.length > 0 ? pairedDifference(pairs) : undefined;

  const successDelta = paired ? paired.diff : A.prop.p - B.prop.p;
  const successPass = successDelta >= -SUCCESS_GATE_MARGIN;
  const pass = tokenPass && successPass;

  // The point estimate can clear the margin while the interval still admits a
  // large regression. Say so rather than letting the PASS stand unqualified.
  // With families, the wider of the two intervals decides.
  const clustered = results?.some((r) => r.family !== undefined) ? clusteredInterval(pairs) : undefined;
  const underpowered = paired
    ? Math.min(paired.low, clustered?.low ?? 1) < -SUCCESS_GATE_MARGIN
    : undefined;

  let detail =
    `token: ${tokenReductionPct.toFixed(1)}% median perception-token reduction vs B${
      plain === undefined
        ? ""
        : `'s pages without references (${pctReduction(B.medianPerceptionTokens, A.medianPerceptionTokens).toFixed(1)}% vs what B read)`
    } ` +
    `(gate ≥${TASK_TOKEN_GATE_THRESHOLD}%) → ${tokenPass ? "PASS" : "FAIL"}; ` +
    `success: A ${pct(A.prop.p)} vs B ${pct(B.prop.p)} (Δ ${(successDelta * 100).toFixed(1)} pts, ` +
    `gate ≥ -3 pts) → ${successPass ? "PASS" : "FAIL"}`;
  if (paired) {
    detail +=
      `; paired 95% CI on Δ [${(paired.low * 100).toFixed(1)}, ${(paired.high * 100).toFixed(1)}] pts, ` +
      `McNemar exact p=${paired.p.toFixed(3)} (n=${paired.table.n} pairs, ` +
      `${paired.table.onlyA} A-only / ${paired.table.onlyB} B-only wins)`;
    if (clustered) {
      detail +=
        `; allowing for ${clustered.families} task families ` +
        `[${(clustered.low * 100).toFixed(1)}, ${(clustered.high * 100).toFixed(1)}] pts`;
    }
    if (underpowered) {
      detail += ` — UNDERPOWERED: the interval still admits a regression worse than the 3-point margin`;
    }
  }
  return {
    tokenReductionPct,
    tokenPass,
    successDelta,
    successPass,
    pass,
    detail,
    ...(paired ? { paired } : {}),
    ...(underpowered !== undefined ? { underpowered } : {}),
    ...(clustered ? { clustered } : {}),
  };
}

function pct(p: number): string {
  return `${(p * 100).toFixed(0)}%`;
}

function ci(p: Proportion): string {
  return `${p.successes}/${p.n} (${pct(p.p)}, 95% CI ${pct(p.low)}–${pct(p.high)})`;
}

export function renderTaskMarkdown(results: readonly TaskResult[], meta: TaskBenchMeta): string {
  const summaries = summarizeTasks(results);
  const lines: string[] = [
    "# Task-success benchmark (Phase 4b)",
    "",
    `- date: ${meta.dateISO}`,
    `- agent model: \`${meta.model}\` · judge model: \`${meta.judgeModel}\``,
    `- max steps/task: ${meta.maxSteps}`,
    ...(meta.notes ?? []).map((n) => `- ${n}`),
    "",
    "## Arm summary",
    "",
    "| Arm | Success (95% Wilson) | Median perception tok/task | Median total input tok/task | Median output tok/task | Median steps | USD |",
    "|---|---|---:|---:|---:|---:|---:|",
  ];
  for (const s of summaries) {
    lines.push(
      `| ${s.arm} — ${ARM_LABELS[s.arm]} | ${ci(s.prop)} | ${Math.round(s.medianPerceptionTokens)} | ${Math.round(
        s.medianTotalInputTokens,
      )} | ${Math.round(s.medianOutputTokens)} | ${s.medianSteps} | ${s.totalUsd.toFixed(2)} |`,
    );
  }

  const plain = summaries.find((s) => s.arm === "B")?.medianPlainPerceptionTokens;
  if (plain !== undefined) {
    lines.push(
      "",
      "Arm B read Playwright's `ariaSnapshot({ mode: \"ai\" })`, which gives elements a reference to act on. The same pages in " +
        `its plain \`ariaSnapshot()\`, without references, come to **${Math.round(plain)}** tokens for the median task. ` +
        "The gate uses this smaller number.",
    );
  }

  const hasAB = summaries.some((s) => s.arm === "A") && summaries.some((s) => s.arm === "B");
  if (hasAB) {
    const g = taskGate(summaries, results);
    lines.push("", "## Gate (A vs B)", "", `**${g.pass ? "PASS" : "FAIL"}** — ${g.detail}`, "");

    if (g.paired) {
      const t = g.paired.table;
      lines.push(
        "### Paired analysis",
        "",
        "Both arms run the same tasks, so success is a PAIRED comparison — only",
        "the discordant pairs carry information about a difference.",
        "",
        "| | B succeeded | B failed |",
        "|---|---:|---:|",
        `| **A succeeded** | ${t.bothSuccess} | ${t.onlyA} |`,
        `| **A failed** | ${t.onlyB} | ${t.bothFail} |`,
        "",
        `- difference (A − B): **${(g.paired.diff * 100).toFixed(1)} pts**, 95% CI ` +
          `**[${(g.paired.low * 100).toFixed(1)}, ${(g.paired.high * 100).toFixed(1)}]** (Newcombe paired score interval)`,
        `- McNemar exact two-sided p = **${g.paired.p.toFixed(3)}** on ${t.onlyA + t.onlyB} discordant pair(s)`,
        ...(g.clustered
          ? [
              `- the tasks come from ${g.clustered.families} families that tend to pass or fail together; an interval ` +
                `that allows for this is **[${(g.clustered.low * 100).toFixed(1)}, ${(g.clustered.high * 100).toFixed(1)}]** ` +
                `(cluster bootstrap). The wider of the two decides whether the run is underpowered`,
            ]
          : []),
        "",
      );
      if (g.underpowered) {
        const need = pairedHalfWidthAt(t.n);
        lines.push(
          `> ⚠️ **Underpowered for the 3-point claim.** The interval reaches ` +
            `${(Math.min(g.paired.low, g.clustered?.low ?? 1) * 100).toFixed(1)} pts, so this run cannot rule out a regression ` +
            `larger than the gate's 3-point margin. At n=${t.n} pairs the achievable half-width is ` +
            `~${(need * 100).toFixed(0)} pts. "Within 3 points" is a claim this sample size cannot ` +
            `support — the gate's success half should be read as "no evidence of a difference", ` +
            `not "proven equivalent".`,
          "",
        );
      }
    }

    // Blinding: an unblinded episode was graded on arm-specific evidence.
    const blinded = results.filter((r) => r.judgeBlinded).length;
    if (blinded < results.length) {
      lines.push(
        `> Judge blinding: ${blinded}/${results.length} episodes graded from the arm-neutral page ` +
          `rendering. The remainder fell back to arm-specific perception (see transcripts) and carry ` +
          `a format confound.`,
        "",
      );
    } else {
      lines.push(
        `> Judge blinding: all ${results.length} episodes graded from the arm-neutral page rendering ` +
          `(identical extraction for both arms: \`document.body.innerText\`, preceded by a FORM STATE ` +
          `section from runs on or after 2026-12-16 r2), so the judge could not ` +
          `tell the arms apart from the page evidence.`,
        "",
      );
    }
  }

  // Where the right answer is known, check the judge against it.
  const known = results.filter((r) => r.answerMatch !== undefined);
  if (known.length > 0) {
    const lenient = known.filter((r) => r.success && !r.answerMatch);
    const strict = known.filter((r) => !r.success && r.answerMatch);
    const ids = (rs: readonly TaskResult[]): string =>
      rs.length ? ` (${rs.slice(0, 20).map((r) => `${r.taskId}-${r.arm}`).join(", ")}${rs.length > 20 ? ", …" : ""})` : "";
    const rate = (arm: ArmId): string => {
      const rs = known.filter((r) => r.arm === arm);
      return `${arm} ${rs.filter((r) => r.answerMatch).length}/${rs.length}`;
    };
    lines.push(
      "## Judge check",
      "",
      `${known.length} episodes have a known answer. Counting only whether the final answer contains it, with no ` +
        `judge: ${[...new Set(known.map((r) => r.arm))].sort().map(rate).join(", ")}.`,
      "",
      `- judge passed an answer without the known text: ${lenient.length}${ids(lenient)}`,
      `- judge failed an answer that has it (often: the page was not visited): ${strict.length}${ids(strict)}`,
      "",
    );
  }

  // Failure taxonomy — where the losses actually came from.
  const taxonomy = failureTaxonomy(results);
  if (taxonomy.size > 0) {
    lines.push("## Failure taxonomy", "", "| Arm | Failure kind | Count | Tasks |", "|---|---|---:|---|");
    for (const [arm, kinds] of [...taxonomy.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      for (const [kind, ids] of [...kinds.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        lines.push(`| ${arm} | ${FAILURE_LABELS[kind]} | ${ids.length} | ${ids.join(", ")} |`);
      }
    }
    lines.push(
      "",
      "> Only `addressing` (and weakly `step-budget`) failures are evidence about the perception " +
        "format. `site-error`, `wrong-answer`, and `harness-error` losses would have happened to any " +
        "perception layer and should not be read as either arm's fault.",
      "",
    );
  }

  lines.push(
    "",
    "## Per-task results",
    "",
    "| Task | Arm | Success | Steps | Perception tok | Other input tok | Output tok | Wall clock | Judge rationale |",
    "|---|---|---|---:|---:|---:|---:|---:|---|",
  );
  const sorted = [...results].sort((x, y) => x.taskId.localeCompare(y.taskId) || x.arm.localeCompare(y.arm));
  for (const r of sorted) {
    lines.push(
      `| ${r.taskId} | ${r.arm} | ${r.success ? "✅" : "❌"} | ${r.steps} | ${r.perceptionInputTokens} | ${
        r.otherInputTokens
      } | ${r.outputTokens} | ${(r.wallClockMs / 1000).toFixed(0)}s | ${escapeCell(r.judgeRationale)} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

export function renderTaskCsv(results: readonly TaskResult[]): string {
  const header =
    "taskId,arm,success,steps,perceptionInputTokens,otherInputTokens,outputTokens,wallClockMs,usd,finalAnswer,judgeRationale";
  const rows = results.map((r) =>
    [
      r.taskId,
      r.arm,
      r.success,
      r.steps,
      r.perceptionInputTokens,
      r.otherInputTokens,
      r.outputTokens,
      r.wallClockMs,
      r.usd.toFixed(4),
      csvQuote(r.finalAnswer ?? ""),
      csvQuote(r.judgeRationale),
    ].join(","),
  );
  return [header, ...rows].join("\n") + "\n";
}

function csvQuote(s: string): string {
  return `"${s.replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
}

function escapeCell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").slice(0, 200);
}
