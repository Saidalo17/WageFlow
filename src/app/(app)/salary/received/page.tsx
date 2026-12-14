import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ReceivedView } from "@/components/salary/received-view";
import { buttonVariants } from "@/components/ui/button";
import { todayISO } from "@/lib/format";
import { getReceived } from "@/lib/services/received";
import { getTimesheet, lastTimesheetParams } from "@/lib/services/timesheets";
import { getCurrentUser } from "@/lib/session";
import { computeTimesheet, DEFAULT_PARAMS, isMonthKey, monthDays } from "@/lib/timesheet";

export async function generateMetadata() {
  const t = await getTranslations("salary.received");
  return { title: t("title") };
}

/** What can not be read (for example before the database has been migrated) counts as empty; the page still works. */
async function load(userId: string, month: string) {
  const safe = <T,>(p: Promise<T>) =>
    p.catch((e) => {
      console.error("received page load failed", e instanceof Error ? e.message : e);
      return null;
    });
  const [sheet, saved, lastParams] = await Promise.all([safe(getTimesheet(userId, month)), safe(getReceived(userId, month)), safe(lastTimesheetParams(userId))]);
  return { sheet, saved, params: sheet?.params ?? lastParams ?? DEFAULT_PARAMS };
}

export default async function ReceivedPage({ searchParams }: PageProps<"/salary/received">) {
  const user = await getCurrentUser();
  const sp = await searchParams;
  const asked = Array.isArray(sp.tm) ? sp.tm[0] : sp.tm;
  const month = typeof asked === "string" && isMonthKey(asked) ? asked : todayISO().slice(0, 7);
  const t = await getTranslations("salary.received");

  const { sheet, saved, params } = await load(user.id, month);
  const result = sheet ? computeTimesheet(monthDays(month, sheet.days), params) : null;
  const hasSheet = !!result && result.paidMinutes > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[28px] font-extrabold tracking-tight">{t("title")}</h1>
          <p className="max-w-2xl text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Link href="/salary" className={buttonVariants({ variant: "ghost" })}>
          <ArrowLeft className="size-4" />
          {t("back")}
        </Link>
      </div>
      <ReceivedView
        key={month}
        month={month}
        currency={user.currency}
        // A sum saved in another currency is not shown as if it were in this one
        saved={saved && saved.currency === user.currency ? saved : null}
        defaultTaxRate={params.taxRate}
        sheet={hasSheet ? { weights: result.days.map((d) => d.paidMinutes), expectedNet: result.net } : null}
      />
    </div>
  );
}
