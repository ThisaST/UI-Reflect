/** docs/results-post.md may only say what the reports next to this package say. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { median, pairedDifference, pctReduction } from "../src/stats.js";
import type { TaskResult } from "../src/task-runner.js";

const read = (p: string): string => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const report = (p: string): string => read(`packages/bench/report/${p}`);
const post = read("docs/results-post.md").replace(/\s+/g, " ");
const says = (...parts: string[]): void => parts.forEach((p) => expect(post).toContain(p));
const pct = (x: number): string => `${Math.abs(x).toFixed(1)}%`;
const num = (x: number): string => x.toLocaleString("en-US");

const pages = report("perception-modes.md").split("\n").filter((l) => /^\| [a-z.-]+\.[a-z]+\//.test(l)).map((l) => {
  const c = l.split("|").map((s) => s.trim());
  return { page: c[1]!.replace(/\/$/, ""), aria: +c[2]!, outline: +c[6]!, agent: +c[7]!, open: +c[8]! };
});
const page = (name: string): (typeof pages)[number] => pages.find((p) => p.page.includes(name))!;

function sweep(dir: string): { a: TaskResult[]; b: TaskResult[] } {
  const url = new URL(`../report/${dir}/transcripts/`, import.meta.url);
  const all = readdirSync(url).map((f) => JSON.parse(readFileSync(new URL(f, url), "utf8")) as TaskResult);
  const arm = (x: string): TaskResult[] => all.filter((r) => r.arm === x).sort((p, q) => (p.taskId < q.taskId ? -1 : 1));
  return { a: arm("A"), b: arm("B") };
}
const total = (rs: TaskResult[], k: "perceptionInputTokens" | "usd"): number => rs.reduce((s, r) => s + r[k], 0);

describe("the results post", () => {
  it("has every page of the token report, with the right numbers", () => {
    expect(pages).toHaveLength(18);
    for (const p of pages)
      says(`| ${p.page} | ${num(p.aria)} | ${num(p.agent)} | ${pct(pctReduction(p.aria, p.agent))} | ${num(p.open)} | ${pct(pctReduction(p.aria, p.open))} |`);
    const med = (k: "agent" | "open" | "outline"): string => pct(median(pages.map((p) => pctReduction(p.aria, p[k]))));
    says(`(${med("agent")} at the median)`, `list open (${med("open")})`, `a single page (${med("outline")})`);
    const s = (name: string, k: "agent" | "open"): string => pct(pctReduction(page(name).aria, page(name)[k]));
    says(`Hacker News saves ${s("ycombinator", "agent")}, but ${s("ycombinator", "open")}`, `from ${s("books.", "agent")} to ${s("books.", "open")}`,
      `${s("openlibrary", "agent")} on Open Library, ${s("selenium", "agent")} on a plain form`,
      `takes ${s("playwright.dev", "agent")} fewer as served and ${s("playwright.dev", "open")} fewer with lists open`);
  });

  it("gives the losses as measured", () => {
    const july = report("token-comparison.csv").split("\n").find((l) => l.includes("playwright.dev"))!.split(",");
    expect(pctReduction(+july[6]!, +july[2]!)).toBeCloseTo(-13.3, 1);
    says("playwright.dev, −13.3%");
    const flows = report("session-bench.md");
    const flow = (name: string, row: string): string[] => flows.slice(flows.indexOf(`### \`${name}\``)).split("\n").find((l) => l.startsWith(`| ${row} |`))!.split("|").map((c) => c.trim());
    says(`costs ${num(+flow("form-fill", "`bare`")[2]!)} tokens against ${num(+flow("form-fill", "Playwright ARIA")[2]!)} (${flow("form-fill", "`bare`")[4]} fewer)`,
      `and ${flow("form-fill", "`diff`")[2]} if only what changed`, `The four clicks save ${flow("incremental-dom", "`bare`")[4]}`);
    expect(report("diff-replay.md")).toMatch(/keeps earlier results\) \| 578661 \| 471683 \| \*\*18\.5%\*\*[\s\S]*\*\*-14\.2%\*\*/);
    says("they save 18.5%", "cost 14.2% more");
  });

  it("gives the task runs as recorded", () => {
    const ok = (rs: TaskResult[]): string => `${rs.filter((r) => r.success).length}/${rs.length}`;
    const sign = (x: number): string => `${x < 0 ? "−" : "+"}${Math.abs(x * 100).toFixed(1)}`;
    for (const [dir, name] of [["claude-opus-5-5", "Run 1, 2026-12-16"], ["claude-opus-5-5-r2", "Run 2, after fixes"]] as const) {
      const { a, b } = sweep(dir);
      const d = pairedDifference(a.map((r, i) => ({ a: r.success, b: b[i]!.success })));
      expect(a.map((r) => r.taskId)).toEqual(b.map((r) => r.taskId));
      says(`| ${name} | ${ok(a)} | ${ok(b)} | ${sign(d.diff)} points (${sign(d.low)} to ${sign(d.high)}) |`);
    }
    const { a, b } = sweep("claude-opus-5-5-r2");
    const [A, B] = [total(a, "perceptionInputTokens"), total(b, "perceptionInputTokens")];
    says(`${(A / 1e6).toFixed(2)} million tokens against ${(B / 1e6).toFixed(2)} million, **${pct(pctReduction(B, A))} fewer**`,
      `$${total(a, "usd").toFixed(2)} against $${total(b, "usd").toFixed(2)}`,
      `in the middle saves ${pct(median(a.map((r, i) => pctReduction(b[i]!.perceptionInputTokens, r.perceptionInputTokens))))}`,
      `quoted ${pct(pctReduction(median(b.map((r) => r.perceptionInputTokens)), median(a.map((r) => r.perceptionInputTokens))))}`);
    const wiki = (rs: TaskResult[]): number => total(rs.filter((r) => r.taskId.startsWith("wiki-")), "perceptionInputTokens");
    expect(wiki(a) / A).toBeGreaterThan(0.5);
    expect(wiki(b) / B).toBeGreaterThan(0.5);
    const [pa, pb] = [a, b].map((rs) => rs.find((r) => r.taskId === "playwright-docs-intro")!) as [TaskResult, TaskResult];
    says(`cost us ${pct(pctReduction(pb.perceptionInputTokens, pa.perceptionInputTokens))} more`);
    expect(pa.steps - pb.steps).toBe(1);
    // Holding text back: as many tokens as the normal mode, within 1%.
    expect(Math.abs(total(sweep("claude-opus-5-5-outline").a, "perceptionInputTokens") / A - 1)).toBeLessThan(0.01);
  });

  it("does not make the pilot look like more than it is", () => {
    const rows = report("task-success.csv").split("\n").slice(1).filter(Boolean).map((l) => l.split(","));
    const wins = (arm: string): Map<string, boolean> => new Map(rows.filter((r) => r[1] === arm).map((r) => [r[0]!, r[2] === "true"]));
    const [a, b] = [wins("A"), wins("B")];
    expect([a.size, b.size]).toEqual([10, 10]);
    const d = pairedDifference([...a].map(([id, ok]) => ({ a: ok, b: b.get(id)! })));
    expect(d.pA).toBe(0.8);
    expect(d.pB).toBe(0.8);
    says("The pilot was underpowered.", "10 tasks", "8 of 10 with each format", `±${(d.high * 100).toFixed(1)} points`);
  });

  it("agrees with the go/no-go summary", () => {
    const page = read("docs/go-no-go.md").replace(/\s+/g, " ");
    const saved = (dir: string): string => {
      const { a, b } = sweep(dir);
      return pct(pctReduction(total(b, "perceptionInputTokens"), total(a, "perceptionInputTokens"))).slice(0, -1);
    };
    expect(page).toContain(`${saved("claude-opus-5-5")}% and ${saved("claude-opus-5-5-r2")}% fewer page tokens`);
    const estimate = report("sweep-estimate.md");
    const cost = (model: string): string => new RegExp(`\\| ${model} .*\\*\\*(\\$\\d+)\\*\\* \\|`).exec(estimate)![1]!;
    expect(page).toContain(`about ${cost("claude-opus-5-6")} and ${/about ([\d.]+) hours/.exec(estimate)![1]} hours on Claude Opus 5.6, or ${cost("claude-sonnet-5-6")} on Sonnet 5.6`);
    const chance = (n: number): string[] => [...estimate.split("\n").find((l) => l.startsWith(`| ${n} | ±`))!.matchAll(/(\d+)%/g)].map((m) => m[1]!);
    expect(page).toContain(`chance of ${chance(427)[1]} to ${chance(427)[0]}%, 800 tasks with ${chance(800)[1]} to ${chance(800)[0]}%`);
  });

  it("agrees with the measurement against browser-use and Stagehand", () => {
    const rival = report("rival-formats.md").split("\n");
    const row = (start: string): string[] => rival.find((l) => l.startsWith(`| ${start}`))!.split("|").map((c) => c.trim());
    const [bu, sh, aria] = [row("browser-use, nothing cut"), row("Stagehand"), row(`Playwright ARIA snapshot | ${/Playwright ARIA snapshot \| ([\d.]+)%/.exec(rival.join("\n"))![1]}`)];
    const abs = (x: string): string => x.replace("-", "");
    expect([bu[2]![0], bu[4]![0], bu[6]![0]]).toEqual(["-", "-", "-"]); // ours is longer
    says(`ours with lists open is ${abs(bu[4]!)} longer`, `With nothing clipped, ours is ${abs(bu[6]!)} longer`, `ours is still ${abs(bu[2]!)} longer`, `(median ${bu[8]})`,
      `Ours takes ${sh[4]} fewer tokens with lists open and ${sh[6]} fewer with nothing clipped, and is smaller on ${sh[5]!.replace("of", "of the")} pages`,
      `With nothing clipped, the saving is ${aria[6]}`);
    const drafts = read("docs/drafts/pitches.md").replace(/\s+/g, " ");
    expect(drafts).toContain(`| ${sh[2]} shorter | ${sh[4]} shorter | ${sh[6]} shorter |`);
    expect(drafts).toContain(`| ${abs(bu[2]!)} **longer** | ${abs(bu[4]!)} **longer** | ${abs(bu[6]!)} **longer** |`);
    const pages = rival.filter((l) => /^\| [a-z.-]+\.[a-z]+/.test(l) && !l.startsWith("| browser-use")).map((l) => l.split("|").map((c) => c.trim()));
    expect(pages).toHaveLength(18);
    // Cut by default: its text keeps fewer words than the whole.
    const share = (c: string): number => Number(/\((\d+)%/.exec(c)![1]);
    expect(drafts).toContain(`${pages.filter((p) => share(p[6]!) < share(p[7]!)).length} were over the default`);
    const page = read("docs/go-no-go.md").replace(/\s+/g, " ");
    expect(page).toContain(`ours is ${abs(bu[2]!)} longer as served and ${abs(bu[4]!)} longer with lists open`);
    expect(page).toContain(`we are ${sh[4]} shorter`);
  });

  it("gives the trial of the shorter format as recorded", () => {
    const { a, b } = sweep("trial-opus-5-6-short");
    const wins = (rs: TaskResult[]): string => `${rs.filter((r) => r.success).length} of ${rs.length}`;
    const plain = b.reduce((s, r) => s + r.plainPerceptionTokens!, 0);
    const saved = pct(pctReduction(plain, total(a, "perceptionInputTokens")));
    says(`they passed ${wins(a)} with it and ${wins(b)} with Playwright's, for ${saved} fewer page tokens`);
    const page = read("docs/go-no-go.md").replace(/\s+/g, " ");
    const k = (x: number): string => `${Math.round(x / 1000)},000`.replace(/^(\d)(\d{3}),/, "$1,$2,");
    expect(page).toContain(`with ${k(total(a, "perceptionInputTokens"))} page tokens against ${k(total(b, "perceptionInputTokens"))}, or ${k(plain)} without references (${saved} fewer)`);
    const before = sweep("trial-opus-5-6-refs").a;
    const same = a.map((r, i) => i).filter((i) => a[i]!.steps === before[i]!.steps);
    const less = (ids: number[]): string => pct(pctReduction(total(ids.map((i) => before[i]!), "perceptionInputTokens"), total(ids.map((i) => a[i]!), "perceptionInputTokens")));
    expect(page).toContain(`read ${less(a.map((_, i) => i))} less than the day before`);
    expect(page).toContain(`on the other ${same.length} tasks it is ${less(same)}`);
  });

  it("gives the 427-task sweep as recorded, everywhere it is quoted", () => {
    const rows = report("sweep-sonnet-5-6/task-success.csv").split("\n").slice(1).filter(Boolean).map((l) => l.split(","));
    const arm = (x: string): string[][] => rows.filter((r) => r[1] === x).sort((p, q) => (p[0]! < q[0]! ? -1 : 1));
    const [a, b] = [arm("A"), arm("B")];
    const tasks = JSON.parse(read("packages/bench/tasks/sweep-tasks.json")) as unknown[];
    expect([a.length, b.length]).toEqual([tasks.length, tasks.length]);
    expect(a.map((r) => r[0])).toEqual(b.map((r) => r[0]));
    const sum = (rs: string[][], col: number): number => rs.reduce((s, r) => s + Number(r[col]), 0);
    const ok = (rs: string[][]): number => rs.filter((r) => r[2] === "true").length;
    const diff = (keep: (id: string) => boolean): ReturnType<typeof pairedDifference> =>
      pairedDifference(a.flatMap((r, i) => (keep(r[0]!) ? [{ a: r[2] === "true", b: b[i]![2] === "true" }] : [])));
    const d = diff(() => true);
    says(`| Solved | ${ok(a)}/${a.length} | ${ok(b)}/${b.length} | ${d.diff.toFixed(1)} points (95% interval −${Math.abs(d.low * 100).toFixed(1)} to +${(d.high * 100).toFixed(1)}) |`,
      `| Page tokens | ${num(sum(a, 4))} | ${num(sum(b, 4))} | ${pct(pctReduction(sum(b, 4), sum(a, 4)))} fewer |`,
      `| $${sum(a, 8).toFixed(2)} | $${sum(b, 8).toFixed(2)} | ${pct(pctReduction(sum(b, 8), sum(a, 8)))} less |`,
      `| Steps | ${num(sum(a, 3))} | ${num(sum(b, 3))} | ${pct(pctReduction(sum(b, 3), sum(a, 3)))} more |`,
      `| Time | ${num(Math.round(sum(a, 7) / 1000))} s | ${num(Math.round(sum(b, 7) / 1000))} s | ${pct(pctReduction(sum(b, 7), sum(a, 7)))} more |`);
    // The tasks of the earlier trials, left out.
    const tried = new Set(sweep("trial-opus-5-6-short").a.map((r) => r.taskId));
    const fresh = (rs: string[][]): string[][] => rs.filter((r) => !tried.has(r[0]!));
    says(`Without them it is ${ok(fresh(a))} against ${ok(fresh(b))} of ${fresh(a).length}`);
    const f = diff((id) => !tried.has(id));
    expect(f.low).toBeGreaterThan(-0.03);
    expect(report("held-out-result.md").replace(/\s+/g, " ")).toContain(`−${Math.abs(f.diff * 100).toFixed(1)} points (−${Math.abs(f.low * 100).toFixed(1)} to +${(f.high * 100).toFixed(1)})`);
  });
});
