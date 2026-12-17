import { createHash, randomBytes, randomInt } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { emailTokens } from "@/lib/db/schema";

export type TokenPurpose = "verify" | "reset" | "telegram" | "code";

export const TOKEN_TTL_MS: Record<TokenPurpose, number> = {
  verify: 24 * 60 * 60 * 1000,
  reset: 60 * 60 * 1000,
  telegram: 10 * 60 * 1000,
  code: 10 * 60 * 1000,
};

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A fresh link token for a user. Older unused tokens for the same purpose stop working. */
export async function createToken(userId: string, purpose: TokenPurpose, now = Date.now()): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt)));
  await db.insert(emailTokens).values({ userId, purpose, tokenHash: hash(token), expiresAt: now + TOKEN_TTL_MS[purpose] });
  return token;
}

const shapeOk = (token: unknown): token is string => typeof token === "string" && /^[A-Za-z0-9_-]{20,100}$/.test(token);

/** Looks at a token without spending it (to decide whether to show the form). Returns the user id or null. */
export async function peekToken(token: unknown, purpose: TokenPurpose, now = Date.now()): Promise<string | null> {
  if (!shapeOk(token)) return null;
  const [row] = await db
    .select({ userId: emailTokens.userId })
    .from(emailTokens)
    .where(and(eq(emailTokens.tokenHash, hash(token)), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)));
  return row?.userId ?? null;
}

/** Spends a token. Works once: of two simultaneous requests only one gets the user id. */
export async function consumeToken(token: unknown, purpose: TokenPurpose, now = Date.now()): Promise<string | null> {
  if (!shapeOk(token)) return null;
  const [row] = await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(and(eq(emailTokens.tokenHash, hash(token)), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)))
    .returning({ userId: emailTokens.userId });
  return row?.userId ?? null;
}

/** Forgets every unused token of a user for a purpose (after a password reset, for example). */
export async function revokeTokens(userId: string, purpose: TokenPurpose, now = Date.now()) {
  await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt)));
}

const codeHash = (userId: string, code: string) => hash(`${userId}:${code}`);
const codeShapeOk = (code: unknown): code is string => typeof code === "string" && /^\d{8}$/.test(code);

/** A short one-time code (8 digits, 10 minutes) for one account. A newer code replaces the older one. */
export async function createCode(userId: string, now = Date.now()): Promise<string> {
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  await revokeTokens(userId, "code", now);
  await db.insert(emailTokens).values({ userId, purpose: "code", tokenHash: codeHash(userId, code), expiresAt: now + TOKEN_TTL_MS.code });
  return code;
}

/** True when the code is the account's live one. Does not spend it. */
export async function checkCode(userId: string, code: unknown, now = Date.now()): Promise<boolean> {
  if (!codeShapeOk(code)) return false;
  const [row] = await db
    .select({ id: emailTokens.id })
    .from(emailTokens)
    .where(and(eq(emailTokens.tokenHash, codeHash(userId, code)), eq(emailTokens.purpose, "code"), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, now)));
  return !!row;
}
