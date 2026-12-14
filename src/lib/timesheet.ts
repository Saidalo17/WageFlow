/**
 * Shift timesheet pay. Pure functions, used in the browser and again on the server when saving.
 *
 * A shift is typed as "16:00-03:00" or "16:00-03:00 / 21:00" (the part after "/" is when lunch starts).
 * Day hours are 06:00-22:00, night hours 22:00-06:00. Time after midnight belongs to the next date, so it is paid
 * by that date's type (a shift that runs into a holiday is paid at the holiday rate from 00:00).
 *
 * Time is kept in whole minutes, so no rounding creeps in; money is in minor units.
 */

export const DAY_TYPES = ["normal", "holiday", "sick", "unpaid"] as const;
export type DayType = (typeof DAY_TYPES)[number];

export type TimesheetDay = { shift: string; type: DayType };

export type TimesheetParams = {
  /** Base monthly salary, minor units. */
  baseSalary: number;
  /** Multiplies the base salary to get the gross salary (1.13636 = 12% tax added on top). */
  coefficient: number;
  /** Standard working hours of the month. */
  normHours: number;
  lunchMinutes: number;
  nightMultiplier: number;
  holidayMultiplier: number;
  sickHours: number;
  /** Share of the sick hours that is paid (0.6 = 60%). */
  sickShare: number;
  /** Income tax share (0.12 = 12%). */
  taxRate: number;
  /** The 1st of the next month is a holiday (for a shift that crosses midnight on the last day). */
  nextMonthStartsHoliday: boolean;
};

export const DEFAULT_PARAMS: TimesheetParams = {
  baseSalary: 0,
  coefficient: 1.13636,
  normHours: 175,
  lunchMinutes: 30,
  nightMultiplier: 1.5,
  holidayMultiplier: 2,
  sickHours: 8,
  sickShare: 0.6,
  taxRate: 0.12,
  nextMonthStartsHoliday: false,
};

export type Shift = { start: number; end: number; lunchAt: number | null };

const DAY = 24 * 60;
const DAY_FROM = 6 * 60;
const DAY_TO = 22 * 60;

function clock(text: string, allow24 = false): number | null {
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59 || h > 24 || (h === 24 && (!allow24 || min > 0))) return null;
  return h * 60 + min;
}

/**
 * "16:00-03:00 / 21:00" -> minutes from the start of the shift's own date. An end not later than the start
 * means the next day. Returns null for text that is not a shift.
 */
export function parseShift(text: string): Shift | null {
  const [range, lunch, extra] = text.replace(/[–—]/g, "-").split("/");
  if (extra !== undefined) return null;
  const parts = range.split("-");
  if (parts.length !== 2) return null;
  const start = clock(parts[0]);
  let end = clock(parts[1], true);
  if (start === null || end === null) return null;
  if (end <= start) end += DAY;

  let lunchAt: number | null = null;
  if (lunch !== undefined) {
    const at = clock(lunch);
    // an unreadable lunch time still means "there was a lunch": it is taken an hour into the shift, as in the sheet
    lunchAt = at === null ? start + 60 : at < start ? at + DAY : at;
  }
  return { start, end, lunchAt };
}

type Minutes = { todayDay: number; todayNight: number; nextDay: number; nextNight: number };

const overlap = (from: number, to: number, a: number, b: number) => Math.max(0, Math.min(to, b) - Math.max(from, a));

/** Splits a shift into day and night minutes of its own date and of the following date, lunch taken off. */
export function splitShift(shift: Shift, lunchMinutes: number): Minutes {
  const { start, end, lunchAt } = shift;
  const todayDayRaw = overlap(start, end, DAY_FROM, DAY_TO);
  const nextDayRaw = overlap(start, end, DAY + DAY_FROM, DAY + DAY_TO);
  const todayNightRaw = Math.max(0, Math.min(end, DAY) - start) - todayDayRaw;
  const nextNightRaw = end > DAY ? end - DAY - nextDayRaw : 0;

  // Lunch comes off the part of the shift it starts in
  let sector: keyof Minutes | null = null;
  if (lunchAt !== null) {
    if (lunchAt < DAY) sector = lunchAt >= DAY_FROM && lunchAt < DAY_TO ? "todayDay" : "todayNight";
    else sector = lunchAt >= DAY + DAY_FROM && lunchAt < DAY + DAY_TO ? "nextDay" : "nextNight";
  }
  const less = (key: keyof Minutes, value: number) => Math.max(0, value - (sector === key ? lunchMinutes : 0));

  return {
    todayDay: less("todayDay", todayDayRaw),
    todayNight: less("todayNight", todayNightRaw),
    nextDay: end > DAY ? less("nextDay", nextDayRaw) : 0,
    nextNight: end > DAY ? less("nextNight", nextNightRaw) : 0,
  };
}

