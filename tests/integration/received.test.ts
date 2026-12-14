import { describe, expect, it } from "vitest";
import { deleteReceived, getReceived, saveReceived } from "@/lib/services/received";
import { createTestUser } from "../helpers/db";

describe("amount received in hand", () => {
  it("keeps one amount per month, replaces and deletes it", async () => {
    const u = await createTestUser("rc");
    await saveReceived(u.id, "2026-12", { net: 100_000, taxRate: 0.12, currency: "UZS" });
    await saveReceived(u.id, "2026-12", { net: 250_000, taxRate: 0.075, currency: "UZS" });
    expect(await getReceived(u.id, "2026-12")).toEqual({ net: 250_000, taxRate: 0.075, currency: "UZS" });
    await deleteReceived(u.id, "2026-12");
    expect(await getReceived(u.id, "2026-12")).toBeNull();
  });

  it("is private to its owner", async () => {
    const a = await createTestUser("rc");
    const b = await createTestUser("rc");
    await saveReceived(a.id, "2026-12", { net: 100_000, taxRate: 0.12, currency: "UZS" });
    expect(await getReceived(b.id, "2026-12")).toBeNull();
    await deleteReceived(b.id, "2026-12");
    expect(await getReceived(a.id, "2026-12")).not.toBeNull();
  });
});
