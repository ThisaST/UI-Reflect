/**
 * Report rendering for the token-comparison table.
 *
 * Honesty rules baked in (docs/benchmark-harness.md §Statistical honesty):
 *   - Arm B (Playwright ARIA snapshot) is the REAL incumbent; Arm C (raw AXTree)
 *     is a STRAWMAN and is labelled as such in the output.
 *   - Both cl100k_base and o200k_base counts are reported.
 *   - Reduction is reported as median AND mean, with the full per-URL
 *     distribution kept (the table itself). Failed arms stay in the table; rows
 *     where the incumbent (B) itself failed can't form a valid A-vs-B ratio, so
 *     they are excluded from the summary and that exclusion is stated explicitly.
 *   - The token gate is one HALF of the full go/no-go (task success is the other,
 *     pending Phase 4b) — the report says so.
 */

import { median, mean } from "./stats.js";
import type { TokenRow } from "./token-table.js";

/** ≥30% median A-vs-B token reduction is the token half of the gate. */
export const TOKEN_GATE_THRESHOLD = 30;

export interface ReportMeta {
  host?: string;
  port?: number;
  timestamp?: string;
}

export interface TokenSummary {
  /** rows with valid A and B payloads (usable for A-vs-B comparison) */
  validRows: number;
  totalRows: number;
  excludedUrls: string[];
  medianReduction: { cl100k: number; o200k: number };
  meanReduction: { cl100k: number; o200k: number };
  /** does the o200k median clear the ≥30% token half of the gate? */
  tokenGatePass: boolean;
}

/** True when both A and B produced a real payload (a valid comparison exists). */
function isComparable(r: TokenRow): boolean {
  return !r.a.error && !r.b.error && r.b.tokens.o200k > 0 && r.a.tokens.o200k > 0;
}

/** Aggregate the A-vs-B reduction distribution over comparable rows. */
export function summarize(rows: TokenRow[]): TokenSummary {
  const comparable = rows.filter(isComparable);
  const excludedUrls = rows.filter((r) => !isComparable(r)).map((r) => r.url);

  const cl = comparable.map((r) => r.reductionVsB.cl100k);
  const o = comparable.map((r) => r.reductionVsB.o200k);

  const medianReduction = { cl100k: median(cl), o200k: median(o) };
  const meanReduction = { cl100k: mean(cl), o200k: mean(o) };

  return {
    validRows: comparable.length,
    totalRows: rows.length,
    excludedUrls,
    medianReduction,
    meanReduction,
    tokenGatePass: comparable.length > 0 && medianReduction.o200k >= TOKEN_GATE_THRESHOLD,
  };
}

function fmtPct(n: number): string {
  const s = n.toFixed(1);
  return n > 0 ? `+${s}%` : `${s}%`;
}

/** Reduction cell, or "n/a" when the incumbent arm failed (no valid ratio). */
function reductionCell(r: TokenRow, enc: "cl100k" | "o200k"): string {
  if (!isComparable(r)) return "n/a";
  return fmtPct(r.reductionVsB[enc]);
}

function tokenCell(value: number, error?: string): string {
  return error ? `err` : String(value);
}

/**
 * Fill the docs headline template for the token-only run:
 * "UI-Reflect delivered X% median token reduction vs Playwright ARIA snapshots …"
 */
export function headlineSentence(rows: TokenRow[]): string {
  const s = summarize(rows);
  if (s.validRows === 0) {
    return "UI-Reflect token comparison produced no comparable rows (every incumbent-arm snapshot failed) — investigate the run before quoting a number.";
  }
  const medO = s.medianReduction.o200k.toFixed(1);
  const meanO = s.meanReduction.o200k.toFixed(1);
  return (
    `UI-Reflect delivered ${medO}% median (${meanO}% mean) token reduction vs Playwright ARIA snapshots ` +
    `on N=${s.validRows} pages (o200k_base). Task-success comparison pending (Phase 4b), so the full ` +
    `go/no-go gate is not yet decided.`
  );
}