export type DayResult = {
  /** The text in the shift box is not a shift. */
  invalid: boolean;
  dayMinutes: number;
  nightMinutes: number;
  /** Actual time, minutes. */
  workedMinutes: number;
  /** Time after the night, holiday and sick rules, minutes. */
  paidMinutes: number;
  /** Gross pay of this date, minor units (rounded for display; the total is rounded once). */
  gross: number;
};

/** Gross pay of one paid minute, unrounded. */
export function minuteRate(p: TimesheetParams): number {
  return p.normHours > 0 ? (p.baseSalary * p.coefficient) / (p.normHours * 60) : 0;
}

export function computeDay(day: TimesheetDay, nextType: DayType, p: TimesheetParams): DayResult {
  const empty = { invalid: false, dayMinutes: 0, nightMinutes: 0, workedMinutes: 0, paidMinutes: 0, gross: 0 };
  if (day.type === "unpaid") return empty;

  const rate = minuteRate(p);
  if (day.type === "sick") {
    const worked = p.sickHours * 60;
    const paid = Math.round(worked * p.sickShare);
    return { invalid: false, dayMinutes: worked, nightMinutes: 0, workedMinutes: worked, paidMinutes: paid, gross: Math.round(paid * rate) };
  }

  if (!day.shift.trim()) return empty;
  const shift = parseShift(day.shift);
  if (!shift) return { ...empty, invalid: true };

  const m = splitShift(shift, p.lunchMinutes);
  const pay = (type: DayType, dayPart: number, nightPart: number) =>
    type === "holiday" ? (dayPart + nightPart) * p.holidayMultiplier : dayPart + nightPart * p.nightMultiplier;
  const paid = Math.round((pay(day.type, m.todayDay, m.todayNight) + pay(nextType, m.nextDay, m.nextNight)) * 100) / 100;
  const dayMinutes = m.todayDay + m.nextDay;
  const nightMinutes = m.todayNight + m.nextNight;

  return { invalid: false, dayMinutes, nightMinutes, workedMinutes: dayMinutes + nightMinutes, paidMinutes: paid, gross: Math.round(paid * rate) };
}

export type TimesheetResult = {
  days: DayResult[];
  shiftDays: number;
  holidayDays: number;
  dayMinutes: number;
  nightMinutes: number;
  workedMinutes: number;
  paidMinutes: number;
  /** Difference between the worked time and the month's standard, minutes. */
  overNormMinutes: number;
  gross: number;
  tax: number;
  net: number;
};

/** `days[0]` is the 1st of the month. */
export function computeTimesheet(days: TimesheetDay[], p: TimesheetParams): TimesheetResult {
  const results = days.map((day, i) => computeDay(day, days[i + 1]?.type ?? (p.nextMonthStartsHoliday ? "holiday" : "normal"), p));
  const sum = (key: "dayMinutes" | "nightMinutes" | "workedMinutes" | "paidMinutes") => results.reduce((s, d) => s + d[key], 0);
  const paidMinutes = sum("paidMinutes");
  const workedMinutes = sum("workedMinutes");
  // rounded once, from the total time, so the sum does not drift from the spreadsheet
  const exactGross = paidMinutes * minuteRate(p);
  const gross = Math.round(exactGross);
  const net = Math.round(exactGross * (1 - p.taxRate));

  return {
    days: results,
    shiftDays: results.filter((d) => d.workedMinutes > 0).length,
    holidayDays: days.filter((d) => d.type === "holiday").length,
    dayMinutes: sum("dayMinutes"),
    nightMinutes: sum("nightMinutes"),
    workedMinutes,
    paidMinutes,
    overNormMinutes: workedMinutes - p.normHours * 60,
    gross,
    tax: gross - net,
    net,
  };
}

export const isMonthKey = (value: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** A month with nothing typed yet, or `saved` cut / padded to the month's length. */
export function monthDays(month: string, saved: TimesheetDay[] = []): TimesheetDay[] {
  return Array.from({ length: daysInMonth(month) }, (_, i) => saved[i] ?? { shift: "", type: "normal" as const });
}
