import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { handleUpdate } from "@/lib/services/telegram";

export const dynamic = "force-dynamic";

function secretOk(given: string | null): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Telegram calls this for every message to the bot. Only Telegram knows the secret it was told to send. */
export async function POST(req: Request) {
  if (!secretOk(req.headers.get("x-telegram-bot-api-secret-token"))) return new NextResponse(null, { status: 401 });
  try {
    await handleUpdate(await req.json());
  } catch (e) {
    // Answer 200 anyway: Telegram would otherwise resend the same update again and again
    console.error("telegram update failed", e instanceof Error ? e.message : "unknown");
  }
  return NextResponse.json({ ok: true });
}
