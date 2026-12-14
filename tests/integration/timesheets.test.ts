import { describe, expect, it } from "vitest";
import { getTimesheet, lastTimesheetParams, saveTimesheet } from "@/lib/services/timesheets";
import { DEFAULT_PARAMS, monthDays } from "@/lib/timesheet";
import { createTestUser } from "../helpers/db";

const params = { ...DEFAULT_PARAMS, baseSalary: 500_000 };

describe("saved timesheets", () => {
  it("keeps one timesheet per month and replaces it on the next save", async () => {
    const u = await createTestUser("ts");
    const days = monthDays("2026-12");
    days[0] = { shift: "16:00-02:00", type: "normal" };
    await saveTimesheet(u.id, { month: "2026-12", params, days });
    days[1] = { shift: "21:00-09:00", type: "holiday" };
    await saveTimesheet(u.id, { month: "2026-12", params: { ...params, normHours: 160 }, days });
    const saved = (await getTimesheet(u.id, "2026-12"))!;
    expect(saved.params.normHours).toBe(160);
    expect(saved.days).toHaveLength(31);
    expect(saved.days[1]).toEqual({ shift: "21:00-09:00", type: "holiday" });
    expect(await getTimesheet(u.id, "2027-01")).toBeNull();
  });

  it("is private to its owner", async () => {
    const a = await createTestUser("ts");
    const b = await createTestUser("ts");
    await saveTimesheet(a.id, { month: "2026-12", params, days: monthDays("2026-12") });
    expect(await getTimesheet(b.id, "2026-12")).toBeNull();
    expect(await lastTimesheetParams(b.id)).toBeNull();
  });

  it("offers the newest month's rates for a new one", async () => {
    const u = await createTestUser("ts");
    await saveTimesheet(u.id, { month: "2026-12", params: { ...params, normHours: 175 }, days: monthDays("2026-12") });
    await saveTimesheet(u.id, { month: "2026-11", params: { ...params, normHours: 168 }, days: monthDays("2026-11") });
    expect((await lastTimesheetParams(u.id))?.normHours).toBe(175);
  });
});
