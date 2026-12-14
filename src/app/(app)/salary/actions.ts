"use server";

import { revalidatePath } from "next/cache";
import { deleteSalaryRecord } from "@/lib/services/salary";
import { getCurrentUser } from "@/lib/session";
import { salaryIdSchema } from "@/lib/validators/salary";

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function removeSalaryRecord(id: unknown): Promise<ActionResult> {
  const user = await getCurrentUser();
  const idParsed = salaryIdSchema.safeParse(id);
  if (!idParsed.success) return { ok: false, error: "generic" };
  const done = await deleteSalaryRecord(user.id, idParsed.data);
  if (!done) return { ok: false, error: "notFound" };
  revalidatePath("/", "layout");
  return { ok: true };
}
