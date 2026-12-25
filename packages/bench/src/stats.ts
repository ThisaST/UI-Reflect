/**
 * Statistical honesty utilities.
 *
 * The go/no-go gate (docs/benchmark-harness.md) is decided on ~50 tasks, which
 * gives WIDE confidence intervals. We never report a bare success rate: every
 * proportion ships with a 95% Wilson interval, and every token-reduction figure
 * ships as BOTH median and mean with the per-task distribution kept intact.
 *
 * These are pure functions with no I/O so they are trivially unit-testable and
 * reusable by both the token table (this phase) and the task-success runner
 * (Phase 4b).
 */

/** A proportion with its Wilson score interval, ready to render as "x/N". */
export interface Proportion {
  successes: number;
  n: number;
  /** point estimate successes/n (0 when n===0) */
  p: number;
  /** lower/upper bounds of the 95% (by default) Wilson score interval */
  low: number;
  high: number;
  z: number;
}

/**
 * Wilson score interval for a binomial proportion — the honest small-N choice
 * (the naive normal approximation misbehaves near 0/1 and for small N). `z`
 * defaults to 1.96 for a 95% two-sided interval.
 *
 * With n===0 we return a degenerate [0,1] interval rather than dividing by zero.
 */
export function wilsonInterval(successes: number, n: number, z = 1.96): Proportion {
  if (!Number.isFinite(successes) || !Number.isFinite(n) || successes < 0 || n < 0) {
    throw new RangeError("wilsonInterval: successes and n must be non-negative finite numbers");
  }
  if (successes > n) {
    throw new RangeError("wilsonInterval: successes cannot exceed n");
  }
  if (n === 0) {
    return { successes, n, p: 0, low: 0, high: 1, z };
  }

  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;

  return {
    successes,
    n,
    p,
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
    z,
  };
}

/** Arithmetic mean. Returns 0 for an empty input (documented, not thrown). */
export function mean(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  let sum = 0;
  for (const x of xs) sum += x;
  return sum / xs.length;
}

/**
 * Median. For an even count this averages the two central values. Sorts a copy,
 * so the caller's array order is preserved. Returns 0 for empty input.
 */
export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2 : s[mid]!;
}

/**
 * Percent reduction of `candidate` versus `baseline`, i.e. how much smaller the
 * candidate is: (baseline - candidate) / baseline * 100. Positive = candidate is
 * smaller (the win). A baseline of 0 yields 0 (no meaningful reduction).
 */
export function pctReduction(baseline: number, candidate: number): number {
  if (baseline === 0) return 0;
  return ((baseline - candidate) / baseline) * 100;
}

/* ----------------------------------------------------------------------------
 * PAIRED statistics.
 *
 * Both arms run the SAME task list on the same pages, so the success comparison
 * is a paired design. Treating the two arms as independent samples (two separate
 * Wilson intervals) is the wrong inference for the A−B delta: it ignores the
 * pairing and gives no interval on the difference at all. The gate is a claim
 * ABOUT THE DIFFERENCE, so the difference is what needs an interval and a test.
 * ------------------------------------------------------------------------- */

/** The 2×2 discordance table of a paired binary comparison. */
export interface PairedTable {
  /** both arms succeeded */
  bothSuccess: number;
  /** A succeeded, B failed (discordant, favors A) */
  onlyA: number;
  /** B succeeded, A failed (discordant, favors B) */
  onlyB: number;
  /** both arms failed */
  bothFail: number;
  /** number of pairs = sum of the four cells */
  n: number;
}

/** Build the paired table from per-task outcome pairs. */
export function pairedTable(pairs: readonly { a: boolean; b: boolean }[]): PairedTable {
  let bothSuccess = 0;
  let onlyA = 0;
  let onlyB = 0;
  let bothFail = 0;
  for (const { a, b } of pairs) {
    if (a && b) bothSuccess++;
    else if (a && !b) onlyA++;
    else if (!a && b) onlyB++;
    else bothFail++;
  }
  return { bothSuccess, onlyA, onlyB, bothFail, n: pairs.length };
}

