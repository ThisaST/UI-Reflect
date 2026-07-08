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
