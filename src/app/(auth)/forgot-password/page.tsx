import { getTranslations } from "next-intl/server";
import { ForgotForm } from "@/components/auth/forgot-form";
import { TelegramResetForm } from "@/components/auth/telegram-reset-form";
import { telegramConfigured } from "@/lib/services/telegram";

export async function generateMetadata() {
  const t = await getTranslations("recovery.forgot");
  return { title: t("title"), robots: { index: false } };
}

export default async function ForgotPasswordPage() {
  const t = await getTranslations("recovery.forgot");
  return (
    <>
      <div className="mb-6 space-y-1.5">
        <h1 className="text-[28px] font-extrabold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      {telegramConfigured() && (
        <div className="mb-8">
          <TelegramResetForm botUrl={`https://t.me/${process.env.TELEGRAM_BOT_USERNAME}`} />
        </div>
      )}
      <ForgotForm />
    </>
  );
}