/**
 * McNemar's EXACT test (two-sided) on the discordant pairs. Only the discordant
 * cells carry information about a difference: under H0 each discordant pair is a
 * fair coin, so the p-value is an exact two-sided binomial tail on
 * Binomial(onlyA + onlyB, 0.5).
 *
 * The exact form (not the chi-square approximation) is the right choice here —
 * at N≈50 with high success rates the discordant count is small, exactly where
 * the chi-square approximation misbehaves.
 *
 * With no discordant pairs the data contain no evidence of a difference: p = 1.
 */
export function mcnemarExactP(onlyA: number, onlyB: number): number {
  if (!Number.isInteger(onlyA) || !Number.isInteger(onlyB) || onlyA < 0 || onlyB < 0) {
    throw new RangeError("mcnemarExactP: discordant counts must be non-negative integers");
  }
  const n = onlyA + onlyB;
  if (n === 0) return 1;
  const k = Math.min(onlyA, onlyB);
  // Two-sided exact: 2 × the smaller tail, clamped at 1.
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += binomPmfHalf(i, n);
  return Math.min(1, 2 * tail);
}

/** P(X = k) for X ~ Binomial(n, 0.5), computed in log space to stay exact-ish for large n. */
function binomPmfHalf(k: number, n: number): number {
  return Math.exp(logChoose(n, k) - n * Math.LN2);
}

