import { and, eq, ne } from "drizzle-orm";
import { createTranslator } from "next-intl";
import { db } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { defaultLocale, isLocale } from "@/i18n/config";
import { appUrl } from "@/lib/mail";
import { isRateLimited, recordFailure } from "@/lib/rate-limit";
import { consumeToken, createToken } from "@/lib/services/email-tokens";

/**
 * The Telegram bot: links a chat to an account (from a signed-in session) and sends password-reset links to that chat.
 * The bot never receives or sends a password. A reset link is the same one-hour, one-time link the email carries.
 */

export type TelegramMessage = { chatId: string; text: string };

/** Messages "sent" without a bot token, newest last (development and tests only). */
export const telegramOutbox: TelegramMessage[] = [];

export const telegramConfigured = () => !!process.env.TELEGRAM_BOT_TOKEN && !!process.env.TELEGRAM_BOT_USERNAME;

export function botLink(token: string): string {
  return `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=${token}`;
}

export async function sendTelegram(chatId: string, text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    if (process.env.NODE_ENV === "production") return false;
    telegramOutbox.push({ chatId, text });
    console.log(`[telegram:dev] to ${chatId}: ${text}`);
    return true;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    return res.ok;
  } catch (e) {
    console.error("telegram send failed", e instanceof Error ? e.message : "unknown");
    return false;
  }
}

type BotKind = "linked" | "resetLink" | "notLinked" | "help" | "tooMany" | "badCode" | "linkAsked";

/** Bot texts live in the same message files as the app, in the user's own language. */
export async function botText(kind: BotKind, locale: string | null, link?: string): Promise<string> {
  const code = isLocale(locale) ? locale : defaultLocale;
  const messages = (await import(`../../messages/${code}.json`)).default;
  const t = createTranslator({ locale: code, messages, namespace: "telegram.bot" });
  return link ? `${t(kind)}\n\n${link}` : t(kind);
}

/** A one-time code (10 minutes) that ties the next chat which presents it to this account. */
export async function createLinkToken(userId: string): Promise<string> {
  return createToken(userId, "telegram");
}

/** Called by the bot when somebody opens it with the code. Returns the account's locale when the code was good. */
export async function linkChat(code: unknown, chatId: string): Promise<{ locale: string | null } | null> {
  const userId = await consumeToken(code, "telegram");
  if (!userId) return null;
  // one chat belongs to one account
  await db.update(users).set({ telegramChatId: null }).where(and(eq(users.telegramChatId, chatId), ne(users.id, userId)));
  await db.update(users).set({ telegramChatId: chatId }).where(eq(users.id, userId));
  const [row] = await db.select({ locale: users.locale }).from(users).where(eq(users.id, userId));
  return { locale: row?.locale ?? null };
}

export async function unlinkChat(userId: string) {
  await db.update(users).set({ telegramChatId: null }).where(eq(users.id, userId));
}

export async function isTelegramLinked(userId: string): Promise<boolean> {
  const [row] = await db.select({ chat: users.telegramChatId }).from(users).where(eq(users.id, userId));
  return !!row?.chat;
}

export const resetUrl = (token: string) => `${appUrl()}/reset-password?token=${token}`;

/** Sends a reset link into the account's linked chat. False when no chat is linked or sending failed. */
export async function sendResetToChat(user: { id: string; locale: string | null }, token: string): Promise<boolean> {
  const [row] = await db.select({ chat: users.telegramChatId }).from(users).where(eq(users.id, user.id));
  if (!row?.chat) return false;
  return sendTelegram(row.chat, await botText("resetLink", user.locale, resetUrl(token)));
}

const HOUR_MS = 60 * 60 * 1000;

type Update = { message?: { text?: unknown; chat?: { id?: unknown; type?: unknown }; from?: { language_code?: unknown } } };

/** One Telegram update from the webhook. Only private chats are served. */
export async function handleUpdate(update: unknown): Promise<void> {
  const msg = (update as Update | null)?.message;
  const text = typeof msg?.text === "string" ? msg.text.trim().slice(0, 200) : "";
  const idValue = msg?.chat?.id;
  if (!text || (typeof idValue !== "number" && typeof idValue !== "string") || msg?.chat?.type !== "private") return;
  const chatId = String(idValue);
  // A chat that is not linked has no profile language yet: use the one Telegram itself is set to ("pt-br" -> "pt")
  const tgCode = typeof msg?.from?.language_code === "string" ? msg.from.language_code.toLowerCase().split("-")[0] : null;
  const tgLocale = isLocale(tgCode) ? tgCode : null;

  const [command, arg] = text.split(/\s+/, 2);
  const cmd = command.toLowerCase().replace(/@\w+$/, "");

  if (cmd === "/start" && arg) {
    const linked = await linkChat(arg, chatId);
    await sendTelegram(chatId, await botText(linked ? "linked" : "badCode", linked?.locale ?? tgLocale));
    return;
  }

  const [user] = await db.select({ id: users.id, locale: users.locale }).from(users).where(eq(users.telegramChatId, chatId));

  if (cmd === "/reset") {
    if (!user) {
      await sendTelegram(chatId, await botText("notLinked", tgLocale));
      return;
    }
    const limits = [{ key: `tgreset:${chatId}`, max: 3, windowMs: HOUR_MS }];
    if (await isRateLimited(limits)) {
      await sendTelegram(chatId, await botText("tooMany", user.locale));
      return;
    }
    await recordFailure(limits);
    const token = await createToken(user.id, "reset");
    await sendResetToChat(user, token);
    return;
  }

  // A login (email) in a message asks for a reset link. Only the chat linked to that very account gets one; anyone else
  // gets the same neutral answer, so the bot never says whether a login exists.
  if (!cmd.startsWith("/") && /^\S+@\S+$/.test(text)) {
    const limits = [{ key: `tgcode:${chatId}`, max: 5, windowMs: HOUR_MS }];
    if (await isRateLimited(limits)) {
      await sendTelegram(chatId, await botText("tooMany", user?.locale ?? tgLocale));
      return;
    }
    await recordFailure(limits);
    const [target] = await db.select({ id: users.id, locale: users.locale, chat: users.telegramChatId }).from(users).where(eq(users.email, text.toLowerCase()));
    if (target && target.chat === chatId) {
      await sendTelegram(chatId, await botText("resetLink", target.locale, resetUrl(await createToken(target.id, "reset"))));
    } else {
      await sendTelegram(chatId, await botText("linkAsked", user?.locale ?? tgLocale));
    }
    return;
  }

  await sendTelegram(chatId, await botText("help", user?.locale ?? tgLocale));
}
