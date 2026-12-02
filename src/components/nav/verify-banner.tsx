"use client";

import { Loader2, MailWarning } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { resendVerification } from "@/app/(auth)/recovery-actions";
import { Button } from "@/components/ui/button";

/** A strip under the top bar until the owner has confirmed the address; export and two-factor wait for it. */
export function VerifyBanner({ email }: { email: string }) {
  const t = useTranslations("recovery.banner");
  const tErr = useTranslations("recovery.errors");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function resend() {
    setBusy(true);
    const r = await resendVerification();
    setBusy(false);
    if (r.ok) {
      setSent(true);
      toast.success(t("sent"));
    } else {
      toast.error(tErr(r.error));
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pt-4 sm:px-6 sm:pt-6 print:hidden">
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-warning/15 px-4 py-2.5 text-sm">
        <MailWarning className="size-4 shrink-0 text-warning" aria-hidden />
        <p className="min-w-0 flex-1">{t("text", { email })}</p>
        <Button type="button" variant="ghost" size="sm" onClick={resend} disabled={busy || sent}>
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          {sent ? t("sentShort") : t("resend")}
        </Button>
      </div>
    </div>
  );
}
