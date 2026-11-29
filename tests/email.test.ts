import { describe, expect, it } from "vitest"
import { buildPublicationEmailHtml } from "@/lib/email/resend"

describe("publication email content", () => {
  it("escapes recipient and period names and links directly to the result", () => {
    const email = buildPublicationEmailHtml({
      periodId: "period-123",
      periodName: '<Periode "A">',
      recipientName: "Rani & <Mahasiswa>",
      passed: false,
      quota: 10,
      portalUrl: "https://portal.example/",
    })

    expect(email.html).toContain("Rani &amp; &lt;Mahasiswa&gt;")
    expect(email.html).toContain("&lt;Periode &quot;A&quot;&gt;")
    expect(email.html).toContain('href="https://portal.example/result/period-123"')
    expect(email.html).not.toContain("<Mahasiswa>")
    expect(email.text).toContain("https://portal.example/result/period-123")
  })
})
