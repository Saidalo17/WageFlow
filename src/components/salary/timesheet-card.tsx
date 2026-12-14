"use client";

import { FileUp, Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { addTimesheetToHistory, saveTimesheetAction } from "@/app/(app)/salary/timesheet-actions";
import { Card } from "@/components/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDate } from "@/lib/format";
import { intlLocale } from "@/lib/intl-locale";
import { formatMoney, minorDigits, parseAmount } from "@/lib/money";
import {
  computeTimesheet,
  DAY_TYPES,
  monthDays,
  type DayType,
  type TimesheetDay,
  type TimesheetParams,
} from "@/lib/timesheet";
import { readTimesheetXlsx } from "@/lib/timesheet-xlsx";
import { cn } from "@/lib/utils";

type Field =
  | "baseSalary"
  | "coefficient"
  | "normHours"
  | "lunch"
  | "night"
  | "holiday"
  | "sickHours"
  | "sickShare"
  | "taxRate";

const FIELDS: Field[] = ["baseSalary", "coefficient", "normHours", "lunch", "night", "holiday", "sickHours", "sickShare", "taxRate"];

const ROW_TINT: Record<DayType, string> = { normal: "", holiday: "bg-expense/10", sick: "bg-warning/15", unpaid: "bg-muted/60" };

/** The numbers of the form, as text in the user's own number format. */
function toText(p: TimesheetParams, currency: string, locale: string): Record<Field, string> {
  const f = (n: number) => new Intl.NumberFormat(intlLocale(locale), { useGrouping: false, maximumFractionDigits: 6 }).format(n);
  return {
    baseSalary: p.baseSalary ? f(p.baseSalary / 10 ** minorDigits(currency)) : "",
    coefficient: f(p.coefficient),
    normHours: f(p.normHours),
    lunch: f(p.lunchMinutes),
    night: f(p.nightMultiplier),
    holiday: f(p.holidayMultiplier),
    sickHours: f(p.sickHours),
    sickShare: f(p.sickShare * 100),
    taxRate: f(p.taxRate * 100),
  };
}

export function TimesheetCard({
  month,
  currency,
  initialParams,
  initialDays,
}: {
  month: string;
  currency: string;
  initialParams: TimesheetParams;
  initialDays: TimesheetDay[];
}) {
  const t = useTranslations("salary.timesheet");
  const locale = useLocale();
  const router = useRouter();

  const [text, setText] = useState(() => toText(initialParams, currency, locale));
  const [nextHoliday, setNextHoliday] = useState(initialParams.nextMonthStartsHoliday);
  const [days, setDays] = useState(() => monthDays(month, initialDays));
  const [payDate, setPayDate] = useState(() => `${month}-${String(monthDays(month).length).padStart(2, "0")}`);
  const [title, setTitle] = useState("");
  const [addToIncome, setAddToIncome] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"save" | "history" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Do not lose typed shifts by closing the tab
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const params = useMemo<TimesheetParams>(() => {
    const n = (field: Field) => Math.max(0, parseAmount(text[field], locale) ?? 0);
    return {
      baseSalary: Math.round(n("baseSalary") * 10 ** minorDigits(currency)),
      coefficient: n("coefficient"),
      normHours: n("normHours"),
      lunchMinutes: Math.round(n("lunch")),
      nightMultiplier: n("night"),
      holidayMultiplier: n("holiday"),
      sickHours: n("sickHours"),
      sickShare: n("sickShare") / 100,
      taxRate: n("taxRate") / 100,
      nextMonthStartsHoliday: nextHoliday,
    };
  }, [text, locale, currency, nextHoliday]);

  const result = useMemo(() => computeTimesheet(days, params), [days, params]);
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const hours = (minutes: number) => new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 2 }).format(minutes / 60);
  const hasInvalid = result.days.some((d) => d.invalid);
  const data = () => ({ month, params, days });

  function update(index: number, change: Partial<TimesheetDay>) {
    setDays((list) => list.map((d, i) => (i === index ? { ...d, ...change } : d)));
    setDirty(true);
  }

  const errorText = (key: string) => t(`errors.${key}`);

  async function save() {
    setBusy("save");
    const r = await saveTimesheetAction(data());
    setBusy(null);
    if (r.ok) {
      setDirty(false);
      toast.success(t("saved"));
      router.refresh();
    } else toast.error(errorText(r.error));
  }

  async function toHistory() {
    setBusy("history");
    const r = await addTimesheetToHistory(data(), { payDate, title, addToIncome });
    setBusy(null);
    if (r.ok) {
      setDirty(false);
      toast.success(t("added"));
      router.refresh();
    } else toast.error(errorText(r.error));
  }

  async function load(file: File | undefined) {
    if (!file) return;
    const imported = file.size > 2_000_000 ? null : await readTimesheetXlsx(new Uint8Array(await file.arrayBuffer()));
    if (fileInput.current) fileInput.current.value = "";
    if (!imported) {
      toast.error(t("errors.file"));
      return;
    }
    const merged: TimesheetParams = {
      ...params,
      ...imported.params,
      baseSalary: imported.baseSalary === null ? params.baseSalary : Math.round(imported.baseSalary * 10 ** minorDigits(currency)),
    };
    if (imported.month !== month) {
      // Another month: store it, then show that month
      const r = await saveTimesheetAction({ month: imported.month, params: merged, days: imported.days });
      if (!r.ok) {
        toast.error(errorText(r.error));
        return;
      }
      toast.success(t("loaded", { count: imported.days.length }));
      router.push(`/salary?tm=${imported.month}#timesheet`);
      return;
    }
    setText(toText(merged, currency, locale));
    setDays(imported.days);
    setDirty(true);
    toast.success(t("loaded", { count: imported.days.length }));
  }

  const totals: [string, string][] = [
    [t("worked"), hours(result.workedMinutes)],
    [t("paid"), hours(result.paidMinutes)],
    [t("overNorm"), `${result.overNormMinutes > 0 ? "+" : result.overNormMinutes < 0 ? "−" : ""}${hours(Math.abs(result.overNormMinutes))}`],
    [t("gross"), money(result.gross)],
    [t("tax"), money(result.tax)],
    [t("net"), money(result.net)],
  ];

  return (
    <div id="timesheet" className="scroll-mt-20">
      <Card title={t("title")} index={3}>
        <div className="space-y-5">
          <p className="max-w-3xl text-sm text-muted-foreground">
            {t("hint")} {t("currencyNote", { currency })}
          </p>

          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="ts-month" className="text-sm font-semibold">
                {t("month")}
              </Label>
              <Input
                id="ts-month"
                type="month"
                value={month}
                className="w-48"
                onChange={(e) => {
                  if (e.target.value) router.push(`/salary?tm=${e.target.value}#timesheet`);
                }}
              />
            </div>
            <input ref={fileInput} type="file" accept=".xlsx" className="sr-only" aria-label={t("load")} data-testid="timesheet-file" onChange={(e) => void load(e.target.files?.[0])} />
            <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()}>
              <FileUp className="size-4" />
              {t("load")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDays(monthDays(month));
                setDirty(true);
              }}
            >
              {t("clear")}
            </Button>
          </div>

          <details className="rounded-2xl border bg-muted/30 p-4" open={!initialParams.baseSalary}>
            <summary className="cursor-pointer text-sm font-bold">{t("params")}</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map((field) => (
                <div key={field} className="space-y-1.5">
                  <Label htmlFor={`ts-${field}`} className="text-sm font-semibold">
                    {t(field)}
                  </Label>
                  <Input
                    id={`ts-${field}`}
                    inputMode="decimal"
                    value={text[field]}
                    onChange={(e) => {
                      setText((v) => ({ ...v, [field]: e.target.value }));
                      setDirty(true);
                    }}
                  />
                  {field === "coefficient" && <p className="text-xs text-muted-foreground">{t("coefficientHint")}</p>}
                </div>
              ))}
            </div>
            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={nextHoliday}
                onChange={(e) => {
                  setNextHoliday(e.target.checked);
                  setDirty(true);
                }}
                className="size-4 accent-[var(--primary)]"
              />
              {t("nextHoliday")}
            </label>
          </details>

          <div className="max-h-[560px] overflow-auto rounded-2xl border">
            <table className="w-full text-sm sm:min-w-[520px]">
              <thead className="sticky top-0 z-10 bg-card">
                <tr className="text-muted-foreground">
                  <th scope="col" className="px-3 py-2 text-start font-semibold">{t("date")}</th>
                  <th scope="col" className="px-2 py-2 text-start font-semibold">{t("shift")}</th>
                  <th scope="col" className="hidden px-2 py-2 text-start font-semibold sm:table-cell">{t("type")}</th>
                  <th scope="col" className="hidden px-2 py-2 text-end font-semibold md:table-cell">{t("dayH")}</th>
                  <th scope="col" className="hidden px-2 py-2 text-end font-semibold md:table-cell">{t("nightH")}</th>
                  <th scope="col" className="px-2 py-2 text-end font-semibold">{t("paidH")}</th>
                  <th scope="col" className="hidden px-3 py-2 text-end font-semibold sm:table-cell">{t("amount")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {days.map((day, i) => {
                  const r = result.days[i];
                  const iso = `${month}-${String(i + 1).padStart(2, "0")}`;
                  const label = formatDate(iso, locale, { day: "numeric", weekday: "short" });
                  // on a phone the day type sits under the shift, on wider screens it has its own column
                  const typeSelect = (className: string) => (
                    <NativeSelect aria-label={`${t("type")}, ${label}`} value={day.type} className={className} onChange={(e) => update(i, { type: e.target.value as DayType })}>
                      {DAY_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {t(`types.${type}`)}
                        </option>
                      ))}
                    </NativeSelect>
                  );
                  return (
                    <tr key={iso} className={ROW_TINT[day.type]}>
                      <th scope="row" className="whitespace-nowrap px-2 py-1 text-start font-semibold sm:px-3">{label}</th>
                      <td className="px-2 py-1">
                        <Input
                          aria-label={`${t("shift")}, ${label}`}
                          aria-invalid={r.invalid}
                          value={day.shift}
                          maxLength={40}
                          spellCheck={false}
                          placeholder="—"
                          className="h-9 w-full min-w-0 px-2 font-mono text-sm sm:min-w-44 sm:px-3"
                          onChange={(e) => update(i, { shift: e.target.value })}
                        />
                        <div className="mt-1 sm:hidden">{typeSelect("h-9 w-full")}</div>
                      </td>
                      <td className="hidden px-2 py-1 sm:table-cell">{typeSelect("h-9 min-w-32")}</td>
                      <td className="amount hidden px-2 py-1 text-end md:table-cell">{r.dayMinutes ? hours(r.dayMinutes) : ""}</td>
                      <td className="amount hidden px-2 py-1 text-end md:table-cell">{r.nightMinutes ? hours(r.nightMinutes) : ""}</td>
                      <td className="amount px-2 py-1 text-end font-bold">{r.paidMinutes ? hours(r.paidMinutes) : ""}</td>
                      <td className="amount hidden whitespace-nowrap px-3 py-1 text-end sm:table-cell">{r.gross ? money(r.gross) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {hasInvalid && (
            <p role="alert" className="rounded-xl bg-expense-bg px-4 py-3 text-sm font-medium text-expense">
              {t("errors.shift")}
            </p>
          )}

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-testid="timesheet-totals">
            {totals.map(([label, value], i) => (
              <div key={label} className={cn("rounded-2xl border p-3", i === totals.length - 1 ? "border-primary/40 bg-accent" : "bg-muted/30")}>
                <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
                <dd className="amount mt-1 text-lg font-extrabold break-words">{value}</dd>
              </div>
            ))}
          </dl>

          <Button type="button" onClick={save} disabled={busy !== null || hasInvalid}>
            {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            {t("save")}
          </Button>

          <div className="flex flex-wrap items-end gap-3 border-t pt-5">
            <div className="space-y-1.5">
              <Label htmlFor="ts-paydate" className="text-sm font-semibold">{t("payDate")}</Label>
              <Input id="ts-paydate" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-44" />
            </div>
            <div className="min-w-48 flex-1 space-y-1.5">
              <Label htmlFor="ts-name" className="text-sm font-semibold">{t("name")}</Label>
              <Input id="ts-name" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <label className="flex cursor-pointer items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={addToIncome} onChange={(e) => setAddToIncome(e.target.checked)} className="size-4 accent-[var(--primary)]" />
              {t("addIncome")}
            </label>
            <Button type="button" variant="secondary" onClick={toHistory} disabled={busy !== null || hasInvalid || result.gross <= 0 || !payDate}>
              {busy === "history" && <Loader2 className="size-4 animate-spin" />}
              {t("addHistory")}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
