"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { resetPassword } from "@/app/(auth)/recovery-actions";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import { passwordSchema } from "@/lib/validators/auth";
import { Field } from "./field";
import { PasswordInput } from "./password-input";

/** The new-password form behind the emailed link. The token comes from the address and is checked again on the server. */
export function ResetForm({ token }: { token: string }) {
  const t = useTranslations("recovery");
  const tAuth = useTranslations("auth");
  const tErr = useTranslations("auth.errors");
  const tRec = useTranslations("recovery.errors");
  const hydrated = useHydrated();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const local: typeof errors = {};
    const strength = passwordSchema.safeParse(password);
    if (!strength.success) local.password = strength.error.issues[0]?.message ?? "passwordWeak";
    if (confirm !== password) local.confirm = "mismatch";
    setErrors(local);
    if (Object.keys(local).length > 0) return;

    setBusy(true);
    const r = await resetPassword({ token, password });
    setBusy(false);
    if (r.ok) setDone(true);
    else if (r.error === "password") setErrors({ password: r.field ?? "passwordWeak" });
    else setErrors({ form: r.error });
  }

  if (done) {
    return (
      <div className="space-y-5 text-center" role="status">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-income-bg text-income">
          <CheckCircle2 className="size-6" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-extrabold">{t("reset.successTitle")}</h2>
          <p className="text-muted-foreground">{t("reset.successBody")}</p>
        </div>
        <Link href="/login" className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-6 font-bold text-primary-foreground">
          {t("reset.toLogin")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field id="reset-password" label={t("reset.newPassword")} hint={tAuth("fields.passwordHint")} error={errors.password ? tErr(errors.password) : undefined}>
        <PasswordInput id="reset-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} />
      </Field>
      <Field id="reset-confirm" label={t("reset.confirm")} error={errors.confirm ? t("reset.mismatch") : undefined}>
        <PasswordInput id="reset-confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={!!errors.confirm} />
      </Field>
      {errors.form && (
        <p role="alert" className="rounded-xl bg-expense-bg px-4 py-3 text-sm font-medium text-expense">
          {tRec(errors.form)}{" "}
          {errors.form === "invalidLink" && (
            <Link href="/forgot-password" className="font-bold underline">
              {t("reset.requestNew")}
            </Link>
          )}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={busy || !hydrated}>
        {busy && <Loader2 className="size-4 animate-spin" />}
        {t("reset.submit")}
      </Button>
    </form>
  );
}
