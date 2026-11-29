import * as React from "react"
import { notFound } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { Skeleton } from "@/components/ui/skeleton"
import { ResultsDashboard, CalculationRunMeta } from "./results-dashboard"
import { CandidateDetailData, CriterionInfo } from "./candidate-radar-dialog"
import { alignMatrixToIds } from "./matrix-utils"

interface ResultsPageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ runId?: string }>
}

export default function AdminResultsPage({ params, searchParams }: ResultsPageProps) {
  return (
    <React.Suspense fallback={<ResultsPageSkeleton />}>
      <AdminResultsContent params={params} searchParams={searchParams} />
    </React.Suspense>
  )
}

async function AdminResultsContent({ params, searchParams }: ResultsPageProps) {
  const { id: periodId } = await params
  const { runId: requestedRunId } = await searchParams

  const supabase = await createClient()

  // Fetch period and calculation runs concurrently
  const [
    { data: period, error: periodErr },
    { data: rawRuns },
  ] = await Promise.all([
    supabase
      .from("scholarship_periods")
      .select("id, nama, kuota, status, tgl_tutup")
      .eq("id", periodId)
      .single(),
    supabase
      .from("calculation_runs")
      .select("id, tipe, created_at, dijalankan_oleh")
      .eq("period_id", periodId)
      .order("created_at", { ascending: false }),
  ])

  if (periodErr || !period) {
    notFound()
  }

  const runs: CalculationRunMeta[] = (rawRuns || []).map((r) => ({
    id: r.id,
    tipe: r.tipe as "official" | "simulation",
    created_at: r.created_at,
    dijalankan_oleh: r.dijalankan_oleh,
  }))

  if (runs.length === 0) {
    return (
      <ResultsDashboard
        period={period}
        runs={[]}
        selectedRunId=""
        runData={null}
      />
    )
  }

  // Determine active run
  let targetRunId = requestedRunId
  if (!targetRunId || !runs.some((r) => r.id === targetRunId)) {
    // Prefer official run first
    const officialRun = runs.find((r) => r.tipe === "official")
    targetRunId = officialRun ? officialRun.id : runs[0].id
  }

  // 4. Fetch full calculation run details
  const { data: targetRun } = await supabase
    .from("calculation_runs")
    .select("*")
    .eq("id", targetRunId)
    .single()

  if (!targetRun) {
    return (
      <ResultsDashboard
        period={period}
        runs={runs}
        selectedRunId=""
        runData={null}
      />
    )
  }

  // Parse snapshots
  const snapshotKriteria = (targetRun.snapshot_kriteria as Array<{
    id: string
    nama: string
    tipe: "benefit" | "cost"
    bobot: number
  }>) || []

  const snapshotSkala = (targetRun.snapshot_skala as Array<{
    criteria_id: string
    skor: number
  }>) || []

  const maxScaleByCriterion = new Map<string, number>()
  for (const scale of snapshotSkala) {
    const skor = Number(scale.skor)
    if (!Number.isFinite(skor) || skor <= 0) continue
    const prev = maxScaleByCriterion.get(scale.criteria_id) ?? 0
    if (skor > prev) maxScaleByCriterion.set(scale.criteria_id, skor)
  }

  const criteria: CriterionInfo[] = snapshotKriteria.map((c) => ({
    id: c.id,
    name: c.nama,
    type: c.tipe,
    weight: c.bobot,
    maxScore: maxScaleByCriterion.get(c.id),
  }))

  const snapshotThreshold = (targetRun.snapshot_threshold as {
    threshold_c?: number
    threshold_d?: number
    cutoff_net_score?: number
    total_passed?: number
  }) || {}

  const hasilMatriks = (targetRun.hasil_matriks as {
    concordanceMatrix?: unknown
    discordanceMatrix?: unknown
    aggregateDominanceMatrix?: unknown
    cutoffNetScore?: number
    totalPassed?: number
  }) || {}
  const snapshotInput = (targetRun.snapshot_input as Array<{
    id: string
    name: string
    scores: Record<string, number>
    metadata?: { ipk?: number; penghasilan?: number; submittedAt?: string }
  }>) || []
  const snapshotInputIds = snapshotInput.map((input) => input.id)

  // 5. Fetch applicants data and results
  // Fetch calculation_results if available
  const { data: rawResults } = await supabase
    .from("calculation_results")
    .select("application_id, dominasi, didominasi, net_score, ranking, lolos")
    .eq("run_id", targetRun.id)
    .order("ranking", { ascending: true })

  let rankings: CandidateDetailData[] = []

  if (rawResults && rawResults.length > 0) {
    const appIds = rawResults.map((r) => r.application_id)

    // Fetch applications and profiles
    const { data: apps } = await supabase
      .from("applications")
      .select("id, user_id, submitted_at")
      .in("id", appIds)

    const userIds = (apps || []).map((a) => a.user_id)
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, nama, nim, prodi")
      .in("id", userIds)

    const profileMap = new Map((profiles || []).map((p) => [p.id, p]))
    const appUserMap = new Map((apps || []).map((a) => [a.id, a.user_id]))
    const appSubmittedMap = new Map((apps || []).map((a) => [a.id, a.submitted_at]))

    // Fetch application values for criteria scores
    const { data: appValues } = await supabase
      .from("application_values")
      .select("application_id, criteria_id, nilai_mentah, skor")
      .in("application_id", appIds)

    rankings = rawResults.map((res, idx) => {
      const userId = appUserMap.get(res.application_id) || ""
      const profile = profileMap.get(userId)
      const thisVals = (appValues || []).filter((v) => v.application_id === res.application_id)

      const scores: Record<string, number> = {}
      const rawScores: Record<string, number | null> = {}

      for (const v of thisVals) {
        scores[v.criteria_id] = Number(v.skor ?? 0)
        rawScores[v.criteria_id] = v.nilai_mentah !== null ? Number(v.nilai_mentah) : null
      }

      return {
        id: res.application_id,
        userId,
        name: profile?.nama || `Pelamar #${idx + 1}`,
        nim: profile?.nim || "-",
        prodi: profile?.prodi || "-",
        ranking: res.ranking,
        dominasi: res.dominasi,
        didominasi: res.didominasi,
        netScore: res.net_score,
        passed: res.lolos,
        scores,
        rawValues: rawScores,
        metadata: {
          submittedAt: appSubmittedMap.get(res.application_id) || undefined,
        },
      }
    })
  } else {
    // If simulation run without calculation_results rows, fallback to snapshot_input
    rankings = snapshotInput.map((input, idx) => {
      return {
        id: input.id,
        userId: "",
        name: input.name,
        nim: "-",
        prodi: "-",
        ranking: idx + 1,
        dominasi: 0,
        didominasi: 0,
        netScore: 0,
        passed: idx < period.kuota,
        scores: input.scores,
        rawValues: {},
        metadata: input.metadata,
      }
    })
  }

  const rankingIds = rankings.map((ranking) => ranking.id)
  const alternativeIndexMap = Object.fromEntries(
    rankingIds.map((id, index) => [id, index])
  )
  const concordanceMatrix = alignMatrixToIds(
    hasilMatriks.concordanceMatrix,
    rankingIds,
    snapshotInputIds
  )
  const discordanceMatrix = alignMatrixToIds(
    hasilMatriks.discordanceMatrix,
    rankingIds,
    snapshotInputIds
  )
  const aggregateDominanceMatrix = alignMatrixToIds(
    hasilMatriks.aggregateDominanceMatrix,
    rankingIds,
    snapshotInputIds
  )

  // Calculate average criteria scores across all candidates
  const averageCriteriaScores: Record<string, number> = {}
  if (rankings.length > 0) {
    for (const c of criteria) {
      const total = rankings.reduce((acc, curr) => acc + (curr.scores[c.id] ?? 0), 0)
      averageCriteriaScores[c.id] = total / rankings.length
    }
  }

  // Cutoff net score
  const passedCandidates = rankings.filter((r) => r.passed)
  const cutoffNetScore =
    hasilMatriks.cutoffNetScore ??
    snapshotThreshold.cutoff_net_score ??
    (passedCandidates.length > 0
      ? passedCandidates[passedCandidates.length - 1].netScore
      : rankings[0]?.netScore ?? 0)

  const runData = {
    runId: targetRun.id,
    tipe: targetRun.tipe as "official" | "simulation",
    createdAt: targetRun.created_at,
    thresholdC: snapshotThreshold.threshold_c ?? 0.5,
    thresholdD: snapshotThreshold.threshold_d ?? 0.5,
    cutoffNetScore,
    totalPassed: passedCandidates.length,
    totalApplicants: rankings.length,
    criteria,
    rankings,
    averageCriteriaScores,
    concordanceMatrix,
    discordanceMatrix,
    aggregateDominanceMatrix,
    alternativeIndexMap,
  }

  return (
    <ResultsDashboard
      period={period}
      runs={runs}
      selectedRunId={targetRunId}
      runData={runData}
    />
  )
}

function ResultsPageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-44" />
        </div>
        <Skeleton className="h-10 w-48" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="space-y-3 rounded-xl border bg-card p-5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-8 w-20" />
          </div>
        ))}
      </div>
      <div className="space-y-4 rounded-xl border bg-card p-5">
        <Skeleton className="h-6 w-48" />
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    </div>
  )
}
