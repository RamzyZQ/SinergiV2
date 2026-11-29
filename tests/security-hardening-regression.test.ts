import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

// ---------------------------------------------------------------------------
// Hoisted Mocks for Server Actions (UT-01 .. UT-04)
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  createAdminClient: vi.fn(),
  resendSend: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}))

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mocks.getUser },
    from: mocks.from,
    rpc: mocks.rpc,
  })),
}))

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}))

vi.mock("@/lib/email/resend", () => ({
  resend: {
    emails: {
      send: mocks.resendSend,
    },
  },
  buildPublicationEmailHtml: vi.fn(() => ({
    subject: "Pengumuman Hasil Seleksi Beasiswa",
    html: "<p>Hasil seleksi</p>",
    text: "Hasil seleksi",
  })),
}))

import {
  sendPublicationNotificationsAction,
  verifyApplicantAction,
  verifyDocumentAction,
  importTestApplicantsAction,
} from "@/app/(admin)/admin/periods/actions"
import { calculateElectre, rankAndBreakTies } from "@/lib/electre"
import { calculateSAW, calculateTOPSIS, compareByElectreTieBreak } from "@/lib/compare"
import { sanitizeExcelText } from "@/lib/export/excel"

/**
 * Helper to create a chainable Supabase query builder mock that resolves to `response`
 * when awaited or when `.single()` / `.maybeSingle()` is called.
 */
function makeChain<T>(response: { data: T; error: { message: string } | null }) {
  const chain: Record<string, unknown> = {}
  const self = () => chain

  for (const method of ["select", "eq", "in", "order", "limit", "range"]) {
    chain[method] = vi.fn(self)
  }
  chain.single = vi.fn(async () => response)
  chain.maybeSingle = vi.fn(async () => response)
  chain.then = (resolve: (val: unknown) => unknown) => Promise.resolve(response).then(resolve)
  return chain
}

