import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { serialize } from "../src/serialize.js";
import { serializeText } from "../src/serialize-text.js";
import { measureTokens, tokensPerNode } from "../src/tokens.js";
import { loadFixtures, BASELINE_PATH } from "./fixtures.js";

/**
 * Token discipline is the product. This suite enforces two things:
 *  1. Average tokens/node across the fixtures meets the Phase 1 budget (≤25).
 *  2. No fixture's serialized token count grows >5% versus the committed
 *     baseline without an explicit, reviewed exception.
 *
 * TOKEN_BUDGET_EXCEPTION: to intentionally accept growth, delete the affected
 * entry from fixtures/token-baseline.json in the same PR and explain why in the
 * PR description. The baseline then re-bootstraps on the next run.
 */

const GROWTH_LIMIT = 1.05; // +5%
const PER_NODE_BUDGET = 25;

interface BaselineEntry {
  nodes: number;
  cl100k: number;
  o200k: number;
  /** TEXT (serializeText) tokens — the actual product wire format. */
  textCl100k: number;
  textO200k: number;
}
type Baseline = Record<string, BaselineEntry>;

function loadBaseline(): Baseline {
  return existsSync(BASELINE_PATH)
    ? (JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Baseline)
    : {};
}

describe("token budget", () => {
  const fixtures = loadFixtures();
  const baseline = loadBaseline();
  const current: Baseline = {};

  for (const { name, tree } of fixtures) {
    const s = serialize(tree);
    const t = serializeText(tree);
    current[name] = {
      nodes: tree.nodes.length,
      cl100k: measureTokens(s, "cl100k_base"),
      o200k: measureTokens(s, "o200k_base"),
      textCl100k: measureTokens(t, "cl100k_base"),
      textO200k: measureTokens(t, "o200k_base"),
    };
  }

  it("real tokenizer, not char count (sanity)", () => {
    // "hello world" is 2 tokens in both cl100k and o200k, not 11 chars.
    expect(measureTokens("hello world", "cl100k_base")).toBe(2);
    expect(measureTokens("hello world", "o200k_base")).toBe(2);
  });

  it(`averages ≤ ${PER_NODE_BUDGET} tokens/node across fixtures (o200k)`, () => {
    let totalTokens = 0;
    let totalNodes = 0;
    for (const { tree } of fixtures) {
      totalTokens += tokensPerNode(tree, "o200k_base") * tree.nodes.length;
      totalNodes += tree.nodes.length;
    }
    const avg = totalTokens / totalNodes;
    // eslint-disable-next-line no-console
    console.log(`avg tokens/node (o200k): ${avg.toFixed(2)}`);
    expect(avg).toBeLessThanOrEqual(PER_NODE_BUDGET);
  });

  it("no fixture regresses >5% vs baseline", () => {
    let bootstrapped = false;
    for (const { name } of fixtures) {
      const cur = current[name]!;
      const base = baseline[name];
      if (!base) {
        bootstrapped = true;
        continue; // new/exempted fixture — will be written to baseline below
      }
      expect(
        cur.o200k,
        `${name} JSON o200k grew: ${base.o200k} → ${cur.o200k}`,
      ).toBeLessThanOrEqual(Math.ceil(base.o200k * GROWTH_LIMIT));
      expect(
        cur.cl100k,
        `${name} JSON cl100k grew: ${base.cl100k} → ${cur.cl100k}`,
      ).toBeLessThanOrEqual(Math.ceil(base.cl100k * GROWTH_LIMIT));
      // The TEXT format is the actual product wire format — gate it too. Older
      // baselines without TEXT columns are treated as needing a refresh.
      if (base.textO200k === undefined) {
        bootstrapped = true;
      } else {
        expect(
          cur.textO200k,
          `${name} TEXT o200k grew: ${base.textO200k} → ${cur.textO200k}`,
        ).toBeLessThanOrEqual(Math.ceil(base.textO200k * GROWTH_LIMIT));
        expect(
          cur.textCl100k,
          `${name} TEXT cl100k grew: ${base.textCl100k} → ${cur.textCl100k}`,
        ).toBeLessThanOrEqual(Math.ceil(base.textCl100k * GROWTH_LIMIT));
      }
    }

    // Establish/refresh the baseline for any fixture missing from it.
    if (bootstrapped || Object.keys(baseline).length === 0) {
      const merged = { ...baseline, ...pickMissing(current, baseline) };
      writeFileSync(BASELINE_PATH, JSON.stringify(merged, null, 2) + "\n");
    }
  });
});

function pickMissing(current: Baseline, baseline: Baseline): Baseline {
  const out: Baseline = {};
  for (const [k, v] of Object.entries(current)) {
    if (!(k in baseline)) out[k] = v;
  }
  return out;
}

/**
 * Headline evidence for the Phase-4 go/no-go gate: does the indentation TEXT
 * format undercut minified JSON (and, by proxy, ARIA YAML)? Prints a table and
 * asserts TEXT never *loses* to JSON on any fixture (o200k).
 */
describe("serialization format comparison — JSON vs TEXT (o200k)", () => {
  const fixtures = loadFixtures();

  it("TEXT is no larger than JSON on every fixture, and prints the table", () => {
    const rows: string[] = [];
    rows.push(
      "fixture".padEnd(12) +
        "nodes".padStart(7) +
        "json".padStart(8) +
        "text".padStart(8) +
        "reduction".padStart(12),
    );
    let jsonTotal = 0;
    let textTotal = 0;
    for (const { name, tree } of fixtures) {
      const json = measureTokens(serialize(tree), "o200k_base");
      const text = measureTokens(serializeText(tree), "o200k_base");
      jsonTotal += json;
      textTotal += text;
      const pct = ((1 - text / json) * 100).toFixed(1) + "%";
      rows.push(
        name.padEnd(12) +
          String(tree.nodes.length).padStart(7) +
          String(json).padStart(8) +
          String(text).padStart(8) +
          pct.padStart(12),
      );
      // TEXT must never be worse than JSON.
      expect(text, `${name}: TEXT (${text}) larger than JSON (${json})`).toBeLessThanOrEqual(json);
    }
    const totalPct = ((1 - textTotal / jsonTotal) * 100).toFixed(1) + "%";
    rows.push(
      "TOTAL".padEnd(12) +
        "".padStart(7) +
        String(jsonTotal).padStart(8) +
        String(textTotal).padStart(8) +
        totalPct.padStart(12),
    );
    // eslint-disable-next-line no-console
    console.log("\n" + rows.join("\n") + "\n");
  });
});
