import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { salaryReceived } from "@/lib/db/schema";

/** Every function takes the signed-in user's id and puts it in the WHERE clause. */

export type Received = { net: number; taxRate: number; currency: string };

const mine = (userId: string, month: string) => and(eq(salaryReceived.userId, userId), eq(salaryReceived.month, month));

export async function getReceived(userId: string, month: string): Promise<Received | null> {
  const [row] = await db
    .select({ net: salaryReceived.net, taxRate: salaryReceived.taxRate, currency: salaryReceived.currency })
    .from(salaryReceived)
    .where(mine(userId, month));
  return row ? { net: row.net, taxRate: row.taxRate / 10_000, currency: row.currency } : null;
}

export async function saveReceived(userId: string, month: string, v: Received) {
  const values = { net: v.net, taxRate: Math.round(v.taxRate * 10_000), currency: v.currency, updatedAt: Date.now() };
  await db
    .insert(salaryReceived)
    .values({ userId, month, ...values })
    .onConflictDoUpdate({ target: [salaryReceived.userId, salaryReceived.month], set: values });
}

export async function deleteReceived(userId: string, month: string) {
  await db.delete(salaryReceived).where(mine(userId, month));
}
