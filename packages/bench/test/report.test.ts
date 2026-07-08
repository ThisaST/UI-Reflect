import { describe, it, expect } from "vitest";
import { assembleRow } from "../src/token-table.js";
import {
  renderMarkdown,
  renderCsv,
  summarize,
  headlineSentence,
  TOKEN_GATE_THRESHOLD,
} from "../src/report.js";
import type { ArmResult } from "../src/arms.js";

/** Build an ArmResult with explicit token counts (report math is token-driven). */
function arm(
  id: "A" | "B" | "C",
  o200k: number,
  cl100k = o200k,
  extra: Partial<ArmResult> = {},
): ArmResult {
  return { arm: id, payload: "x".repeat(o200k), tokens: { cl100k, o200k }, nodes: o200k, ...extra };
}

/** A row where A is `pct`% smaller than B on o200k. */
function rowAtReduction(url: string, bTokens: number, pct: number): ReturnType<typeof assembleRow> {
  const aTokens = Math.round(bTokens * (1 - pct / 100));
  return assembleRow(url, arm("A", aTokens), arm("B", bTokens), arm("C", bTokens * 3));
}

describe("assembleRow reduction math", () => {
  it("computes A-vs-B and A-vs-C reductions", () => {
    const r = assembleRow("u", arm("A", 400), arm("B", 1000), arm("C", 4000));
    expect(r.reductionVsB.o200k).toBeCloseTo(60, 6);
    expect(r.reductionVsC.o200k).toBeCloseTo(90, 6);
  });
});

describe("summarize", () => {
  it("reports median AND mean over comparable rows", () => {
    const rows = [
      rowAtReduction("a", 1000, 40),
      rowAtReduction("b", 1000, 50),
      rowAtReduction("c", 1000, 60),
    ];
    const s = summarize(rows);
    expect(s.validRows).toBe(3);
    expect(s.medianReduction.o200k).toBeCloseTo(50, 6);
    expect(s.meanReduction.o200k).toBeCloseTo(50, 6);
    expect(s.tokenGatePass).toBe(true); // median 50 >= 30
  });

  it("fails the token gate when median reduction is below the threshold", () => {
    const rows = [rowAtReduction("a", 1000, 10), rowAtReduction("b", 1000, 20)];
    const s = summarize(rows);
    expect(s.medianReduction.o200k).toBeLessThan(TOKEN_GATE_THRESHOLD);
    expect(s.tokenGatePass).toBe(false);
  });

  it("excludes rows where the incumbent (B) failed, but keeps them in the row set", () => {
    const good = rowAtReduction("good", 1000, 50);
    const bFailed = assembleRow(
      "broken",
      arm("A", 400),
      { arm: "B", payload: "", tokens: { cl100k: 0, o200k: 0 }, error: "nav timeout" },
      arm("C", 3000),
    );
    const s = summarize([good, bFailed]);
    expect(s.totalRows).toBe(2);
    expect(s.validRows).toBe(1);
    expect(s.excludedUrls).toContain("broken");
  });
});

describe("headlineSentence", () => {
  it("fills the docs template with the median and N", () => {
    const rows = [rowAtReduction("a", 1000, 40), rowAtReduction("b", 1000, 60)];
    const line = headlineSentence(rows);
    expect(line).toContain("median");
    expect(line).toContain("Playwright ARIA snapshots");
    expect(line).toContain("N=2");
    expect(line).toMatch(/50\.0% median/);
  });

  it("refuses to quote a number when no rows are comparable", () => {
    const bFailed = assembleRow(
      "broken",
      arm("A", 400),
      { arm: "B", payload: "", tokens: { cl100k: 0, o200k: 0 }, error: "x" },
      arm("C", 3000),
    );
    expect(headlineSentence([bFailed])).toContain("no comparable rows");
  });
});

describe("renderMarkdown", () => {
  const rows = [rowAtReduction("https://example.com", 1000, 55)];
  const md = renderMarkdown(rows, { host: "localhost", port: 9222, timestamp: "2026-07-08T00:00:00Z" });

  it("labels Arm B the incumbent and Arm C a strawman", () => {
    expect(md).toMatch(/Arm B \(incumbent/);
    expect(md).toMatch(/STRAWMAN/);
  });

  it("reports both cl100k and o200k columns", () => {
    expect(md).toContain("A cl100k");
    expect(md).toContain("A o200k");
  });

  it("states the token gate is only half of the go/no-go", () => {
    expect(md).toMatch(/one HALF of the go\/no-go/);
    expect(md).toMatch(/Task-success half: \*\*PENDING\*\*/);
  });

  it("renders a PASS verdict when the median clears 30%", () => {
    expect(md).toMatch(/Token half: \*\*PASS\*\*/);
  });

  it("surfaces arm errors in a dedicated section", () => {
    const withErr = renderMarkdown([
      assembleRow(
        "u",
        arm("A", 100),
        { arm: "B", payload: "", tokens: { cl100k: 0, o200k: 0 }, error: "boom" },
        arm("C", 300),
      ),
    ]);
    expect(withErr).toContain("Arm errors");
    expect(withErr).toContain("boom");
  });
});

describe("renderCsv", () => {
  it("emits a header and one row per URL with reduction fields", () => {
    const rows = [rowAtReduction("https://example.com", 1000, 50)];
    const csv = renderCsv(rows);
    const [header, first] = csv.trim().split("\n");
    expect(header).toContain("a_o200k");
    expect(header).toContain("a_vs_b_o200k_pct");
    expect(first).toContain("https://example.com");
    expect(first).toContain("50.00");
  });

  it("escapes fields containing commas", () => {
    const rows = [
      assembleRow(
        "https://x.com/a,b",
        arm("A", 100),
        arm("B", 200),
        arm("C", 300),
      ),
    ];
    const csv = renderCsv(rows);
    expect(csv).toContain('"https://x.com/a,b"');
  });
});
