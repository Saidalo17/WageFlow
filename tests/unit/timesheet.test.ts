import { describe, expect, it } from "vitest";
import {
  computeDay,
  computeTimesheet,
  daysInMonth,
  DEFAULT_PARAMS,
  monthDays,
  parseShift,
  type TimesheetDay,
  type TimesheetParams,
} from "@/lib/timesheet";

// 1 paid minute = 100 minor units, which keeps the expected numbers easy to read
const P: TimesheetParams = { ...DEFAULT_PARAMS, baseSalary: 1_050_000, coefficient: 1 };
const hours = (shift: string, type: TimesheetDay["type"] = "normal", next: TimesheetDay["type"] = "normal") => {
  const d = computeDay({ shift, type }, next, P);
  return { day: d.dayMinutes / 60, night: d.nightMinutes / 60, worked: d.workedMinutes / 60, paid: d.paidMinutes / 60 };
};

describe("reading a shift", () => {
  it("understands shifts across midnight and a lunch time", () => {
    expect(parseShift("16:00-03:00")).toEqual({ start: 960, end: 1620, lunchAt: null });
    expect(parseShift(" 15:00 – 03:00 / 21:30 ")).toEqual({ start: 900, end: 1620, lunchAt: 1290 });
    expect(parseShift("09:00-18:00")).toEqual({ start: 540, end: 1080, lunchAt: null });
    expect(parseShift("21:00-24:00")?.end).toBe(1440);
  });

  it("refuses text that is not a shift", () => {
    for (const bad of ["", "abc", "16:00", "16-03-05", "25:00-03:00", "16:75-18:00", "1/2/3", "24:00-03:00"]) {
      expect(parseShift(bad), bad).toBeNull();
    }
  });
});

// The same situations as the examples sheet of the source spreadsheet
describe("hours, as in the spreadsheet", () => {
  it("a plain evening shift: day x1, night x1.5", () => {
    expect(hours("16:00-02:00")).toEqual({ day: 6, night: 4, worked: 10, paid: 12 });
  });

  it("a shift running into a holiday is paid x2 from midnight", () => {
    expect(hours("16:00-09:00", "normal", "holiday")).toMatchObject({ worked: 17, paid: 27 });
    expect(hours("16:00-09:00 / 21:00", "normal", "holiday")).toMatchObject({ worked: 16.5, paid: 26.5 });
  });

  it("a holiday shift into a normal day", () => {
    expect(hours("09:00-03:00 / 14:00", "holiday")).toMatchObject({ worked: 17.5, paid: 33.5 });
  });

  it("lunch is taken off the part of the shift it starts in", () => {
    expect(hours("16:00-03:00 / 21:00")).toEqual({ day: 5.5, night: 5, worked: 10.5, paid: 13 });
    expect(hours("16:00-03:00 / 23:00")).toEqual({ day: 6, night: 4.5, worked: 10.5, paid: 12.75 });
    expect(hours("16:00-09:00 / 01:00")).toMatchObject({ day: 9, night: 7.5 });
    expect(hours("16:00-09:00 / 07:00")).toMatchObject({ day: 8.5, night: 8 });
  });

  it("sick leave is 8 hours at 60%, unpaid leave is nothing", () => {
    expect(hours("", "sick")).toEqual({ day: 8, night: 0, worked: 8, paid: 4.8 });
    expect(hours("16:00-02:00", "unpaid")).toEqual({ day: 0, night: 0, worked: 0, paid: 0 });
    expect(hours("", "holiday")).toEqual({ day: 0, night: 0, worked: 0, paid: 0 });
  });

  it("marks unreadable input", () => {
    expect(computeDay({ shift: "evening", type: "normal" }, "normal", P).invalid).toBe(true);
  });
});

describe("a month", () => {
  const month = monthDays("2026-12");
  month[0] = { shift: "16:00-02:00", type: "normal" };
  month[30] = { shift: "21:00-09:00", type: "holiday" };

  it("adds the days up and takes the tax from the unrounded total", () => {
    const r = computeTimesheet(month, P);
    expect(r.days).toHaveLength(31);
    expect(r.shiftDays).toBe(2);
    expect(r.holidayDays).toBe(1);
    // 12 paid hours + holiday 3 h x2 + next month's 9 h at normal rates (6 night x1.5 + 3 day)
    expect(r.paidMinutes).toBe((12 + 6 + 12) * 60);
    expect(r.gross).toBe(180_000);
    expect(r.net).toBe(158_400);
    expect(r.tax).toBe(21_600);
    expect(r.overNormMinutes).toBe((22 - 175) * 60);
  });

  it("can treat the 1st of the next month as a holiday", () => {
    const r = computeTimesheet(month, { ...P, nextMonthStartsHoliday: true });
    expect(r.paidMinutes).toBe((12 + 6 + 18) * 60);
  });

  it("knows month lengths and pads saved days", () => {
    expect(daysInMonth("2026-12")).toBe(31);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(monthDays("2027-02", month)).toHaveLength(28);
  });

  it("does not divide by zero without a norm", () => {
    expect(computeTimesheet(month, { ...P, normHours: 0 }).gross).toBe(0);
  });
});
