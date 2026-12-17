import bcrypt from "bcryptjs";
import { eq, like, or, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { loginAttempts, users } from "@/lib/db/schema";
import { sendPasswordChangedEmail, sendResetEmail } from "@/lib/email";
import { canSendMail } from "@/lib/mail";
import { consumeToken, createToken, peekToken, revokeTokens } from "@/lib/services/email-tokens";
import { sendResetToChat } from "@/lib/services/telegram";
import { containsEmailName, passwordSchema } from "@/lib/validators/auth";

/**
 * Account recovery. Every function here is about one person's own account, found by the secret in an emailed link
 * or by the address they typed.
 */

/**
 * Sends a reset link if the address belongs to an account: by email, and into the linked Telegram chat when there is
 * one. Both carry the same one-time link. The caller answers the same way either way.
 */
export async function requestPasswordReset(email: string): Promise<boolean> {
  const [user] = await db.select({ id: users.id, email: users.email, locale: users.locale }).from(users).where(eq(users.email, email.toLowerCase()));
  if (!user) return false;
  const token = await createToken(user.id, "reset");
  const [byMail, byChat] = await Promise.all([canSendMail() ? sendResetEmail(user, token) : false, sendResetToChat(user, token)]);
  return byMail || byChat;
}

export type ResetResult = { ok: true } | { ok: false; error: "invalidLink" | "password"; field?: string };

/** Sets a new password from a reset link. The link works once; every other device is signed out. */
export async function completePasswordReset(token: unknown, newPassword: unknown): Promise<ResetResult> {
  const userId = await peekToken(token, "reset");
  if (!userId) return { ok: false, error: "invalidLink" };

  const [user] = await db.select({ id: users.id, email: users.email, locale: users.locale }).from(users).where(eq(users.id, userId));
  if (!user) return { ok: false, error: "invalidLink" };

  const parsed = passwordSchema.safeParse(newPassword);
  if (!parsed.success) return { ok: false, error: "password", field: parsed.error.issues[0]?.message ?? "passwordWeak" };
  if (containsEmailName(parsed.data, user.email)) return { ok: false, error: "password", field: "passwordEmail" };

  // Spend the link first: of two simultaneous requests only one can go on
  const spent = await consumeToken(token, "reset");
  if (spent !== userId) return { ok: false, error: "invalidLink" };

  const now = Date.now();
  await db
    .update(users)
    .set({
      passwordHash: await bcrypt.hash(parsed.data, 12),
      sessionVersion: sql`${users.sessionVersion} + 1`,
      // the link reached the mailbox, so the address is proven as well
      emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, ${now})`,
    })
    .where(eq(users.id, userId));
  await revokeTokens(userId, "reset");
  // someone locked out by wrong guesses can sign in again with the new password
  await db.delete(loginAttempts).where(or(eq(loginAttempts.key, `email:${user.email}`), like(loginAttempts.key, `pair:${user.email}|%`)));
  await sendPasswordChangedEmail(user);
  return { ok: true };
}

/** Marks the address as confirmed. Returns true when the link was good. */
export async function confirmEmailAddress(token: unknown): Promise<boolean> {
  const userId = await consumeToken(token, "verify");
  if (!userId) return false;
  await db
    .update(users)
    .set({ emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, ${Date.now()})` })
    .where(eq(users.id, userId));
  return true;
}

export async function isEmailVerified(userId: string): Promise<boolean> {
  const [row] = await db.select({ at: users.emailVerifiedAt }).from(users).where(eq(users.id, userId));
  return !!row?.at;
}

/**
 * Sensitive features (export, two-factor setup) wait for a confirmed address. Where email can not be sent at all
 * (production without a mail provider) there is no way to confirm, so nothing is held back.
 */
export async function emailGateOpen(userId: string): Promise<boolean> {
  if (!canSendMail()) return true;
  return isEmailVerified(userId);
}
