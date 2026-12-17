import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/telegram/route";
import { db } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { outbox } from "@/lib/mail";
import { consumeToken, createToken } from "@/lib/services/email-tokens";
import { requestPasswordReset } from "@/lib/services/recovery";
import { createLinkToken, handleUpdate, linkChat, telegramOutbox, unlinkChat } from "@/lib/services/telegram";
import { createTestUser } from "../helpers/db";

let chatCounter = 5_000_000;
const newChat = () => String(++chatCounter);
const say = (chatId: string, text: string, type = "private", lang?: string) =>
  handleUpdate({ message: { text, chat: { id: Number(chatId), type }, from: { language_code: lang } } });
const lastTo = (chatId: string) => telegramOutbox.filter((m) => m.chatId === chatId).at(-1)?.text ?? "";
const tokenIn = (text: string) => /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "";
const chatOf = async (id: string) => (await db.select({ c: users.telegramChatId }).from(users).where(eq(users.id, id)))[0]?.c ?? null;

beforeEach(() => {
  telegramOutbox.length = 0;
  outbox.length = 0;
});

describe("linking a chat", () => {
  it("ties the chat to the account that made the code, once", async () => {
    const u = await createTestUser("tg");
    const chat = newChat();
    const code = await createLinkToken(u.id);
    await say(chat, `/start ${code}`);
    expect(await chatOf(u.id)).toBe(chat);
    expect(lastTo(chat)).toMatch(/connected/i);
    // the code is spent
    const other = newChat();
    await say(other, `/start ${code}`);
    expect(await chatOf(u.id)).toBe(chat);
    expect(lastTo(other)).toMatch(/wrong or expired/i);
  });

  it("refuses a wrong code and a code of another purpose", async () => {
    const u = await createTestUser("tg");
    const chat = newChat();
    await say(chat, "/start not-a-real-code-at-all-123456");
    expect(lastTo(chat)).toMatch(/wrong or expired/i);
    const resetToken = await createToken(u.id, "reset");
    await say(chat, `/start ${resetToken}`);
    expect(await chatOf(u.id)).toBeNull();
  });

  it("lets a code live for 10 minutes only", async () => {
    const u = await createTestUser("tg");
    const now = Date.now();
    const code = await createToken(u.id, "telegram", now - 11 * 60 * 1000);
    expect(await linkChat(code, newChat())).toBeNull();
    expect(await consumeToken(code, "telegram", now)).toBeNull();
  });

  it("moves a chat to the newest account that links it", async () => {
    const a = await createTestUser("tg");
    const b = await createTestUser("tg");
    const chat = newChat();
    await say(chat, `/start ${await createLinkToken(a.id)}`);
    await say(chat, `/start ${await createLinkToken(b.id)}`);
    expect(await chatOf(a.id)).toBeNull();
    expect(await chatOf(b.id)).toBe(chat);
  });

  it("can be unlinked", async () => {
    const u = await createTestUser("tg");
    const chat = newChat();
    await say(chat, `/start ${await createLinkToken(u.id)}`);
    await unlinkChat(u.id);
    expect(await chatOf(u.id)).toBeNull();
    telegramOutbox.length = 0;
    await say(chat, "/reset");
    expect(lastTo(chat)).toMatch(/not connected/i);
  });
});

describe("bot language", () => {
  it("answers an unlinked chat in the Telegram language, a linked one in the profile language", async () => {
    const chat = newChat();
    await say(chat, "hello", "private", "ru-RU");
    expect(lastTo(chat)).toMatch(/Отправьте/);
    await say(chat, "hello", "private", "xx");
    expect(lastTo(chat)).toMatch(/Send me/);

    const u = await createTestUser("tg");
    await db.update(users).set({ locale: "de" }).where(eq(users.id, u.id));
    await say(chat, `/start ${await createLinkToken(u.id)}`, "private", "ru");
    expect(lastTo(chat)).toMatch(/Fertig/);
  });
});

