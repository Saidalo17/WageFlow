import { z } from "zod";
import { isMonthKey } from "@/lib/timesheet";

/** Error messages are translation keys (salary.received.errors.<key>). */

export const receivedMonth = z.string().refine(isMonthKey, { error: "generic" });

export const receivedSchema = z.object({
  month: receivedMonth,
  /** Amount in hand, minor units of the user's currency. */
  net: z.number({ error: "amount" }).int({ error: "amount" }).positive({ error: "amount" }).max(100_000_000_000, { error: "amount" }),
  /** Share: 0.12 = 12%. */
  taxRate: z.number({ error: "tax" }).min(0, { error: "tax" }).max(0.9, { error: "tax" }),
});
