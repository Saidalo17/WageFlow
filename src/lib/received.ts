/**
 * "I got this much in hand": works back to the pay before tax and spreads both over the dates of a month.
 * Money is in minor units; the daily figures always add up to the totals exactly.
 */

import { daysInMonth } from "@/lib/timesheet";

/** Splits `total` by `weights` (largest remainder), so the parts sum to the total. All zero weights give all zeros. */
export function splitByWeight(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((s, p) => s + p, 0);
  const order = exact.map((v, i) => ({ i, rest: v - parts[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    if (weights[i] > 0) {
      parts[i] += 1;
      left -= 1;
    }
  }
  return parts;
}

/** 1 for Monday to Friday, 0 for the weekend: used when there is no timesheet for the month. */
export function weekdayWeights(month: string): number[] {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: daysInMonth(month) }, (_, i) => {
    const day = new Date(Date.UTC(y, m - 1, i + 1)).getUTCDay();
    return day === 0 || day === 6 ? 0 : 1;
  });
}

export type ReceivedBreakdown = {
  gross: number;
  tax: number;
  net: number;
  days: { gross: number; tax: number; net: number }[];
};

/** `taxRate` is a share (0.12 = 12%), below 1. */
export function breakdownReceived(net: number, taxRate: number, weights: number[]): ReceivedBreakdown {
  const rate = taxRate > 0 && taxRate < 1 ? taxRate : 0;
  const gross = Math.round(net / (1 - rate));
  const grossDays = splitByWeight(gross, weights);
  const netDays = splitByWeight(net, weights);
  return {
    gross,
    tax: gross - net,
    net,
    days: grossDays.map((g, i) => ({ gross: g, net: netDays[i], tax: g - netDays[i] })),
  };
}
