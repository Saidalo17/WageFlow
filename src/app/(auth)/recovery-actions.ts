"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { after } from "next/server";
import { db } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { sendVerificationEmail } from "@/lib/email";
import { canSendMail } from "@/lib/mail";
import { isRateLimited, recordFailure, type Limit } from "@/lib/rate-limit";
import { completePasswordReset, confirmEmailAddress, isEmailVerified, requestPasswordReset, resetWithCode } from "@/lib/services/recovery";
import { telegramConfigured } from "@/lib/services/telegram";
import { requireUser } from "@/lib/session";
import { isAllowedEmailProvider, isSensibleEmail } from "@/lib/validators/auth";

export type RecoveryResult = { ok: true } | { ok: false; error: string; field?: string };

const HOUR_MS = 60 * 60 * 1000;

async function clientIp() {
  return (await headers()).get("x-forwarded-for")?.split(",").at(-1)?.trim() || null;
}

/**
 * "I forgot my password". The answer is the same whether or not the address has an account, and the lookup and the
 * sending happen after the answer, so neither the words nor the time taken tell anything about who is registered.
 */
export async function requestReset(input: unknown): Promise<RecoveryResult> {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !isSensibleEmail(email)) return { ok: false, error: "email" };

  const ip = await clientIp();
  const limits: Limit[] = [{ key: `resetreq:email:${email}`, max: 3, windowMs: HOUR_MS }, ...(ip ? [{ key: `resetreq:ip:${ip}`, max: 8, windowMs: HOUR_MS }] : [])];
  if (await isRateLimited(limits)) return { ok: false, error: "tooManyAttempts" };
  await recordFailure(limits); // every request counts, so the limit says nothing about the account either

  if (isAllowedEmailProvider(email) && (canSendMail() || telegramConfigured())) {
    after(async () => {
      try {
        await requestPasswordReset(email);
      } catch (e) {
        console.error("password reset email failed", e instanceof Error ? e.message : e);
      }
    });
  }
  return { ok: true };
}

/** Sets the new password from the emailed link. */
export async function resetPassword(input: unknown): Promise<RecoveryResult> {
  const { token, password } = (input ?? {}) as { token?: unknown; password?: unknown };
  const ip = await clientIp();
  const limits: Limit[] = ip ? [{ key: `resetdo:ip:${ip}`, max: 10, windowMs: HOUR_MS }] : [{ key: "resetdo:all", max: 100, windowMs: HOUR_MS }];
  if (await isRateLimited(limits)) return { ok: false, error: "tooManyAttempts" };
  await recordFailure(limits);

  const result = await completePasswordReset(token, password);
  if (result.ok) return { ok: true };
  return { ok: false, error: result.error, field: result.field };
}

/** Sets the new password from the code the Telegram bot sent. Wrong guesses are limited per login and per address. */
export async function resetPasswordWithCode(input: unknown): Promise<RecoveryResult> {
  const { email, code, password } = (input ?? {}) as { email?: unknown; code?: unknown; password?: unknown };
  const login = typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
  const ip = await clientIp();
  const limits: Limit[] = [{ key: `codedo:email:${login}`, max: 5, windowMs: HOUR_MS }, ...(ip ? [{ key: `codedo:ip:${ip}`, max: 20, windowMs: HOUR_MS }] : [])];
  if (await isRateLimited(limits)) return { ok: false, error: "tooManyAttempts" };

  const result = await resetWithCode(login, code, password);
  if (result.ok) return { ok: true };
  if (result.error === "invalidCode") await recordFailure(limits);
  return { ok: false, error: result.error, field: result.field };
}

/** Confirms the address from the emailed link. */
export async function confirmEmail(token: unknown): Promise<RecoveryResult> {
  const ip = await clientIp();
  const limits: Limit[] = ip ? [{ key: `verifydo:ip:${ip}`, max: 20, windowMs: HOUR_MS }] : [{ key: "verifydo:all", max: 200, windowMs: HOUR_MS }];
  if (await isRateLimited(limits)) return { ok: false, error: "tooManyAttempts" };
  await recordFailure(limits);
  return (await confirmEmailAddress(token)) ? { ok: true } : { ok: false, error: "invalidLink" };
}

/** "Send the confirmation again" for the signed-in user: three a day-ish (per hour), never to anyone else. */
export async function resendVerification(): Promise<RecoveryResult> {
  const { id } = await requireUser();
  if (!canSendMail()) return { ok: false, error: "mailOff" };
  if (await isEmailVerified(id)) return { ok: true };
  const limits: Limit[] = [{ key: `verifysend:${id}`, max: 3, windowMs: HOUR_MS }];
  if (await isRateLimited(limits)) return { ok: false, error: "tooManyAttempts" };
  await recordFailure(limits);

  const [user] = await db.select({ id: users.id, email: users.email, locale: users.locale }).from(users).where(eq(users.id, id));
  if (!user) return { ok: false, error: "generic" };
  const sent = await sendVerificationEmail(user);
  return sent ? { ok: true } : { ok: false, error: "mailFailed" };
}
