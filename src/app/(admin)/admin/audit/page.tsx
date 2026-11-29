import * as React from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ScrollText, Clock, ShieldAlert, AlertTriangle, User, Filter, ChevronLeft, ChevronRight } from "lucide-react"
import { AuditPayloadCollapsible } from "./audit-payload-collapsible"

export const metadata = {
  title: "Audit Log — Admin SINERGI",
  description:
    "Riwayat log audit append-only seluruh aktivitas penyesuaian bobot, verifikasi, dan eksekusi perhitungan ELECTRE.",
}

const PAGE_SIZE = 25

const AKSI_OPTIONS = [
  { value: "", label: "Semua Aksi" },
  { value: "INSERT", label: "INSERT" },
  { value: "UPDATE", label: "UPDATE" },
  { value: "DELETE", label: "DELETE" },
  { value: "TRANSITION_STATUS", label: "TRANSITION_STATUS" },
  { value: "OFFICIAL_CALCULATION_RUN", label: "OFFICIAL_CALCULATION_RUN" },
  { value: "SEND_PUBLICATION_NOTIFICATIONS", label: "SEND_PUBLICATION_NOTIFICATIONS" },
]

const ENTITAS_OPTIONS = [
  { value: "", label: "Semua Entitas" },
  { value: "scholarship_periods", label: "scholarship_periods" },
  { value: "criteria", label: "criteria" },
  { value: "criteria_scales", label: "criteria_scales" },
  { value: "applications", label: "applications" },
  { value: "documents", label: "documents" },
  { value: "calculation_runs", label: "calculation_runs" },
]

interface AdminAuditPageProps {
  searchParams: Promise<{
    page?: string
    aksi?: string
    entitas?: string
  }>
}

function buildAuditUrl(params: { page?: number; aksi?: string; entitas?: string }) {
  const sp = new URLSearchParams()
  if (params.aksi) sp.set("aksi", params.aksi)
  if (params.entitas) sp.set("entitas", params.entitas)
  if (params.page && params.page > 1) sp.set("page", String(params.page))
  const qs = sp.toString()
  return qs ? `/admin/audit?${qs}` : "/admin/audit"
}

export default function AdminAuditPage({ searchParams }: AdminAuditPageProps) {
  return (
    <React.Suspense fallback={<AdminAuditFallback />}>
      <AdminAuditContent searchParams={searchParams} />
    </React.Suspense>
  )
}

