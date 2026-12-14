"use server";

import { revalidatePath } from "next/cache";
import { deleteReceived, saveReceived } from "@/lib/services/received";
import { getCurrentUser } from "@/lib/session";
import { receivedMonth, receivedSchema } from "@/lib/validators/received";

export type ReceivedActionResult = { ok: true } | { ok: false; error: string };

export async function saveReceivedAction(input: unknown): Promise<ReceivedActionResult> {
  const user = await getCurrentUser();
  const parsed = receivedSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "generic" };
  const { month, net, taxRate } = parsed.data;
  try {
    await saveReceived(user.id, month, { net, taxRate, currency: user.currency });
  } catch (e) {
    console.error("saveReceivedAction failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "generic" };
  }
  revalidatePath("/salary/received");
  return { ok: true };
}

export async function removeReceivedAction(month: unknown): Promise<ReceivedActionResult> {
  const user = await getCurrentUser();
  const parsed = receivedMonth.safeParse(month);
  if (!parsed.success) return { ok: false, error: "generic" };
  try {
    await deleteReceived(user.id, parsed.data);
  } catch (e) {
    console.error("removeReceivedAction failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "generic" };
  }
  revalidatePath("/salary/received");
  return { ok: true };
}