/** Render the full markdown report. */
export function renderMarkdown(rows: TokenRow[], meta: ReportMeta = {}): string {
  const s = summarize(rows);
  const anyArmError = rows.some((r) => r.a.error || r.b.error || r.c.error);

  const lines: string[] = [];
  lines.push("# UI-Reflect — Token Comparison Table");
  lines.push("");
  lines.push(
    "Serialization size only (no model calls, no cost). This is the cheap, immediately-publishable half of the benchmark.",
  );
  lines.push("");
  lines.push("**Arms:**");
  lines.push("");
  lines.push("- **Arm A (ours):** UI-Reflect IR (`reflectPage` → `serialize`).");
  lines.push(
    "- **Arm B (incumbent — the REAL bar):** Playwright `page.locator(\"body\").ariaSnapshot()` YAML. Actual Playwright output, not an approximation.",
  );
  lines.push(
    "- **Arm C (STRAWMAN):** raw `Accessibility.getFullAXTree` JSON. Beating this is trivial and proves nothing on its own — it is included only to show the easy win and is labelled a strawman throughout.",
  );
  lines.push("");
  if (meta.timestamp || meta.host) {
    lines.push(
      `Run: ${meta.timestamp ?? "(time n/a)"} against ${meta.host ?? "?"}:${meta.port ?? "?"}.`,
    );
    lines.push("");
  }

  // Per-URL table — both encodings, per the serialization-table rule.
  lines.push(
    "| URL | A cl100k | A o200k | B cl100k | B o200k | C cl100k | C o200k | A vs B (o200k) | A vs B (cl100k) |",
  );
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const r of rows) {
    lines.push(
      `| ${r.url} ` +
        `| ${tokenCell(r.a.tokens.cl100k, r.a.error)} | ${tokenCell(r.a.tokens.o200k, r.a.error)} ` +
        `| ${tokenCell(r.b.tokens.cl100k, r.b.error)} | ${tokenCell(r.b.tokens.o200k, r.b.error)} ` +
        `| ${tokenCell(r.c.tokens.cl100k, r.c.error)} | ${tokenCell(r.c.tokens.o200k, r.c.error)} ` +
        `| ${reductionCell(r, "o200k")} | ${reductionCell(r, "cl100k")} |`,
    );
  }
  lines.push("");

  // Summary.
  lines.push("## Summary (Arm A vs Arm B — the incumbent)");
  lines.push("");
  lines.push(`- Comparable rows: ${s.validRows}/${s.totalRows}.`);
  if (s.excludedUrls.length > 0) {
    lines.push(
      `- Excluded from summary (incumbent or IR arm failed — kept in the table above, not cherry-picked out): ${s.excludedUrls.join(", ")}.`,
    );
  }
  lines.push(
    `- **Median reduction:** ${fmtPct(s.medianReduction.o200k)} (o200k), ${fmtPct(s.medianReduction.cl100k)} (cl100k).`,
  );
  lines.push(
    `- **Mean reduction:** ${fmtPct(s.meanReduction.o200k)} (o200k), ${fmtPct(s.meanReduction.cl100k)} (cl100k).`,
  );
  lines.push(
    `- N is small: treat these as indicative, not precise. The full per-URL distribution is the table above (no averaging away the outliers).`,
  );
  lines.push("");

  // Token half of the gate.
  lines.push("## Token gate (one HALF of the go/no-go)");
  lines.push("");
  lines.push(
    `The full gate (docs/benchmark-harness.md) needs BOTH ≥${TOKEN_GATE_THRESHOLD}% median token reduction vs Arm B AND task success within 3 points. This run decides only the token half.`,
  );
  lines.push("");
  lines.push(
    `- Token half: **${s.tokenGatePass ? "PASS" : "FAIL"}** (median o200k reduction ${fmtPct(s.medianReduction.o200k)} vs the ≥${TOKEN_GATE_THRESHOLD}% bar).`,
  );
  lines.push("- Task-success half: **PENDING** (Phase 4b, needs API budget).");
  lines.push("");

  lines.push("## Headline");
  lines.push("");
  lines.push(`> ${headlineSentence(rows)}`);
  lines.push("");

  if (anyArmError) {
    lines.push("## Arm errors");
    lines.push("");
    for (const r of rows) {
      if (r.a.error) lines.push(`- ${r.url} — Arm A: ${r.a.error}`);
      if (r.b.error) lines.push(`- ${r.url} — Arm B: ${r.b.error}`);
      if (r.c.error) lines.push(`- ${r.url} — Arm C: ${r.c.error}`);
    }
    lines.push("");
  }

  lines.push("---");
  lines.push(
    "_Arm C (raw AXTree) is a strawman; the meaningful comparison is Arm A vs Arm B (Playwright ARIA snapshot, the incumbent). Token counts use real tokenizers (js-tiktoken), never character proxies._",
  );
  lines.push("");
  return lines.join("\n");
}

/** CSV escaping: quote fields containing comma, quote, or newline. */
function csvField(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Render the raw per-URL data as CSV (one row per URL, errors included). */
export function renderCsv(rows: TokenRow[]): string {
  const header = [
    "url",
    "a_cl100k",
    "a_o200k",
    "a_nodes",
    "a_error",
    "b_cl100k",
    "b_o200k",
    "b_nodes",
    "b_error",
    "c_cl100k",
    "c_o200k",
    "c_nodes",
    "c_error",
    "a_vs_b_cl100k_pct",
    "a_vs_b_o200k_pct",
    "a_vs_c_o200k_pct",
  ];
  const out: string[] = [header.join(",")];
  for (const r of rows) {
    out.push(
      [
        r.url,
        r.a.tokens.cl100k,
        r.a.tokens.o200k,
        r.a.nodes ?? "",
        r.a.error ?? "",
        r.b.tokens.cl100k,
        r.b.tokens.o200k,
        r.b.nodes ?? "",
        r.b.error ?? "",
        r.c.tokens.cl100k,
        r.c.tokens.o200k,
        r.c.nodes ?? "",
        r.c.error ?? "",
        r.reductionVsB.cl100k.toFixed(2),
        r.reductionVsB.o200k.toFixed(2),
        r.reductionVsC.o200k.toFixed(2),
      ]
        .map(csvField)
        .join(","),
    );
  }
  return out.join("\n") + "\n";
}
