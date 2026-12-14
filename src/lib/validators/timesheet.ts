import { z } from "zod";
import { isRealDate } from "@/lib/period";
import { DAY_TYPES, daysInMonth, isMonthKey } from "@/lib/timesheet";

/** Error messages are translation keys (salary.timesheet.errors.<key>). */

const between = (min: number, max: number) => z.number({ error: "params" }).min(min, { error: "params" }).max(max, { error: "params" });

export const timesheetParamsSchema = z.object({
  baseSalary: z.number({ error: "params" }).int({ error: "params" }).min(0, { error: "params" }).max(100_000_000_000, { error: "params" }),
  coefficient: between(0.5, 3),
  normHours: between(1, 744),
  lunchMinutes: z.number().int({ error: "params" }).min(0, { error: "params" }).max(240, { error: "params" }),
  nightMultiplier: between(1, 5),
  holidayMultiplier: between(1, 5),
  sickHours: between(0, 24),
  sickShare: between(0, 1),
  taxRate: between(0, 0.9),
  nextMonthStartsHoliday: z.boolean(),
});

export const timesheetSchema = z
  .object({
    month: z.string().refine(isMonthKey, { error: "params" }),
    params: timesheetParamsSchema,
    days: z.array(z.object({ shift: z.string().max(40, { error: "shift" }), type: z.enum(DAY_TYPES) })).max(31, { error: "params" }),
  })
  .refine((v) => !isMonthKey(v.month) || v.days.length === daysInMonth(v.month), { error: "params", path: ["days"] });

export const timesheetRecordSchema = z.object({
  payDate: z.string().refine(isRealDate, { error: "date" }),
  title: z.string().trim().max(80, { error: "params" }),
  addToIncome: z.boolean(),
});
