import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { VerifyConfirm } from "@/components/auth/verify-confirm";
import { peekToken } from "@/lib/services/email-tokens";

export async function generateMetadata() {
  const t = await getTranslations("recovery.verify");
  return { title: t("title"), robots: { index: false }, referrer: "no-referrer" as const };
}

export default async function VerifyPage({ searchParams }: PageProps<"/verify">) {
  const t = await getTranslations("recovery.verify");
  const sp = await searchParams;
  const token = Array.isArray(sp.token) ? sp.token[0] : sp.token;
  const valid = typeof token === "string" && (await peekToken(token, "verify")) !== null;

  if (!valid) {
    return (
      <div className="space-y-5 text-center" role="alert">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-expense-bg text-expense">
          <TriangleAlert className="size-6" />
        </span>
        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold">{t("invalidTitle")}</h1>
          <p className="text-muted-foreground">{t("invalidBody")}</p>
        </div>
        <Link href="/" className="inline-block font-semibold text-link hover:underline">
          {t("toApp")}
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="mb-6 space-y-1.5">
        <h1 className="text-[28px] font-extrabold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <VerifyConfirm token={token as string} />
    </>
  );
}
