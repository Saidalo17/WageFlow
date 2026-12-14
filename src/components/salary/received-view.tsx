"use client";

import { Loader2, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { removeReceivedAction, saveReceivedAction } from "@/app/(app)/salary/received-actions";
import { Card } from "@/components/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format";
import { intlLocale } from "@/lib/intl-locale";
import { formatMoney, minorDigits, parseAmount } from "@/lib/money";
import { breakdownReceived, weekdayWeights } from "@/lib/received";
import { cn } from "@/lib/utils";

/** Type what arrived in hand; see the pay before tax, in total and for every day. */
export function ReceivedView({
  month,
  currency,
  saved,
  defaultTaxRate,
  sheet,
}: {
  month: string;
  currency: string;
  saved: { net: number; taxRate: number } | null;
  defaultTaxRate: number;
  /** The month's timesheet, when it has paid hours: the weight of each date and what should have been paid. */
  sheet: { weights: number[]; expectedNet: number } | null;
}) {
  const t = useTranslations("salary.received");
  const locale = useLocale();
  const router = useRouter();
  const scale = 10 ** minorDigits(currency);
  const plain = (n: number) => new Intl.NumberFormat(intlLocale(locale), { useGrouping: false, maximumFractionDigits: 6 }).format(n);

  const [amount, setAmount] = useState(saved ? plain(saved.net / scale) : "");
  const [tax, setTax] = useState(plain((saved?.taxRate ?? defaultTaxRate) * 100));
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);

  const net = Math.round(Math.max(0, parseAmount(amount, locale) ?? 0) * scale);
  const taxPercent = parseAmount(tax, locale);
  const taxRate = taxPercent !== null && taxPercent >= 0 && taxPercent <= 90 ? taxPercent / 100 : null;

  const weights = sheet?.weights ?? weekdayWeights(month);
  const result = net > 0 && taxRate !== null ? breakdownReceived(net, taxRate, weights) : null;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  // in the table the currency is said once above, so the columns stay narrow on a phone
  const figure = (minor: number) =>
    new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: minorDigits(currency), maximumFractionDigits: minorDigits(currency) }).format(minor / scale);
  const hours = (minutes: number) => new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 2 }).format(minutes / 60);

  // Less than one unit of the currency apart is a match: the spreadsheet and the bank round differently
  const diff = result && sheet ? result.net - sheet.expectedNet : null;
  const diffText = diff === null ? null : Math.abs(diff) < scale ? t("equal") : diff < 0 ? t("less", { amount: money(-diff) }) : t("more", { amount: money(diff) });

  async function save() {
    if (taxRate === null) return;
    setBusy("save");
    const r = await saveReceivedAction({ month, net, taxRate });
    setBusy(null);
    if (r.ok) {
      toast.success(t("saved"));
      router.refresh();
    } else toast.error(t(`errors.${r.error}`));
  }

  async function remove() {
    setBusy("remove");
    const r = await removeReceivedAction(month);
    setBusy(null);
    if (r.ok) {
      setAmount("");
      toast.success(t("removed"));
      router.refresh();
    } else toast.error(t(`errors.${r.error}`));
  }

  return (
    <div className="space-y-6">
      <Card title={t("title")} index={1}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rc-month" className="text-sm font-semibold">{t("month")}</Label>
              <Input
                id="rc-month"
                type="month"
                value={month}
                className="w-48"
                onChange={(e) => {
                  // one month for the whole page: the timesheet below follows it
                  if (e.target.value) router.push(`/salary?tm=${e.target.value}`, { scroll: false });
                }}
              />
            </div>
            <div className="min-w-48 flex-1 space-y-1.5">
              <Label htmlFor="rc-amount" className="text-sm font-semibold">
                {t("amount")} ({currency})
              </Label>
              <Input id="rc-amount" inputMode="decimal" value={amount} placeholder="0" className="text-lg font-bold" onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="w-32 space-y-1.5">
              <Label htmlFor="rc-tax" className="text-sm font-semibold">{t("taxRate")}</Label>
              <Input id="rc-tax" inputMode="decimal" value={tax} aria-invalid={taxRate === null} onChange={(e) => setTax(e.target.value)} />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("subtitle")} {t("hint")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={save} disabled={!result || busy !== null}>
              {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {t("save")}
            </Button>
            {saved && (
              <Button type="button" variant="ghost" onClick={remove} disabled={busy !== null}>
                <Trash2 className="size-4" />
                {t("remove")}
              </Button>
            )}
          </div>
        </div>
      </Card>

      {!result ? (
        <p className="rounded-3xl border border-dashed bg-card px-6 py-10 text-center text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-3" data-testid="received-totals">
            {(
              [
                [t("gross"), money(result.gross), "border-primary/40 bg-accent"],
                [t("tax"), money(result.tax), "bg-card"],
                [t("net"), money(result.net), "bg-card"],
              ] as const
            ).map(([label, value, tone]) => (
              <div key={label} className={cn("rounded-3xl border p-5", tone)}>
                <dt className="text-sm font-semibold text-muted-foreground">{label}</dt>
                <dd className="amount mt-1 text-2xl font-extrabold break-words">{value}</dd>
              </div>
            ))}
          </dl>

          {sheet && diffText && diff !== null && (
            <div
              role="status"
              className={cn("rounded-2xl px-4 py-3 text-sm font-semibold", Math.abs(diff) < scale ? "bg-income-bg text-income" : diff < 0 ? "bg-expense-bg text-expense" : "bg-warning/15")}
            >
              <span>
                {t("expected")}: <span className="amount">{money(sheet.expectedNet)}</span>.
              </span>{" "}
              {diffText}
            </div>
          )}

          <Card title={t("byDay")} index={2}>
            <p className="mb-3 text-sm text-muted-foreground">
              {sheet ? t("basisTimesheet") : t("basisWeekdays")} ({currency}){" "}
              {!sheet && (
                <Link href="#timesheet" className="font-semibold text-link hover:underline">
                  {t("openTimesheet")}
                </Link>
              )}
            </p>
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="text-muted-foreground">
                    <th scope="col" className="py-2 pe-2 text-start font-semibold">{t("date")}</th>
                    {sheet && <th scope="col" className="hidden px-2 py-2 text-end font-semibold sm:table-cell">{t("hours")}</th>}
                    <th scope="col" className="px-2 py-2 text-end font-semibold">{t("grossDay")}</th>
                    <th scope="col" className="hidden px-2 py-2 text-end font-semibold sm:table-cell">{t("taxDay")}</th>
                    <th scope="col" className="py-2 ps-2 text-end font-semibold">{t("netDay")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {result.days.map((day, i) => {
                    if (!weights[i]) return null;
                    const iso = `${month}-${String(i + 1).padStart(2, "0")}`;
                    return (
                      <tr key={iso}>
                        <th scope="row" className="whitespace-nowrap py-2 pe-2 text-start font-semibold">
                          {formatDate(iso, locale, { day: "numeric", month: "short", weekday: "short" })}
                        </th>
                        {sheet && <td className="amount hidden px-2 py-2 text-end sm:table-cell">{hours(weights[i])}</td>}
                        <td className="amount px-2 py-2 text-end font-bold">{figure(day.gross)}</td>
                        <td className="amount hidden px-2 py-2 text-end text-muted-foreground sm:table-cell">{figure(day.tax)}</td>
                        <td className="amount py-2 ps-2 text-end">{figure(day.net)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