function logChoose(n: number, k: number): number {
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/** Lanczos approximation of log Γ(x) — plenty accurate for our counts. */
function logGamma(x: number): number {
  const g = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let a = 0.99999999999980993;
  const t = z + 7.5;
  for (let i = 0; i < g.length; i++) a += g[i]! / (z + i + 1);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}

/** A paired difference (A − B) with a confidence interval and an exact test. */
export interface PairedDifference {
  table: PairedTable;
  /** Arm A success rate */
  pA: number;
  /** Arm B success rate */
  pB: number;
  /** point estimate pA − pB */
  diff: number;
  /** lower/upper bounds of the 95% interval on the DIFFERENCE */
  low: number;
  high: number;
  /** two-sided McNemar exact p-value */
  p: number;
}

/**
 * Newcombe's method 10 ("square-and-add" score interval) for the difference of
 * two PAIRED proportions: build Wilson intervals for each arm, then combine them
 * with an estimate of the pairing correlation φ. This is the standard
 * recommendation for paired binary data at small N — it keeps Wilson's good
 * small-sample behavior near 0/1 while correctly narrowing the interval to
 * reflect that the same tasks were run twice.
 *
 * Reference: Newcombe RG, "Interval estimation for the difference between
 * independent proportions" / paired companion paper, Statistics in Medicine 1998.
 */
export function pairedDifference(
  pairs: readonly { a: boolean; b: boolean }[],
  z = 1.96,
): PairedDifference {
  const table = pairedTable(pairs);
  const { bothSuccess: aCell, onlyA: b, onlyB: c, bothFail: d, n } = table;
  if (n === 0) {
    return { table, pA: 0, pB: 0, diff: 0, low: -1, high: 1, p: 1 };
  }

  const pA = (aCell + b) / n;
  const pB = (aCell + c) / n;
  const diff = pA - pB;

  const wA = wilsonInterval(aCell + b, n, z);
  const wB = wilsonInterval(aCell + c, n, z);

  /*
   * φ: the pairing correlation.
   *
   * Estimated from cells with a +0.5 continuity adjustment. This is NOT
   * cosmetic. The raw estimate (ad − bc)/√(margins) hits exactly ±1 whenever a
   * discordant cell is empty, and at φ=1 with symmetric Wilson bounds the
   * square-and-add term collapses to (du − el)² = 0 — i.e. a ZERO-WIDTH
   * confidence interval. A pilot with 2 pairs really did render "95% CI
   * [0.0, 0.0]", which would be a false claim of perfect certainty from two
   * observations.
   *
   * The adjustment shrinks φ away from the degenerate ±1 in exactly the sparse
   * regime where the raw estimate is least trustworthy, and its influence
   * vanishes as the cells grow — so large sweeps are unaffected while small
   * ones stop over-claiming. Applied to φ only; the point estimate and the
   * Wilson marginals stay untouched.
   */
  const c0 = 0.5;
  const aA = aCell + c0;
  const bA = b + c0;
  const cA = c + c0;
  const dA = d + c0;
  const denomSq = (aA + bA) * (cA + dA) * (aA + cA) * (bA + dA);
  const phi = denomSq > 0 ? (aA * dA - bA * cA) / Math.sqrt(denomSq) : 0;

  const dl = pA - wA.low;
  const eu = wB.high - pB;
  const du = wA.high - pA;
  const el = pB - wB.low;

  const lowTerm = dl * dl - 2 * phi * dl * eu + eu * eu;
  const highTerm = du * du - 2 * phi * du * el + el * el;

  return {
    table,
    pA,
    pB,
    diff,
    low: Math.max(-1, diff - Math.sqrt(Math.max(0, lowTerm))),
    high: Math.min(1, diff + Math.sqrt(Math.max(0, highTerm))),
    p: mcnemarExactP(b, c),
  };
}

/**
 * A 95% interval on A − B that allows for tasks of one family passing or failing
 * together: whole families are drawn with replacement (a cluster bootstrap),
 * with a fixed seed so that a report can be rebuilt. Forty "open category X"
 * tasks are not forty independent looks at the format.
 *
 * With few families or almost no disagreement it is too narrow (with none it has
 * no width at all), so never use it alone: see how `taskGate` takes the wider of
 * this and the Newcombe interval.
 */
export function clusteredInterval(
  pairs: readonly { a: boolean; b: boolean; family: string }[],
  draws = 10_000,
): { low: number; high: number; families: number } {
  const by = new Map<string, { d: number; n: number }>();
  for (const p of pairs) {
    const f = by.get(p.family) ?? { d: 0, n: 0 };
    f.d += Number(p.a) - Number(p.b);
    f.n += 1;
    by.set(p.family, f);
  }
  const fams = [...by.values()];
  if (fams.length === 0) return { low: -1, high: 1, families: 0 };
  let seed = 20261224;
  const rand = (): number => {
    // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const diffs: number[] = [];
  for (let i = 0; i < draws; i++) {
    let d = 0;
    let n = 0;
    for (let j = 0; j < fams.length; j++) {
      const f = fams[Math.floor(rand() * fams.length)]!;
      d += f.d;
      n += f.n;
    }
    diffs.push(d / n);
  }
  diffs.sort((x, y) => x - y);
  return {
    low: diffs[Math.floor(draws * 0.025)]!,
    high: diffs[Math.ceil(draws * 0.975) - 1]!,
    families: fams.length,
  };
}

/**
 * Smallest true difference this many paired tasks could reliably detect, as a
 * sanity check on whether the sweep is even powered for the gate's ±3-point
 * margin. Returns the half-width of the paired interval under a worst-case
 * discordance assumption (every discordant pair split evenly).
 *
 * This exists to keep the report honest: if the achievable half-width is 15
 * points, a measured "Δ 0.0 pts" says almost nothing about a 3-point claim.
 */
export function pairedHalfWidthAt(n: number, discordantRate = 0.2, z = 1.96): number {
  if (n <= 0) return 1;
  const discordant = Math.round(n * discordantRate);
  const half = Math.floor(discordant / 2);
  const concordantSuccess = n - discordant;
  const pairs: { a: boolean; b: boolean }[] = [];
  for (let i = 0; i < concordantSuccess; i++) pairs.push({ a: true, b: true });
  for (let i = 0; i < half; i++) pairs.push({ a: true, b: false });
  for (let i = 0; i < discordant - half; i++) pairs.push({ a: false, b: true });
  const r = pairedDifference(pairs, z);
  return (r.high - r.low) / 2;
}
