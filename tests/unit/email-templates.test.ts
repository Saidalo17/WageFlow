import { describe, expect, it } from "vitest";
import { locales } from "@/i18n/config";
import { renderEmail } from "@/lib/email";

const LINK = "https://kapio.example/reset-password?token=abc_DEF-123";

describe("emails", () => {
  it("exist in every language, with the link and a direction", async () => {
    for (const l of locales) {
      for (const kind of ["verify", "reset"] as const) {
        const m = await renderEmail(kind, l, LINK);
        expect(m.subject, `${l}:${kind}`).toBeTruthy();
        expect(m.text).toContain(LINK);
        expect(m.html).toContain(`href="${LINK}"`);
        expect(m.html).toContain(`lang="${l}"`);
        expect(m.html).toContain(l === "ar" ? 'dir="rtl"' : 'dir="ltr"');
      }
      const changed = await renderEmail("changed", l);
      expect(changed.subject, `${l}:changed`).toBeTruthy();
      expect(changed.text).not.toContain("http");
    }
  });

  it("falls back to English for an unknown language", async () => {
    expect((await renderEmail("reset", "xx", LINK)).subject).toBe("Reset your Kapio password");
    expect((await renderEmail("reset", null, LINK)).subject).toBe("Reset your Kapio password");
  });

  it("escapes anything that could break out of the page", async () => {
    const m = await renderEmail("reset", "en", 'https://x.example/?a="><script>alert(1)</script>');
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
  });
});