async function AdminAuditContent({ searchParams }: AdminAuditPageProps) {
  const resolvedParams = await searchParams
  const parsedPage = Number.parseInt(resolvedParams.page ?? "1", 10)
  const currentPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1
  const aksiFilter = resolvedParams.aksi?.trim() || ""
  const entitasFilter = resolvedParams.entitas?.trim() || ""

  const from = (currentPage - 1) * PAGE_SIZE
  const to = from + PAGE_SIZE - 1

  const supabase = await createClient()

  let query = supabase
    .from("audit_logs")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })

  if (aksiFilter) {
    query = query.eq("aksi", aksiFilter)
  }
  if (entitasFilter) {
    query = query.eq("entitas", entitasFilter)
  }

  const { data: logs, count, error: logsError } = await query.range(from, to)

  // Resolve actor display names for non-null user_ids
  const actorMap = new Map<string, { nama: string; nim: string | null }>()
  if (logs && logs.length > 0) {
    const actorIds = Array.from(
      new Set(logs.map((l) => l.user_id).filter((id): id is string => Boolean(id)))
    )
    if (actorIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, nama, nim")
        .in("id", actorIds)

      profiles?.forEach((p) => {
        actorMap.set(p.id, { nama: p.nama, nim: p.nim })
      })
    }
  }

  const totalCount = count ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-300">
      <div className="pb-2 border-b">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Audit Log Sistem</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Riwayat append-only perubahan kriteria, bobot, status periode, verifikasi, dan eksekusi
          perhitungan ELECTRE
        </p>
      </div>

      <Card className="shadow-2xs">
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-primary font-semibold text-sm">
                <ScrollText className="size-4" />
                <span>Aktivitas Tercatat</span>
              </div>
              <CardTitle className="text-lg">Catatan Audit Keamanan</CardTitle>
              <CardDescription>
                Tabel ini bersifat append-only di level database (RLS mencegah
                modifikasi/penghapusan). Total cocok: {totalCount} entri.
              </CardDescription>
            </div>
          </div>

          {/* Filter Form */}
          <form
            method="GET"
            action="/admin/audit"
            className="flex flex-wrap items-end gap-3 pt-2 border-t"
          >
            <div className="space-y-1">
              <label htmlFor="audit-filter-aksi" className="text-xs font-medium text-muted-foreground block">
                Filter Aksi
              </label>
              <select
                id="audit-filter-aksi"
                name="aksi"
                defaultValue={aksiFilter}
                className="h-9 rounded-md border bg-background px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {AKSI_OPTIONS.map((opt) => (
                  <option key={opt.value || "all"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="audit-filter-entitas" className="text-xs font-medium text-muted-foreground block">
                Filter Entitas
              </label>
              <select
                id="audit-filter-entitas"
                name="entitas"
                defaultValue={entitasFilter}
                className="h-9 rounded-md border bg-background px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ENTITAS_OPTIONS.map((opt) => (
                  <option key={opt.value || "all"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Filter className="size-3.5" />
              Terapkan
            </button>

            {(aksiFilter || entitasFilter) && (
              <Link
                href="/admin/audit"
                className="inline-flex h-9 items-center rounded-md border px-3 text-xs font-medium hover:bg-muted transition-colors"
              >
                Reset
              </Link>
            )}
          </form>
        </CardHeader>

        <CardContent className="space-y-4">
          {logsError ? (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
            >
              <AlertTriangle className="size-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Gagal memuat catatan audit log</p>
                <p className="text-xs opacity-90">{logsError.message}</p>
              </div>
            </div>
          ) : logs && logs.length > 0 ? (
            <>
              <div className="divide-y border rounded-lg overflow-hidden">
                {logs.map((log) => {
                  const isInsert = log.aksi === "INSERT"
                  const isUpdate =
                    log.aksi === "UPDATE" ||
                    log.aksi === "TRANSITION_STATUS" ||
                    log.aksi === "OFFICIAL_CALCULATION_RUN" ||
                    log.aksi === "SEND_PUBLICATION_NOTIFICATIONS"
                  const actor = log.user_id ? actorMap.get(log.user_id) : undefined
                  const actorLabel = !log.user_id
                    ? "Sistem / Trigger"
                    : actor?.nama
                    ? `${actor.nama}${actor.nim ? ` (${actor.nim})` : ""}`
                    : `Pengguna (${log.user_id.slice(0, 8)}...)`

                  return (
                    <div
                      key={log.id}
                      className="p-4 space-y-2 hover:bg-muted/30 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                              isInsert
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                : isUpdate
                                ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                                : "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"
                            }`}
                          >
                            {log.aksi}
                          </span>
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {log.entitas}
                          </span>
                          {log.entitas_id && (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              ID: {log.entitas_id.slice(0, 8)}...
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
                            <User className="size-3.5 text-muted-foreground" />
                            {actorLabel}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="size-3.5" />
                            {new Date(log.created_at).toLocaleString("id-ID")}
                          </span>
                        </div>
                      </div>

                      {/* Diff visualization */}
                      {(log.sebelum || log.sesudah) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono pt-1">
                          {log.sebelum && (
                            <AuditPayloadCollapsible
                              label="SEBELUM"
                              data={log.sebelum}
                              variant="before"
                            />
                          )}
                          {log.sesudah && (
                            <AuditPayloadCollapsible
                              label="SESUDAH"
                              data={log.sesudah}
                              variant="after"
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-muted-foreground">
                  <span>
                    Halaman {currentPage} dari {totalPages} ({totalCount} entri)
                  </span>
                  <div className="flex items-center gap-2">
                    {currentPage > 1 ? (
                      <Link
                        href={buildAuditUrl({
                          page: currentPage - 1,
                          aksi: aksiFilter,
                          entitas: entitasFilter,
                        })}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-medium text-foreground hover:bg-muted transition-colors"
                      >
                        <ChevronLeft className="size-3.5" />
                        Sebelumnya
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 opacity-50 cursor-not-allowed">
                        <ChevronLeft className="size-3.5" />
                        Sebelumnya
                      </span>
                    )}

                    {currentPage < totalPages ? (
                      <Link
                        href={buildAuditUrl({
                          page: currentPage + 1,
                          aksi: aksiFilter,
                          entitas: entitasFilter,
                        })}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-medium text-foreground hover:bg-muted transition-colors"
                      >
                        Berikutnya
                        <ChevronRight className="size-3.5" />
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 opacity-50 cursor-not-allowed">
                        Berikutnya
                        <ChevronRight className="size-3.5" />
                      </span>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-8 text-sm text-muted-foreground space-y-2">
              <ShieldAlert className="size-8 mx-auto text-muted-foreground/60" />
              <p>
                {aksiFilter || entitasFilter
                  ? "Tidak ada catatan audit yang sesuai dengan filter yang dipilih."
                  : "Belum ada rekaman audit log. Aktivitas akan dicatat secara otomatis melalui PostgreSQL database trigger."}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function AdminAuditFallback() {
  return (
    <div className="space-y-6">
      <div className="space-y-2 border-b pb-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-full max-w-2xl" />
      </div>
      <div className="space-y-4 rounded-lg border bg-card p-6">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-full max-w-xl" />
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full" />
        ))}
      </div>
    </div>
  )
}
