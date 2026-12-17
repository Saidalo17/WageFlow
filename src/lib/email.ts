import { createTranslator } from "next-intl";
import { isLocale, defaultLocale } from "@/i18n/config";
import { dirOf } from "@/lib/intl-locale";
import { appUrl, sendMail } from "@/lib/mail";
import { createToken } from "@/lib/services/email-tokens";

type Recipient = { id: string; email: string; locale: string | null };
type Kind = "verify" | "reset" | "changed";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The texts live in the same message files as the app, in the user's own language. */
async function translator(locale: string | null) {
  const code = isLocale(locale) ? locale : defaultLocale;
  const messages = (await import(`../messages/${code}.json`)).default;
  return { code, t: createTranslator({ locale: code, messages, namespace: "email" }) };
}

export async function renderEmail(kind: Kind, locale: string | null, link?: string) {
  const { code, t } = await translator(locale);
  const subject = t(`${kind}.subject`);
  const heading = t(`${kind}.heading`);
  const body = t(`${kind}.body`);
  const note = kind === "changed" ? null : t(`${kind}.expires`);
  const ignore = kind === "changed" ? null : t(`${kind}.ignore`);
  const button = kind === "changed" ? null : t(`${kind}.button`);

  const text = [heading, "", body, ...(link ? ["", `${button}: ${link}`] : []), ...(note ? ["", note] : []), ...(ignore ? [ignore] : []), "", t("footer")].join("\n");

  const html = `<!doctype html><html lang="${code}" dir="${dirOf(code)}"><body style="margin:0;padding:24px;background:#f3f5f8;font-family:Arial,Helvetica,sans-serif;color:#101827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:20px;font-weight:700;padding-bottom:12px">${esc(heading)}</td></tr>
<tr><td style="font-size:15px;line-height:1.6;padding-bottom:20px">${esc(body)}</td></tr>
${link && button ? `<tr><td style="padding-bottom:20px"><a href="${esc(link)}" style="display:inline-block;background:#12b981;color:#06251b;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:12px">${esc(button)}</a></td></tr>
<tr><td style="font-size:12px;color:#5b6475;word-break:break-all;padding-bottom:16px">${esc(link)}</td></tr>` : ""}
${note ? `<tr><td style="font-size:13px;color:#5b6475;padding-bottom:6px">${esc(note)}</td></tr>` : ""}
${ignore ? `<tr><td style="font-size:13px;color:#5b6475;padding-bottom:6px">${esc(ignore)}</td></tr>` : ""}
<tr><td style="font-size:12px;color:#8a93a3;padding-top:12px">${esc(t("footer"))}</td></tr>
</table></td></tr></table></body></html>`;

  return { subject, text, html };
}

/** "Confirm your email" with a link that works for 24 hours. */
export async function sendVerificationEmail(user: Recipient): Promise<boolean> {
  const token = await createToken(user.id, "verify");
  const mail = await renderEmail("verify", user.locale, `${appUrl()}/verify?token=${token}`);
  return sendMail({ to: user.email, ...mail });
}

/** "Reset your password" with a link that works for one hour. */
export async function sendResetEmail(user: Recipient, readyToken?: string): Promise<boolean> {
  const token = readyToken ?? (await createToken(user.id, "reset"));
  const mail = await renderEmail("reset", user.locale, `${appUrl()}/reset-password?token=${token}`);
  return sendMail({ to: user.email, ...mail });
}

/** A notice that the password was changed, so an owner who did not do it notices. */
export async function sendPasswordChangedEmail(user: Pick<Recipient, "email" | "locale">): Promise<boolean> {
  const mail = await renderEmail("changed", user.locale);
  return sendMail({ to: user.email, ...mail });
}
