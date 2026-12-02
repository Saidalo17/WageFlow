/**
 * Sending email. With RESEND_API_KEY set, mail goes out through Resend (https://resend.com).
 * Without a key, outside production the message is printed to the server log and kept in `outbox`
 * (so a link can be clicked while developing, and tests can read it). In production without a key nothing is sent.
 */

export type Mail = { to: string; subject: string; text: string; html: string };

/** Messages "sent" without a provider, newest last (development and tests only). */
export const outbox: Mail[] = [];

export function isMailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

/** True when sign-up and recovery emails can really reach people (or are being captured in development). */
export function canSendMail(): boolean {
  return isMailConfigured() || process.env.NODE_ENV !== "production";
}

export async function sendMail(mail: Mail): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (key) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.MAIL_FROM || "Kapio <onboarding@resend.dev>",
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error("mail: provider refused", res.status);
      return res.ok;
    } catch (e) {
      console.error("mail: could not reach the provider", e instanceof Error ? e.message : e);
      return false;
    }
  }
  if (process.env.NODE_ENV === "production") {
    console.warn("mail: RESEND_API_KEY is not set, the email was not sent");
    return false;
  }
  outbox.push(mail);
  if (outbox.length > 200) outbox.shift();
  console.log(`[mail] to=${mail.to} subject=${mail.subject}\n${mail.text}`);
  return true;
}

/** Base address for links in emails. */
export function appUrl(): string {
  const base = process.env.AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
  return base.replace(/\/+$/, "");
}
