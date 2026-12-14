import { listCategories } from "@/lib/services/categories";
import { insertTransaction } from "@/lib/services/transactions";

/** Records a net pay as income, under "Salary" (or the first active income category). Does nothing without one. */
export async function addPayAsIncome(userId: string, v: { net: number; payDate: string; note: string | null }) {
  const income = (await listCategories(userId)).filter((c) => c.type === "income" && !c.isArchived);
  const category = income.find((c) => c.systemKey === "salary") ?? income[0];
  if (!category) return;
  await insertTransaction(userId, { type: "income", categoryId: category.id, amount: v.net, occurredOn: v.payDate, note: v.note });
}
