"use client";

import { Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { requestReset } from "@/app/(auth)/recovery-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/lib/use-hydrated";
import { Field } from "./field";

/** Asks for the address and always answers the same way, so it never says whether an account exists. */
export function ForgotForm() {
  const t = useTranslations("recovery");
  const tErr = useTranslations("recovery.errors");
  const hydrated = useHydrated();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await requestReset(email);
    setBusy(false);
    if (r.ok) setSent(true);
    else setError(r.error);
  }

  if (sent) {
    return (
      <div className="space-y-5 text-center" role="status">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-accent text-accent-foreground">
          <MailCheck className="size-6" />
        </span>
        <div className="space-y-1.5">
          <h2 className="text-xl font-extrabold">{t("forgot.sentTitle")}</h2>
          <p className="text-muted-foreground">{t("forgot.sentBody")}</p>
        </div>
        <Link href="/login" className="inline-block font-semibold text-link hover:underline">
          {t("forgot.back")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field id="forgot-email" label={t("forgot.email")} error={error ? tErr(error) : undefined}>
        <Input
          id="forgot-email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!error}
        />
      </Field>
      <Button type="submit" size="lg" className="w-full" disabled={busy || !hydrated || !email.trim()}>
        {busy && <Loader2 className="size-4 animate-spin" />}
        {t("forgot.submit")}
      </Button>
      <p className="text-center text-sm">
        <Link href="/login" className="font-semibold text-link hover:underline">
          {t("forgot.back")}
        </Link>
      </p>
    </form>
  );
}
