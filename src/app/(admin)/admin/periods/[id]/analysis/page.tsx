import * as React from "react"
import { notFound } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { SensitivityDashboard } from "./sensitivity-dashboard"

interface AnalysisPageProps {
  params: Promise<{ id: string }>
}

export default function AdminAnalysisPage({ params }: AnalysisPageProps) {
  return (
    <React.Suspense fallback={<AnalysisPageFallback />}>
      <AdminAnalysisContent params={params} />
    </React.Suspense>
  )
}

async function AdminAnalysisContent({ params }: AnalysisPageProps) {
  const { id: periodId } = await params
  const supabase = await createClient()

  // Fetch period and official calculation run concurrently
  const [
    { data: period, error: periodErr },
    { data: officialRun },
  ] = await Promise.all([
    supabase
      .from("scholarship_periods")
      .select(
        "id, nama, kuota, status, threshold_c_mode, threshold_c, threshold_d_mode, threshold_d, tie_break_rules"
      )
      .eq("id", periodId)
      .single(),
    supabase
      .from("calculation_runs")
      .select("id, snapshot_kriteria, created_at")
      .eq("period_id", periodId)
      .eq("tipe", "official")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  if (periodErr || !period) {
    notFound()
  }

  if (!officialRun) {
    return (
      <SensitivityDashboard
        period={{
          id: period.id,
          nama: period.nama,
          kuota: period.kuota,
          status: period.status,
          threshold_c_mode: period.threshold_c_mode,
          threshold_c: period.threshold_c !== null ? Number(period.threshold_c) : null,
          threshold_d_mode: period.threshold_d_mode,
          threshold_d: period.threshold_d !== null ? Number(period.threshold_d) : null,
          tie_break_rules: Array.isArray(period.tie_break_rules)
            ? (period.tie_break_rules as string[])
            : undefined,
        }}
        officialRun={null}
        criteria={[]}
        alternatives={[]}
      />
    )
  }

  // Parse snapshot kriteria
  const snapshotKriteria =
    (officialRun.snapshot_kriteria as Array<{
      id: string
      nama: string
      tipe: "benefit" | "cost"
      bobot: number
    }>) || []

  const criteria = snapshotKriteria.map((c) => ({
    id: c.id,
    name: c.nama,
    type: c.tipe,
    weight: c.bobot,
  }))

  // 4. Fetch official calculation results
  const { data: rawResults } = await supabase
    .from("calculation_results")
    .select("application_id, dominasi, didominasi, net_score, ranking, lolos")
    .eq("run_id", officialRun.id)
    .order("ranking", { ascending: true })

  const appIds = (rawResults || []).map((r) => r.application_id)

  // Fetch applications and profiles
  const { data: apps } = appIds.length
    ? await supabase
        .from("applications")
        .select("id, user_id, submitted_at")
        .in("id", appIds)
    : { data: [] }

  const userIds = (apps || []).map((a) => a.user_id)
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("id, nama, nim, prodi").in("id", userIds)
    : { data: [] }

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]))
  const appUserMap = new Map((apps || []).map((a) => [a.id, a.user_id]))
  const appSubmittedMap = new Map((apps || []).map((a) => [a.id, a.submitted_at]))

  // Fetch application values for criteria scores
  const { data: appValues } = appIds.length
    ? await supabase
        .from("application_values")
        .select("application_id, criteria_id, nilai_mentah, skor")
        .in("application_id", appIds)
    : { data: [] }

  const alternatives = (rawResults || []).map((res) => {
    const userId = appUserMap.get(res.application_id) || ""
    const profile = profileMap.get(userId)
    const thisVals = (appValues || []).filter((v) => v.application_id === res.application_id)

    const scores: Record<string, number> = {}
    let ipkVal: number | undefined
    let penghasilanVal: number | undefined

    for (const v of thisVals) {
      scores[v.criteria_id] = Number(v.skor ?? 0)
      const crit = criteria.find((c) => c.id === v.criteria_id)
      const critNameLower = (crit?.name || "").toLowerCase()

      if (critNameLower.includes("ipk") || critNameLower.includes("indeks prestasi")) {
        ipkVal = v.nilai_mentah !== null ? Number(v.nilai_mentah) : undefined
      }
      if (critNameLower.includes("penghasilan") || critNameLower.includes("gaji")) {
        penghasilanVal = v.nilai_mentah !== null ? Number(v.nilai_mentah) : undefined
      }
    }

    return {
      id: res.application_id,
      name: profile?.nama || `Pelamar ${res.application_id.slice(0, 6)}`,
      nim: profile?.nim || "-",
      prodi: profile?.prodi || "-",
      scores,
      officialRank: res.ranking,
      officialPassed: res.lolos,
      officialNetScore: res.net_score,
      metadata: {
        ipk: ipkVal,
        penghasilan: penghasilanVal,
        submittedAt: appSubmittedMap.get(res.application_id) || undefined,
      },
    }
  })

  return (
    <SensitivityDashboard
      period={{
        id: period.id,
        nama: period.nama,
        kuota: period.kuota,
        status: period.status,
        threshold_c_mode: period.threshold_c_mode,
        threshold_c: period.threshold_c !== null ? Number(period.threshold_c) : null,
        threshold_d_mode: period.threshold_d_mode,
        threshold_d: period.threshold_d !== null ? Number(period.threshold_d) : null,
        tie_break_rules: Array.isArray(period.tie_break_rules)
          ? (period.tie_break_rules as string[])
          : undefined,
      }}
      officialRun={{
        id: officialRun.id,
        createdAt: officialRun.created_at,
      }}
      criteria={criteria}
      alternatives={alternatives}
    />
  )
}

function AnalysisPageFallback() {
  return (
    <div className="space-y-6 pb-20" aria-busy="true">
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 w-44 rounded-lg" />
        <Skeleton className="h-9 w-52 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5">
          <Card className="shadow-2xs">
            <CardHeader className="space-y-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-3.5 w-64 max-w-full" />
            </CardHeader>
            <CardContent className="space-y-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="space-y-2">
                  <div className="flex justify-between">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-12" />
                  </div>
                  <Skeleton className="h-2.5 w-full rounded-full" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-7">
          <Card className="shadow-2xs">
            <CardHeader className="space-y-2">
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-72 w-full rounded-lg" />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
