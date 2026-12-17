import Link from "next/link";
import { Send } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ForgotForm } from "@/components/auth/forgot-form";
import { telegramConfigured } from "@/lib/services/telegram";

export async function generateMetadata() {
  const t = await getTranslations("recovery.forgot");
  return { title: t("title"), robots: { index: false } };
}

export default async function ForgotPasswordPage() {
  const t = await getTranslations("recovery.forgot");
  const tTg = await getTranslations("recovery.telegram");

  // With the bot set up, recovery is: open the bot, send the login, open the link it sends back
  if (telegramConfigured()) {
    return (
      <>
        <div className="mb-6 space-y-1.5">
          <h1 className="text-[28px] font-extrabold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">{tTg("steps")}</p>
        </div>
        <a
          href={`https://t.me/${process.env.TELEGRAM_BOT_USERNAME}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 font-bold text-primary-foreground"
        >
          <Send className="size-4" aria-hidden />
          {tTg("open")}
        </a>
        <p className="mt-5 text-center text-sm">
          <Link href="/login" className="font-semibold text-link hover:underline">
            {t("back")}
          </Link>
        </p>
      </>
    );
  }

  return (
    <>
      <div className="mb-6 space-y-1.5">
        <h1 className="text-[28px] font-extrabold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <ForgotForm />
    </>
  );
}
