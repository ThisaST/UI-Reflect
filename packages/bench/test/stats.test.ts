import { describe, it, expect } from "vitest";
import { wilsonInterval, median, mean, pctReduction } from "../src/stats.js";

describe("wilsonInterval", () => {
  it("matches a known 95% interval (12/20)", () => {
    // 12/20 = 0.60; Wilson 95% ≈ [0.3866, 0.7812] (standard reference value).
    const w = wilsonInterval(12, 20);
    expect(w.p).toBeCloseTo(0.6, 10);
    expect(w.low).toBeCloseTo(0.3866, 4);
    expect(w.high).toBeCloseTo(0.7812, 4);
  });

  it("matches a known interval near the boundary (50/50)", () => {
    // 50/50 = 1.0; Wilson 95% lower bound ≈ 0.9286, upper clamped to 1.
    const w = wilsonInterval(50, 50);
    expect(w.p).toBe(1);
    expect(w.low).toBeCloseTo(0.9286, 4);
    expect(w.high).toBe(1);
  });

  it("centers below 0.5 for 0 successes and stays within [0,1]", () => {
    const w = wilsonInterval(0, 30);
    expect(w.p).toBe(0);
    expect(w.low).toBe(0);
    expect(w.high).toBeGreaterThan(0);
    expect(w.high).toBeLessThan(0.2);
  });

  it("returns a degenerate [0,1] for n=0 rather than dividing by zero", () => {
    const w = wilsonInterval(0, 0);
    expect(w.low).toBe(0);
    expect(w.high).toBe(1);
  });

  it("rejects impossible inputs", () => {
    expect(() => wilsonInterval(5, 3)).toThrow();
    expect(() => wilsonInterval(-1, 3)).toThrow();
  });
});

describe("median", () => {
  it("odd count returns the middle value", () => {
    expect(median([3, 1, 2])).toBe(2);
  });
  it("even count averages the two central values", () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
  it("does not mutate the caller's array", () => {
    const xs = [3, 1, 2];
    median(xs);
    expect(xs).toEqual([3, 1, 2]);
  });
  it("empty input returns 0", () => {
    expect(median([])).toBe(0);
  });
});

describe("mean", () => {
  it("averages", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
  });
  it("empty input returns 0", () => {
    expect(mean([])).toBe(0);
  });
});

describe("pctReduction", () => {
  it("positive when the candidate is smaller than the baseline", () => {
    // 1000 -> 400 is a 60% reduction.
    expect(pctReduction(1000, 400)).toBeCloseTo(60, 10);
  });
  it("negative when the candidate is larger (a regression)", () => {
    expect(pctReduction(400, 1000)).toBeCloseTo(-150, 10);
  });
  it("zero baseline yields 0 (no meaningful reduction)", () => {
    expect(pctReduction(0, 100)).toBe(0);
  });
});
