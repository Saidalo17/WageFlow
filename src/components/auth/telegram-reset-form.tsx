"use client";

import { CheckCircle2, Loader2, Send } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { resetPasswordWithCode } from "@/app/(auth)/recovery-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/lib/use-hydrated";
import { passwordSchema } from "@/lib/validators/auth";
import { Field } from "./field";
import { PasswordInput } from "./password-input";

/** Recovery through the bot: open the bot, send the login, get a code, come back and set a new password. */
export function TelegramResetForm({ botUrl }: { botUrl: string }) {
  const t = useTranslations("recovery");
  const tAuth = useTranslations("auth");
  const tErr = useTranslations("auth.errors");
  const tRec = useTranslations("recovery.errors");
  const hydrated = useHydrated();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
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
    const r = await resetPasswordWithCode({ email, code: code.replace(/\s+/g, ""), password });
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
    <section className="space-y-4 rounded-2xl border border-border p-4" aria-labelledby="tg-reset-title">
      <div className="space-y-1.5">
        <h2 id="tg-reset-title" className="text-lg font-extrabold">
          {t("telegram.title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("telegram.steps")}</p>
      </div>
      <Button type="button" variant="outline" className="w-full" onClick={() => window.open(botUrl, "_blank", "noopener,noreferrer")}>
        <Send className="size-4" />
        {t("telegram.open")}
      </Button>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field id="tg-email" label={t("forgot.email")}>
          <Input id="tg-email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field id="tg-code" label={t("telegram.code")}>
          <Input id="tg-code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field id="tg-password" label={t("reset.newPassword")} hint={tAuth("fields.passwordHint")} error={errors.password ? tErr(errors.password) : undefined}>
          <PasswordInput id="tg-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} />
        </Field>
        <Field id="tg-confirm" label={t("reset.confirm")} error={errors.confirm ? t("reset.mismatch") : undefined}>
          <PasswordInput id="tg-confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-invalid={!!errors.confirm} />
        </Field>
        {errors.form && (
          <p role="alert" className="rounded-xl bg-expense-bg px-4 py-3 text-sm font-medium text-expense">
            {tRec(errors.form)}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !hydrated || !email.trim() || !code.trim()}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t("telegram.submit")}
        </Button>
      </form>
    </section>
  );
}
