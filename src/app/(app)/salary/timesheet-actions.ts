"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { minorDigits } from "@/lib/money";
import { insertSalaryRecord } from "@/lib/services/salary";
import { addPayAsIncome } from "@/lib/services/salary-income";
import { saveTimesheet } from "@/lib/services/timesheets";
import { getCurrentUser } from "@/lib/session";
import { computeTimesheet, minuteRate } from "@/lib/timesheet";
import { timesheetRecordSchema, timesheetSchema } from "@/lib/validators/timesheet";
import { MAX_AMOUNT_MAJOR } from "@/lib/validators/transaction";

export type TimesheetActionResult = { ok: true } | { ok: false; error: string };

const firstError = (issues: { message: string }[]) => issues[0]?.message ?? "params";

export async function saveTimesheetAction(input: unknown): Promise<TimesheetActionResult> {
  const user = await getCurrentUser();
  const parsed = timesheetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error.issues) };
  try {
    await saveTimesheet(user.id, parsed.data);
  } catch (e) {
    console.error("saveTimesheetAction failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "generic" };
  }
  return { ok: true };
}

/**
 * Saves the timesheet and puts its result into the salary history. The money is worked out again here from the
 * shifts, so the stored numbers never depend on what the browser computed.
 */
export async function addTimesheetToHistory(input: unknown, record: unknown): Promise<TimesheetActionResult> {
  const user = await getCurrentUser();
  const parsed = timesheetSchema.safeParse(input);
  const extra = timesheetRecordSchema.safeParse(record);
  if (!parsed.success) return { ok: false, error: firstError(parsed.error.issues) };
  if (!extra.success) return { ok: false, error: firstError(extra.error.issues) };

  const { params, days } = parsed.data;
  const result = computeTimesheet(days, params);
  if (result.days.some((d) => d.invalid)) return { ok: false, error: "shift" };
  if (result.gross <= 0) return { ok: false, error: "nothing" };
  if (result.gross > MAX_AMOUNT_MAJOR * 10 ** minorDigits(user.currency)) return { ok: false, error: "params" };

  const t = await getTranslations("salary.timesheet");
  const deductions = result.tax > 0 ? [{ label: t("tax"), kind: "percent" as const, value: Math.round(params.taxRate * 10_000) }] : [];
  const title = extra.data.title || null;
  try {
    await saveTimesheet(user.id, parsed.data);
    await insertSalaryRecord(user.id, {
      currency: user.currency,
      country: null,
      title,
      payDate: extra.data.payDate,
      mode: "shifts",
      rate: Math.round(params.baseSalary * params.coefficient),
      quantity: Math.round((result.paidMinutes / 60) * 100),
      monthHours: Math.round(params.normHours * 100),
      dayHours: 800,
      overtimeHours: 0,
      overtimeMultiplier: 150,
      deductions,
      result: {
        basePay: result.gross,
        overtimePay: 0,
        bonusTotal: 0,
        gross: result.gross,
        deductions: deductions.map((d) => ({ ...d, amount: result.tax })),
        deductionTotal: result.tax,
        net: result.net,
        hourlyRate: Math.round(minuteRate(params) * 60),
        dailyRate: Math.round(minuteRate(params) * 60 * 8),
      },
      bonuses: [],
    });
  } catch (e) {
    console.error("addTimesheetToHistory failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "generic" };
  }

  if (extra.data.addToIncome && result.net > 0) {
    try {
      await addPayAsIncome(user.id, { net: result.net, payDate: extra.data.payDate, note: title });
    } catch (e) {
      console.error("addTimesheetToHistory income failed", e instanceof Error ? e.message : e);
      revalidatePath("/", "layout");
      return { ok: false, error: "incomeFailed" };
    }
  }

  revalidatePath("/", "layout");
  return { ok: true };
}