describe("/reset in the bot", () => {
  it("sends a working one-hour reset link to the linked chat", async () => {
    const u = await createTestUser("tg");
    const chat = newChat();
    await say(chat, `/start ${await createLinkToken(u.id)}`);
    await say(chat, "/reset");
    const token = tokenIn(lastTo(chat));
    expect(token).not.toBe("");
    expect(await consumeToken(token, "reset")).toBe(u.id);
  });

  it("does nothing for a chat that is not linked, and limits requests to 3 an hour", async () => {
    const stranger = newChat();
    await say(stranger, "/reset");
    expect(lastTo(stranger)).toMatch(/not connected/i);
    expect(tokenIn(lastTo(stranger))).toBe("");

    const u = await createTestUser("tg");
    const chat = newChat();
    await say(chat, `/start ${await createLinkToken(u.id)}`);
    for (let i = 0; i < 3; i++) await say(chat, "/reset");
    expect(tokenIn(lastTo(chat))).not.toBe("");
    await say(chat, "/reset");
    expect(lastTo(chat)).toMatch(/too many/i);
  });

  it("answers in the account's language and ignores groups", async () => {
    const u = await createTestUser("tg");
    await db.update(users).set({ locale: "ru" }).where(eq(users.id, u.id));
    const chat = newChat();
    await say(chat, `/start ${await createLinkToken(u.id)}`);
    expect(lastTo(chat)).toMatch(/подключён/);
    telegramOutbox.length = 0;
    await say(chat, "/reset", "group");
    expect(telegramOutbox).toHaveLength(0);
  });
});

describe("recovery by login in the bot", () => {
  async function linked() {
    const u = await createTestUser("tg");
    const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, u.id));
    const chat = newChat();
    await say(chat, `/start ${await createLinkToken(u.id)}`);
    telegramOutbox.length = 0;
    return { id: u.id, email: row.email, chat };
  }

  it("sends a reset link to the linked chat, and it works once", async () => {
    const u = await linked();
    await say(u.chat, u.email);
    const token = tokenIn(lastTo(u.chat));
    expect(token).not.toBe("");
    expect(await consumeToken(token, "reset")).toBe(u.id);
    expect(await consumeToken(token, "reset")).toBeNull();
  });

  it("answers a stranger's chat, an unknown login and a login of another account the same way, with no link", async () => {
    const u = await linked();
    const stranger = newChat();
    await say(stranger, u.email);
    const first = lastTo(stranger);
    await say(stranger, "nobody-here@gmail.com");
    expect(lastTo(stranger)).toBe(first);
    expect(tokenIn(first)).toBe("");
    const other = await linked();
    await say(u.chat, other.email);
    expect(tokenIn(lastTo(u.chat))).toBe("");
  });

  it("limits login requests to 5 an hour per chat", async () => {
    const u = await linked();
    for (let i = 0; i < 5; i++) await say(u.chat, u.email);
    await say(u.chat, u.email);
    expect(lastTo(u.chat)).toMatch(/too many/i);
  });
});

describe("forgot password on the site", () => {
  it("sends the same link by email and into the chat, and it works once", async () => {
    const u = await createTestUser("tg");
    const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, u.id));
    const chat = newChat();
    await say(chat, `/start ${await createLinkToken(u.id)}`);
    telegramOutbox.length = 0;

    expect(await requestPasswordReset(row.email)).toBe(true);
    const mailToken = tokenIn(outbox.at(-1)?.text ?? "");
    const chatToken = tokenIn(lastTo(chat));
    expect(mailToken).not.toBe("");
    expect(chatToken).toBe(mailToken);
    expect(await consumeToken(mailToken, "reset")).toBe(u.id);
    expect(await consumeToken(chatToken, "reset")).toBeNull();
  });

  it("works without any chat linked (email only)", async () => {
    const u = await createTestUser("tg");
    const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, u.id));
    expect(await requestPasswordReset(row.email)).toBe(true);
    expect(telegramOutbox).toHaveLength(0);
    expect(tokenIn(outbox.at(-1)?.text ?? "")).not.toBe("");
  });
});

describe("the webhook", () => {
  const call = (secret: string | null, body: unknown) =>
    POST(new Request("http://localhost/api/telegram", { method: "POST", headers: { "content-type": "application/json", ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}) }, body: JSON.stringify(body) }));

  it("rejects a call without the right secret", async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "right-secret-value";
    const chat = newChat();
    const update = { message: { text: "/help", chat: { id: Number(chat), type: "private" } } };
    expect((await call(null, update)).status).toBe(401);
    expect((await call("wrong-secret-value", update)).status).toBe(401);
    expect(telegramOutbox).toHaveLength(0);
    expect((await call("right-secret-value", update)).status).toBe(200);
    expect(lastTo(chat)).toMatch(/reset/i);
  });

  it("rejects everything when no secret is configured", async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    expect((await call("anything", {})).status).toBe(401);
  });

  it("survives junk input", async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "right-secret-value";
    expect((await call("right-secret-value", { message: { text: 5, chat: null } })).status).toBe(200);
    expect((await call("right-secret-value", null)).status).toBe(200);
  });
});
