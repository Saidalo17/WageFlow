import { Send } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

/** A strip under the top bar until a Telegram chat is linked: without it a forgotten password can not be recovered. */
export async function TelegramBanner() {
  const t = await getTranslations("recovery.telegramBanner");
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pt-4 sm:px-6 sm:pt-6 print:hidden">
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-warning/15 px-4 py-2.5 text-sm">
        <Send className="size-4 shrink-0 text-warning" aria-hidden />
        <p className="min-w-0 flex-1">{t("text")}</p>
        <Link href="/settings#telegram" className="font-bold underline">
          {t("action")}
        </Link>
      </div>
    </div>
  );
}
