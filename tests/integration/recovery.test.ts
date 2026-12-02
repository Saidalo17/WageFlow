import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db/client";
import { emailTokens, loginAttempts, users } from "@/lib/db/schema";
import { outbox } from "@/lib/mail";
import { sendVerificationEmail } from "@/lib/email";
import { consumeToken, createToken, peekToken, TOKEN_TTL_MS } from "@/lib/services/email-tokens";
import { completePasswordReset, confirmEmailAddress, emailGateOpen, isEmailVerified, requestPasswordReset } from "@/lib/services/recovery";
import { createTestUser } from "../helpers/db";

async function userWithEmail(locale = "en") {
  const u = await createTestUser("rec");
  const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, u.id));
  await db.update(users).set({ locale, passwordHash: await bcrypt.hash("Old-Pass-2026", 4) }).where(eq(users.id, u.id));
  return { id: u.id, email: row.email };
}

const tokenIn = (mail: { text: string }) => /token=([A-Za-z0-9_-]+)/.exec(mail.text)?.[1] ?? "";

beforeEach(() => {
  outbox.length = 0;
});

describe("email tokens", () => {
  it("works once, and only for the purpose it was made for", async () => {
    const u = await userWithEmail();
    const token = await createToken(u.id, "reset");
    expect(await peekToken(token, "verify")).toBeNull();
    expect(await peekToken(token, "reset")).toBe(u.id); // looking does not spend it
    expect(await consumeToken(token, "verify")).toBeNull();
    expect(await consumeToken(token, "reset")).toBe(u.id);
    expect(await consumeToken(token, "reset")).toBeNull();
    expect(await peekToken(token, "reset")).toBeNull();
  });

  it("stores only a hash, never the token", async () => {
    const u = await userWithEmail();
    const token = await createToken(u.id, "verify");
    const rows = await db.select().from(emailTokens).where(eq(emailTokens.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toContain(token);
    expect(rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("expires: a reset link lives one hour, a confirmation link a day", async () => {
    const u = await userWithEmail();
    const now = Date.now();
    const reset = await createToken(u.id, "reset", now);
    expect(await peekToken(reset, "reset", now + TOKEN_TTL_MS.reset - 1000)).toBe(u.id);
    expect(await peekToken(reset, "reset", now + TOKEN_TTL_MS.reset + 1000)).toBeNull();
    const verify = await createToken(u.id, "verify", now);
    expect(await consumeToken(verify, "verify", now + TOKEN_TTL_MS.reset + 1000)).toBe(u.id);
    const late = await createToken(u.id, "verify", now);
    expect(await consumeToken(late, "verify", now + TOKEN_TTL_MS.verify + 1000)).toBeNull();
  });

  it("a newer token replaces the older one", async () => {
    const u = await userWithEmail();
    const first = await createToken(u.id, "reset");
    const second = await createToken(u.id, "reset");
    expect(await consumeToken(first, "reset")).toBeNull();
    expect(await consumeToken(second, "reset")).toBe(u.id);
  });

  it("refuses made-up and malformed tokens", async () => {
    for (const bad of ["", "abc", "x".repeat(200), "a b c d e f g h i j k l m n o p", null, undefined, 42, { a: 1 }, "' OR 1=1 --"]) {
      expect(await peekToken(bad, "reset")).toBeNull();
      expect(await consumeToken(bad, "reset")).toBeNull();
    }
    expect(await consumeToken("A".repeat(43), "reset")).toBeNull();
  });

  it("of two simultaneous uses only one wins", async () => {
    const u = await userWithEmail();
    const token = await createToken(u.id, "reset");
    const results = await Promise.all([consumeToken(token, "reset"), consumeToken(token, "reset")]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe("password reset", () => {
  it("sends a link only for a real account, in the user's language", async () => {
    const u = await userWithEmail("ru");
    expect(await requestPasswordReset("nobody-here@example.test")).toBe(false);
    expect(outbox).toHaveLength(0);
    expect(await requestPasswordReset(u.email.toUpperCase())).toBe(true); // the address is matched without regard to case
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe(u.email);
    expect(outbox[0].subject).toBe("Сброс пароля Kapio");
    expect(outbox[0].text).toContain("/reset-password?token=");
    expect(tokenIn(outbox[0]).length).toBeGreaterThan(30);
  });

  it("sets the new password, signs everybody out, confirms the address and sends a notice", async () => {
    const u = await userWithEmail();
    const [before] = await db.select().from(users).where(eq(users.id, u.id));
    await db.insert(loginAttempts).values([{ key: `email:${u.email}` }, { key: `pair:${u.email}|1.2.3.4` }, { key: "email:someone-else@example.test" }]);
    await requestPasswordReset(u.email);
    const token = tokenIn(outbox[0]);
    outbox.length = 0;

    expect(await completePasswordReset(token, "Brand-New-2027")).toEqual({ ok: true });

    const [after] = await db.select().from(users).where(eq(users.id, u.id));
    expect(await bcrypt.compare("Brand-New-2027", after.passwordHash)).toBe(true);
    expect(await bcrypt.compare("Old-Pass-2026", after.passwordHash)).toBe(false);
    expect(after.sessionVersion).toBe(before.sessionVersion + 1);
    expect(after.emailVerifiedAt).toBeTruthy();
    // a lock-out from wrong guesses is lifted for this account only
    const keys = (await db.select().from(loginAttempts)).map((r) => r.key);
    expect(keys).not.toContain(`email:${u.email}`);
    expect(keys).not.toContain(`pair:${u.email}|1.2.3.4`);
    expect(keys).toContain("email:someone-else@example.test");
    // the owner is told
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe(u.email);
    expect(outbox[0].subject).toBe("Your Kapio password was changed");
    expect(outbox[0].text).not.toContain("token=");
  });

  it("the link works once", async () => {
    const u = await userWithEmail();
    await requestPasswordReset(u.email);
    const token = tokenIn(outbox[0]);
    expect((await completePasswordReset(token, "Brand-New-2027")).ok).toBe(true);
    expect(await completePasswordReset(token, "Another-New-2028")).toEqual({ ok: false, error: "invalidLink" });
  });

  it("a weak password is refused and the link stays usable", async () => {
    const u = await userWithEmail();
    await requestPasswordReset(u.email);
    const token = tokenIn(outbox[0]);
    const weak = await completePasswordReset(token, "short");
    expect(weak).toMatchObject({ ok: false, error: "password" });
    expect(await completePasswordReset(token, "onlyletters")).toMatchObject({ ok: false, error: "password", field: "passwordWeak" });
    expect(await completePasswordReset(token, "Password123")).toMatchObject({ ok: false, error: "password", field: "passwordCommon" });
    const name = u.email.split("@")[0];
    expect(await completePasswordReset(token, `${name}-2027`)).toMatchObject({ ok: false, error: "password", field: "passwordEmail" });
    expect((await completePasswordReset(token, "Good-One-2027")).ok).toBe(true);
  });

  it("a wrong or foreign link changes nothing", async () => {
    const a = await userWithEmail();
    const b = await userWithEmail();
    const [hashBefore] = await db.select({ h: users.passwordHash }).from(users).where(eq(users.id, b.id));
    expect(await completePasswordReset("A".repeat(43), "Brand-New-2027")).toEqual({ ok: false, error: "invalidLink" });
    // a confirmation link is not a reset link
    const verifyToken = await createToken(a.id, "verify");
    expect(await completePasswordReset(verifyToken, "Brand-New-2027")).toEqual({ ok: false, error: "invalidLink" });
    const [hashAfter] = await db.select({ h: users.passwordHash }).from(users).where(eq(users.id, b.id));
    expect(hashAfter.h).toBe(hashBefore.h);
  });

  it("another reset request makes the older link stop working", async () => {
    const u = await userWithEmail();
    await requestPasswordReset(u.email);
    await requestPasswordReset(u.email);
    expect(await completePasswordReset(tokenIn(outbox[0]), "Brand-New-2027")).toEqual({ ok: false, error: "invalidLink" });
    expect((await completePasswordReset(tokenIn(outbox[1]), "Brand-New-2027")).ok).toBe(true);
  });
});

describe("confirming the address", () => {
  it("the confirmation email carries a link that confirms once", async () => {
    const u = await userWithEmail("de");
    expect(await isEmailVerified(u.id)).toBe(false);
    expect(await sendVerificationEmail({ id: u.id, email: u.email, locale: "de" })).toBe(true);
    expect(outbox[0].subject).toBe("Bestätige deine E-Mail für Kapio");
    const token = tokenIn(outbox[0]);
    expect(outbox[0].text).toContain("/verify?token=");
    expect(await confirmEmailAddress(token)).toBe(true);
    expect(await isEmailVerified(u.id)).toBe(true);
    expect(await confirmEmailAddress(token)).toBe(false);
  });

  it("a reset link is not a confirmation link", async () => {
    const u = await userWithEmail();
    const reset = await createToken(u.id, "reset");
    expect(await confirmEmailAddress(reset)).toBe(false);
    expect(await isEmailVerified(u.id)).toBe(false);
  });

  it("holds back sensitive features until the address is confirmed", async () => {
    const u = await userWithEmail();
    expect(await emailGateOpen(u.id)).toBe(false);
    await confirmEmailAddress(await createToken(u.id, "verify"));
    expect(await emailGateOpen(u.id)).toBe(true);
  });
});
