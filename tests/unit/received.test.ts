import { describe, expect, it } from "vitest";
import { breakdownReceived, splitByWeight, weekdayWeights } from "@/lib/received";

const sum = (list: number[]) => list.reduce((s, n) => s + n, 0);

describe("splitting an amount over days", () => {
  it("adds up to the total exactly, whatever the rounding", () => {
    for (const total of [1, 100, 1001, 999_999_937]) {
      const parts = splitByWeight(total, [1, 2, 0, 3, 1]);
      expect(sum(parts)).toBe(total);
      expect(parts[2]).toBe(0);
    }
  });

  it("is proportional to the weights", () => {
    expect(splitByWeight(600, [1, 2, 3])).toEqual([100, 200, 300]);
  });

  it("gives nothing when no day counts", () => {
    expect(splitByWeight(500, [0, 0])).toEqual([0, 0]);
  });
});

describe("from the amount in hand back to the pay", () => {
  it("adds the tax on top and keeps every day consistent", () => {
    const r = breakdownReceived(880_000, 0.12, [1, 1, 0, 2]);
    expect(r.gross).toBe(1_000_000);
    expect(r.tax).toBe(120_000);
    expect(sum(r.days.map((d) => d.gross))).toBe(1_000_000);
    expect(sum(r.days.map((d) => d.net))).toBe(880_000);
    expect(r.days[3]).toEqual({ gross: 500_000, net: 440_000, tax: 60_000 });
    for (const d of r.days) expect(d.gross - d.tax).toBe(d.net);
  });

  it("works without tax, and ignores a nonsense rate", () => {
    expect(breakdownReceived(5000, 0, [1]).gross).toBe(5000);
    expect(breakdownReceived(5000, 1, [1]).gross).toBe(5000);
  });

  it("knows the working days of a month", () => {
    const w = weekdayWeights("2026-12");
    expect(w).toHaveLength(31);
    expect(sum(w)).toBe(23);
    expect(w[0]).toBe(1); // Tuesday 1 December
    expect(w[4]).toBe(0); // Saturday 5 December
  });
});
