import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { timesheets } from "@/lib/db/schema";
import type { TimesheetDay, TimesheetParams } from "@/lib/timesheet";
import { DEFAULT_PARAMS } from "@/lib/timesheet";

/** Every function takes the signed-in user's id and puts it in the WHERE clause. */

export type SavedTimesheet = { month: string; params: TimesheetParams; days: TimesheetDay[] };

export async function getTimesheet(userId: string, month: string): Promise<SavedTimesheet | null> {
  const [row] = await db
    .select({ params: timesheets.params, days: timesheets.days })
    .from(timesheets)
    .where(and(eq(timesheets.userId, userId), eq(timesheets.month, month)));
  if (!row) return null;
  return { month, params: { ...DEFAULT_PARAMS, ...JSON.parse(row.params) }, days: JSON.parse(row.days) };
}

/** The parameters of the user's most recently saved month: the starting point for a new one. */
export async function lastTimesheetParams(userId: string): Promise<TimesheetParams | null> {
  const rows = await db.select({ month: timesheets.month, params: timesheets.params }).from(timesheets).where(eq(timesheets.userId, userId));
  const latest = rows.sort((a, b) => b.month.localeCompare(a.month))[0];
  return latest ? { ...DEFAULT_PARAMS, ...JSON.parse(latest.params) } : null;
}

export async function saveTimesheet(userId: string, v: SavedTimesheet) {
  const values = { params: JSON.stringify(v.params), days: JSON.stringify(v.days), updatedAt: Date.now() };
  await db
    .insert(timesheets)
    .values({ userId, month: v.month, ...values })
    .onConflictDoUpdate({ target: [timesheets.userId, timesheets.month], set: values });
}
