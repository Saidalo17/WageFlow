import { config } from "dotenv";

config({ path: ".env.local" });

/**
 * Tells Telegram where to send messages to the bot. Run once after deploying (and again if the address changes):
 *   npx tsx scripts/telegram-webhook.ts https://your-domain.com
 */
async function main() {
  const base = process.argv[2]?.replace(/\/+$/, "");
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!base || !base.startsWith("https://")) throw new Error("Pass the public https:// address of the site");
  if (!token || !secret) throw new Error("TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET must be set");

  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: `${base}/api/telegram`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true }),
  });
  console.log(res.status, await res.text());
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
