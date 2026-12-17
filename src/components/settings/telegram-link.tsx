"use client";

import { ExternalLink, Loader2, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { disconnectTelegram, startTelegramLink } from "@/app/(app)/settings/actions";
import { Field } from "@/components/auth/field";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";

/** Link the password-reset bot: the password is asked first, then a one-time Telegram link is shown. */
export function TelegramLink({ linked }: { linked: boolean }) {
  const t = useTranslations("settings.telegram");
  const tErr = useTranslations("settings.errors");
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function begin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await startTelegramLink({ password });
    setBusy(false);
    if (r.ok) {
      setUrl(r.url);
      setPassword("");
    } else {
      setError(r.fieldErrors?.password ?? r.error);
    }
  }

  async function off() {
    setBusy(true);
    await disconnectTelegram();
    setBusy(false);
    setAsking(false);
    setUrl(null);
    router.refresh();
  }

  if (linked) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">{t("connectedHint")}</p>
        <Button type="button" variant="outline" onClick={off} disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t("disconnect")}
        </Button>
      </div>
    );
  }

  if (url) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">{t("openHint")}</p>
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={() => window.open(url, "_blank", "noopener,noreferrer")}>
            <ExternalLink className="size-4" />
            {t("open")}
          </Button>
          <Button type="button" variant="outline" onClick={() => router.refresh()}>
            {t("check")}
          </Button>
        </div>
      </div>
    );
  }

  if (!asking) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">{t("intro")}</p>
        <Button type="button" onClick={() => setAsking(true)}>
          <Send className="size-4" />
          {t("connect")}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={begin} noValidate className="space-y-4">
      <p className="text-muted-foreground">{t("askPassword")}</p>
      <Field id="tg-password" label={t("password")} error={error ? (error === "telegramOff" ? t("off") : tErr(error)) : undefined}>
        <PasswordInput id="tg-password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} />
      </Field>
      <div className="flex gap-3">
        <Button type="submit" disabled={busy || !password}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t("continue")}
        </Button>
        <Button type="button" variant="outline" onClick={() => setAsking(false)}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}