describe("Security, Integrity & SPK Hardening Regression Suite (UT-01 .. UT-05)", () => {
  const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "admin-user-1" } },
      error: null,
    })
  })

  afterEach(() => {
    if (originalServiceKey === undefined) {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY
    } else {
      process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey
    }
  })

  // =========================================================================
  // UT-01: sendPublicationNotificationsAction
  // =========================================================================
  describe("UT-01: sendPublicationNotificationsAction idempotency, retries & email fallback guard", () => {
    it("skips users whose notification is already marked as sent", async () => {
      const notifUpdateMock = vi.fn(() => makeChain({ data: null, error: null }))
      const notifInsertMock = vi.fn(() => makeChain({ data: null, error: null }))

      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({
            data: { id: "period-1", nama: "Beasiswa 2026", status: "published", kuota: 1 },
            error: null,
          })
        }
        if (table === "calculation_runs") return makeChain({ data: { id: "run-1" }, error: null })
        if (table === "calculation_results") {
          return makeChain({
            data: [{ application_id: "app-1", net_score: 2, ranking: 1, lolos: true }],
            error: null,
          })
        }
        if (table === "applications") {
          return makeChain({ data: [{ id: "app-1", user_id: "student-1" }], error: null })
        }
        if (table === "profiles") {
          return makeChain({ data: [{ id: "student-1", nama: "Budi" }], error: null })
        }
        if (table === "notifications") {
          return {
            select: vi.fn(() =>
              makeChain({
                data: [{ id: "notif-1", user_id: "student-1", status_kirim: "sent", retry_count: 0 }],
                error: null,
              })
            ),
            update: notifUpdateMock,
            insert: notifInsertMock,
          }
        }
        if (table === "audit_logs") {
          return { insert: vi.fn(() => makeChain({ data: null, error: null })) }
        }
        return makeChain({ data: null, error: null })
      })

      mocks.createAdminClient.mockReturnValue({
        auth: { admin: { getUserById: vi.fn() } },
      })

      const res = await sendPublicationNotificationsAction("period-1")

      expect(res.success).toBe(true)
      expect(res.data?.sentCount).toBe(0)
      expect(mocks.resendSend).not.toHaveBeenCalled()
      expect(notifUpdateMock).not.toHaveBeenCalled()
      expect(notifInsertMock).not.toHaveBeenCalled()
    })

    it("retries a failed notification via UPDATE with incremented retry_count and no duplicate INSERT", async () => {
      const notifUpdateMock = vi.fn(() => makeChain({ data: null, error: null }))
      const notifInsertMock = vi.fn(() => makeChain({ data: null, error: null }))

      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({
            data: { id: "period-1", nama: "Beasiswa 2026", status: "published", kuota: 1 },
            error: null,
          })
        }
        if (table === "calculation_runs") return makeChain({ data: { id: "run-1" }, error: null })
        if (table === "calculation_results") {
          return makeChain({
            data: [{ application_id: "app-1", net_score: 2, ranking: 1, lolos: true }],
            error: null,
          })
        }
        if (table === "applications") {
          return makeChain({ data: [{ id: "app-1", user_id: "student-1" }], error: null })
        }
        if (table === "profiles") {
          return makeChain({ data: [{ id: "student-1", nama: "Budi" }], error: null })
        }
        if (table === "notifications") {
          return {
            select: vi.fn(() =>
              makeChain({
                data: [{ id: "notif-1", user_id: "student-1", status_kirim: "failed", retry_count: 1 }],
                error: null,
              })
            ),
            update: notifUpdateMock,
            insert: notifInsertMock,
          }
        }
        if (table === "audit_logs") {
          return { insert: vi.fn(() => makeChain({ data: null, error: null })) }
        }
        return makeChain({ data: null, error: null })
      })

      mocks.createAdminClient.mockReturnValue({
        auth: {
          admin: {
            getUserById: vi.fn(async () => ({
              data: { user: { email: "budi@example.ac.id" } },
              error: null,
            })),
          },
        },
      })
      mocks.resendSend.mockResolvedValue({ data: { id: "mail-1" }, error: null })

      const res = await sendPublicationNotificationsAction("period-1")

      expect(res.success).toBe(true)
      expect(res.data?.sentCount).toBe(1)
      expect(mocks.resendSend).toHaveBeenCalledTimes(1)
      expect(mocks.resendSend).toHaveBeenCalledWith(
        expect.objectContaining({ to: "budi@example.ac.id" })
      )
      expect(notifUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({ status_kirim: "sent", retry_count: 2 })
      )
      expect(notifInsertMock).not.toHaveBeenCalled()
    })

    it("never sends email to fake @student.univ.ac.id fallback when adminClient or email is unavailable", async () => {
      const notifInsertMock = vi.fn(() => makeChain({ data: null, error: null }))

      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({
            data: { id: "period-1", nama: "Beasiswa 2026", status: "published", kuota: 1 },
            error: null,
          })
        }
        if (table === "calculation_runs") return makeChain({ data: { id: "run-1" }, error: null })
        if (table === "calculation_results") {
          return makeChain({
            data: [{ application_id: "app-1", net_score: 2, ranking: 1, lolos: true }],
            error: null,
          })
        }
        if (table === "applications") {
          return makeChain({ data: [{ id: "app-1", user_id: "student-1" }], error: null })
        }
        if (table === "profiles") {
          return makeChain({ data: [{ id: "student-1", nama: "Siti" }], error: null })
        }
        if (table === "notifications") {
          return {
            select: vi.fn(() => makeChain({ data: [], error: null })),
            insert: notifInsertMock,
          }
        }
        if (table === "audit_logs") {
          return { insert: vi.fn(() => makeChain({ data: null, error: null })) }
        }
        return makeChain({ data: null, error: null })
      })

      mocks.createAdminClient.mockReturnValue({
        auth: {
          admin: {
            getUserById: vi.fn(async () => ({ data: { user: { email: null } }, error: null })),
          },
        },
      })

      const res = await sendPublicationNotificationsAction("period-1")

      expect(res.success).toBe(true)
      expect(res.data?.sentCount).toBe(0)
      expect(mocks.resendSend).not.toHaveBeenCalled()
      expect(notifInsertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: "student-1",
          period_id: "period-1",
          status_kirim: "failed",
        })
      )
    })
  })

  // =========================================================================
  // UT-02: verifyApplicantAction
  // =========================================================================
  describe("UT-02: verifyApplicantAction optimistic locking & period lock", () => {
    it("rejects verification when period is calculated or published", async () => {
      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({ data: { status: "published" }, error: null })
        }
        return makeChain({ data: null, error: null })
      })

      const res = await verifyApplicantAction("app-1", "period-1", "verified", undefined, "submitted")
      expect(res.success).toBe(false)
      expect(res.error).toMatch(/terkunci/i)
    })

    it("rejects verification when expectedStatus does not match current application status", async () => {
      const appUpdateMock = vi.fn(() => makeChain({ data: null, error: null }))

      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({ data: { status: "verification" }, error: null })
        }
        if (table === "applications") {
          return {
            select: vi.fn(() => makeChain({ data: { id: "app-1", status: "verified" }, error: null })),
            update: appUpdateMock,
          }
        }
        return makeChain({ data: null, error: null })
      })

      const res = await verifyApplicantAction("app-1", "period-1", "rejected", "Berkas kurang", "submitted")
      expect(res.success).toBe(false)
      expect(res.error).toMatch(/admin lain/i)
      expect(appUpdateMock).not.toHaveBeenCalled()
    })

    it("rejects verification on concurrent race where optimistic update matches 0 rows", async () => {
      const docUpdateMock = vi.fn(() => makeChain({ data: null, error: null }))

      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({ data: { status: "verification" }, error: null })
        }
        if (table === "applications") {
          return {
            select: vi.fn(() => makeChain({ data: { id: "app-1", status: "submitted" }, error: null })),
            update: vi.fn(() => makeChain({ data: null, error: null })),
          }
        }
        if (table === "documents") {
          return { update: docUpdateMock }
        }
        return makeChain({ data: null, error: null })
      })

      const res = await verifyApplicantAction("app-1", "period-1", "verified", undefined, "submitted")
      expect(res.success).toBe(false)
      expect(res.error).toMatch(/konflik pembaruan/i)
      expect(docUpdateMock).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // UT-03: verifyDocumentAction
  // =========================================================================
  describe("UT-03: verifyDocumentAction period ownership & status lock", () => {
    it("rejects verifying a document that does not belong to periodId", async () => {
      const docUpdateMock = vi.fn(() => makeChain({ data: null, error: null }))

      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({ data: { status: "verification" }, error: null })
        }
        if (table === "documents") {
          return {
            select: vi.fn(() => makeChain({ data: null, error: null })),
            update: docUpdateMock,
          }
        }
        return makeChain({ data: null, error: null })
      })

      const res = await verifyDocumentAction("doc-foreign", "period-1", "approved")
      expect(res.success).toBe(false)
      expect(res.error).toMatch(/tidak ditemukan pada periode ini/i)
      expect(docUpdateMock).not.toHaveBeenCalled()
    })

    it("rejects verifying a document when period is calculated or published", async () => {
      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({ data: { status: "calculated" }, error: null })
        }
        return makeChain({ data: null, error: null })
      })

      const res = await verifyDocumentAction("doc-1", "period-1", "approved")
      expect(res.success).toBe(false)
      expect(res.error).toMatch(/terkunci/i)
    })
  })

  // =========================================================================
  // UT-04: importTestApplicantsAction
  // =========================================================================
  describe("UT-04: importTestApplicantsAction row limit DoS guard", () => {
    it("stops early and rejects CSV files exceeding 500 data rows without creating users", async () => {
      process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy-service-role-key"
      const createUserMock = vi.fn()
      mocks.createAdminClient.mockReturnValue({
        auth: { admin: { createUser: createUserMock, listUsers: vi.fn() } },
      })

      mocks.from.mockImplementation((table: string) => {
        if (table === "user_roles") return makeChain({ data: { role: "admin" }, error: null })
        if (table === "scholarship_periods") {
          return makeChain({ data: { id: "period-1", status: "open" }, error: null })
        }
        if (table === "criteria") {
          return makeChain({ data: [{ id: "c1", nama: "IPK" }], error: null })
        }
        return makeChain({ data: null, error: null })
      })

      const lines = ["Alternatif,Nama,NIM,IPK"]
      for (let i = 1; i <= 501; i++) {
        lines.push(`A${i},Mahasiswa ${i},2400${String(i).padStart(4, "0")},3.50`)
      }
      const csvBytes = new TextEncoder().encode(lines.join("\n"))
      const mockFile = new File([csvBytes], "pelamar-501.csv", { type: "text/csv" })
      Object.defineProperty(mockFile, "arrayBuffer", {
        value: async () => csvBytes.buffer,
      })

      const formData = new FormData()
      formData.set("file", mockFile)

      const res = await importTestApplicantsAction("period-1", formData)

      expect(res.success).toBe(false)
      expect(res.error).toMatch(/Maksimal 500 mahasiswa/i)
      expect(createUserMock).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // UT-05: SPK Engine Guards & Excel Injection Sanitization
  // =========================================================================
  describe("UT-05: SPK mathematical edge cases & Excel formula sanitization", () => {
    it("returns empty safe structures when calculateElectre receives criteria: []", () => {
      const result = calculateElectre({
        criteria: [],
        alternatives: [{ id: "a1", name: "Andi", scores: {} }],
        quota: 1,
      })

      expect(result.rankings).toEqual([])
      expect(result.decisionMatrix.matrix).toEqual([])
      expect(result.weightedMatrix.matrix).toEqual([])
      expect(result.concordanceMatrix.matrix).toEqual([])
      expect(result.discordanceMatrix.matrix).toEqual([])
      expect(result.aggregateDominanceMatrix.matrix).toEqual([])
      expect(result.thresholdC).toBe(0)
      expect(result.thresholdD).toBe(0)
    })

    it("handles NaN metadata and invalid submittedAt dates safely in tie-breakers", () => {
      const ranked = rankAndBreakTies(
        [
          { id: "a1", name: "Budi", dominasi: 1, didominasi: 1, netScore: 0 },
          { id: "a2", name: "Andi", dominasi: 1, didominasi: 1, netScore: 0 },
        ],
        [
          {
            id: "a1",
            name: "Budi",
            scores: {},
            metadata: { ipk: Number.NaN, penghasilan: Number.NaN, submittedAt: "invalid-date" },
          },
          {
            id: "a2",
            name: "Andi",
            scores: {},
            metadata: { ipk: 3.6, penghasilan: 2000000, submittedAt: "2026-01-01T00:00:00Z" },
          },
        ],
        { quota: 1, tieBreakOrder: ["ipk", "penghasilan", "waktu_submit"] }
      )

      expect(ranked[0].id).toBe("a2")
      expect(ranked[1].id).toBe("a1")

      const cmp = compareByElectreTieBreak(
        {
          id: "a1",
          name: "Budi",
          scores: {},
          metadata: { ipk: Number.NaN, penghasilan: Number.NaN, submittedAt: "invalid-date" },
        },
        {
          id: "a2",
          name: "Andi",
          scores: {},
          metadata: { ipk: 3.5, penghasilan: 1500000, submittedAt: "2026-01-01T00:00:00Z" },
        }
      )
      expect(Number.isFinite(cmp)).toBe(true)
      expect(cmp).toBeGreaterThan(0)
    })

    it("ranks lower raw score higher for cost criteria consistently across ELECTRE, SAW, and TOPSIS", () => {
      const criteria = [{ id: "c_cost", name: "Penghasilan", type: "cost" as const, weight: 100 }]
      const alternatives = [
        { id: "low", name: "Skor 1 (Terbaik)", scores: { c_cost: 1 } },
        { id: "high", name: "Skor 5 (Terburuk)", scores: { c_cost: 5 } },
      ]

      const electre = calculateElectre({ criteria, alternatives, quota: 1 })
      const saw = calculateSAW(criteria, alternatives, 1)
      const topsis = calculateTOPSIS(criteria, alternatives, 1)

      expect(electre.rankings[0].id).toBe("low")
      expect(saw[0].id).toBe("low")
      expect(topsis[0].id).toBe("low")
    })

    it("sanitizes dangerous Excel/CSV formula prefixes while preserving safe values", () => {
      expect(sanitizeExcelText("=CMD()")).toBe("'=CMD()")
      expect(sanitizeExcelText("+1+1")).toBe("'+1+1")
      expect(sanitizeExcelText("-100")).toBe("'-100")
      expect(sanitizeExcelText("@SUM(A1)")).toBe("'@SUM(A1)")
      expect(sanitizeExcelText("\tleading-tab")).toBe("'\tleading-tab")
      expect(sanitizeExcelText("\rleading-cr")).toBe("'\rleading-cr")

      expect(sanitizeExcelText("Budi Santoso")).toBe("Budi Santoso")
      expect(sanitizeExcelText("2401001")).toBe("2401001")
      expect(sanitizeExcelText(null)).toBe("-")
      expect(sanitizeExcelText("")).toBe("-")
    })
  })
})
