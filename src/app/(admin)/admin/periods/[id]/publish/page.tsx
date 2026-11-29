import * as React from "react"
import { notFound } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { PublishView } from "./publish-view"

interface PublishPageProps {
  params: Promise<{ id: string }>
}

export default function AdminPublishPage({ params }: PublishPageProps) {
  return (
    <React.Suspense fallback={<PublishPageFallback />}>
      <AdminPublishContent params={params} />
    </React.Suspense>
  )
}

async function AdminPublishContent({ params }: PublishPageProps) {
  const { id: periodId } = await params
  const supabase = await createClient()

  // Preconditions check: fetch period, criteria, application counts, and latest run concurrently
  const [
    { data: period, error: periodErr },
    { data: criteria },
    { count: unverifiedCount },
    { count: verifiedCount },
    { data: latestRun },
  ] = await Promise.all([
    supabase
      .from("scholarship_periods")
      .select("id, nama, kuota, status")
      .eq("id", periodId)
      .single(),
    supabase
      .from("criteria")
      .select("id, bobot")
      .eq("period_id", periodId),
    supabase
      .from("applications")
      .select("*", { count: "exact", head: true })
      .eq("period_id", periodId)
      .eq("status", "submitted"),
    supabase
      .from("applications")
      .select("*", { count: "exact", head: true })
      .eq("period_id", periodId)
      .in("status", ["verified", "passed", "not_passed"]),
    supabase
      .from("calculation_runs")
      .select("id, created_at, snapshot_kriteria, snapshot_threshold")
      .eq("period_id", periodId)
      .eq("tipe", "official")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  if (periodErr || !period) {
    notFound()
  }

  const totalWeight = (criteria || []).reduce((acc, c) => acc + Number(c.bobot), 0)
  const criteriaValid = Math.abs(totalWeight - 100) < 0.01 && (criteria || []).length > 0
  const allVerified = (unverifiedCount ?? 0) === 0 && (verifiedCount ?? 0) > 0

  const officialRunExists = !!latestRun

  // Calculation results check
  let totalApplicants = 0
  let totalPassed = 0
  let cutoffScore = 0

  if (latestRun) {
    const { data: results } = await supabase
      .from("calculation_results")
      .select("net_score, lolos")
      .eq("run_id", latestRun.id)
      .order("ranking", { ascending: true })

    if (results) {
      totalApplicants = results.length
      const passed = results.filter((r) => r.lolos)
      totalPassed = passed.length
      cutoffScore = passed.length > 0 ? passed[passed.length - 1].net_score : 0
    }
  }

  const hasAwardees = totalPassed > 0

  // 4. Fetch notification logs for this period only
  const { data: rawLogs } = await supabase
    .from("notifications")
    .select("id, user_id, judul, status_kirim, created_at")
    .eq("period_id", periodId)
    .eq("jenis", "result_published")
    .order("created_at", { ascending: false })
    .limit(500)

  const logUserIds = (rawLogs || []).map((l) => l.user_id)
  const { data: profiles } = logUserIds.length
    ? await supabase.from("profiles").select("id, nama, nim").in("id", logUserIds)
    : { data: [] }

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]))

  const notificationLogs = (rawLogs || []).map((log) => {
    const prof = profileMap.get(log.user_id)
    return {
      id: log.id,
      recipientName: prof?.nama || "Mahasiswa",
      recipientNim: prof?.nim || "-",
      judul: log.judul,
      statusKirim: log.status_kirim,
      createdAt: log.created_at,
    }
  })

  return (
    <PublishView
      period={{
        id: period.id,
        nama: period.nama,
        kuota: period.kuota,
        status: period.status,
      }}
      checklist={{
        criteriaValid,
        allVerified,
        officialRunExists,
        hasAwardees,
      }}
      summary={{
        totalApplicants,
        totalPassed,
        cutoffScore,
      }}
      notificationLogs={notificationLogs}
    />
  )
}

function PublishPageFallback() {
  return (
    <div className="space-y-6 pb-20" aria-busy="true">
      <div className="p-4 rounded-xl border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-5 w-64" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-24" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6">
          <Card className="shadow-2xs">
            <CardHeader className="space-y-2">
              <Skeleton className="h-5 w-52" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </CardHeader>
            <CardContent className="space-y-2.5">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-11 w-full rounded-lg" />
              ))}
              <Skeleton className="h-10 w-full mt-4" />
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-6 space-y-4">
          <Card className="shadow-2xs">
            <CardHeader>
              <Skeleton className="h-5 w-56" />
            </CardHeader>
            <CardContent className="grid grid-cols-3 gap-3">
              {Array.from({ length: 3 }, (_, index) => (
                <Skeleton key={index} className="h-16 w-full rounded-lg" />
              ))}
            </CardContent>
          </Card>
          <Card className="shadow-2xs">
            <CardHeader>
              <Skeleton className="h-5 w-48" />
            </CardHeader>
            <CardContent className="space-y-2">
              {Array.from({ length: 3 }, (_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
