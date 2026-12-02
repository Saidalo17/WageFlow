"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { confirmEmail } from "@/app/(auth)/recovery-actions";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

/**
 * The link in the email only opens this page; the address is confirmed by pressing the button. A mail program that
 * "previews" links therefore can not use up the link by itself.
 */
export function VerifyConfirm({ token }: { token: string }) {
  const t = useTranslations("recovery");
  const tErr = useTranslations("recovery.errors");
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    const r = await confirmEmail(token);
    setBusy(false);
    if (r.ok) setDone(true);
    else setError(r.error);
  }

  if (done) {
    return (
      <div className="space-y-5 text-center" role="status">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-income-bg text-income">
          <CheckCircle2 className="size-6" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-extrabold">{t("verify.successTitle")}</h2>
          <p className="text-muted-foreground">{t("verify.successBody")}</p>
        </div>
        <Link href="/" className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-6 font-bold text-primary-foreground">
          {t("verify.toApp")}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className="rounded-xl bg-expense-bg px-4 py-3 text-sm font-medium text-expense">
          {tErr(error)}
        </p>
      )}
      <Button type="button" size="lg" className="w-full" onClick={confirm} disabled={busy || !hydrated}>
        {busy && <Loader2 className="size-4 animate-spin" />}
        {t("verify.confirm")}
      </Button>
    </div>
  );
}
