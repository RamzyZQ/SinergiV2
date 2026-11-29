import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { generateScholarshipExcel, ExportData } from "@/lib/export/excel"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ periodId: string }> }
) {
  try {
    const { periodId } = await params
    const supabase = await createClient()

    // 1. Verify admin
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return new NextResponse("Unauthorized", { status: 401 })
    }

    const { data: roleData } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle()

    if (!roleData) {
      return new NextResponse("Forbidden", { status: 403 })
    }

    // 2. Fetch period
    const { data: period, error: periodErr } = await supabase
      .from("scholarship_periods")
      .select("id, nama, kuota")
      .eq("id", periodId)
      .single()

    if (periodErr || !period) {
      return new NextResponse("Periode tidak ditemukan", { status: 404 })
    }

    // 3. Fetch latest official run
    const { data: officialRun } = await supabase
      .from("calculation_runs")
      .select("id, snapshot_kriteria, snapshot_threshold, snapshot_input, hasil_matriks")
      .eq("period_id", periodId)
      .eq("tipe", "official")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!officialRun) {
      return new NextResponse("Belum ada kalkulasi resmi untuk periode ini", { status: 400 })
    }

    const snapshotKriteria = (officialRun.snapshot_kriteria as Array<{
      id: string
      nama: string
      tipe: "benefit" | "cost"
      bobot: number
    }>) || []

    const snapshotThreshold = (officialRun.snapshot_threshold as {
      threshold_c?: number
      threshold_d?: number
      cutoff_net_score?: number
    }) || {}

    // 4. Fetch results
    const { data: rawResults } = await supabase
      .from("calculation_results")
      .select("application_id, dominasi, didominasi, net_score, ranking, lolos")
      .eq("run_id", officialRun.id)
      .order("ranking", { ascending: true })

    const appIds = (rawResults || []).map((r) => r.application_id)

    const matrixSnapshot = (officialRun.hasil_matriks as {
      decisionMatrix?: { rowIds?: string[]; matrix?: number[][] }
    } | null)?.decisionMatrix
    const snapshotInput = officialRun.snapshot_input as Array<{
      id: string
      scores: Record<string, number>
    }> | null
    const snapshotScores = new Map<string, Record<string, number>>()

    if (Array.isArray(matrixSnapshot?.rowIds) && Array.isArray(matrixSnapshot.matrix)) {
      matrixSnapshot.rowIds.forEach((applicationId, rowIndex) => {
        const row = matrixSnapshot.matrix?.[rowIndex]
        if (!row) return
        const scores: Record<string, number> = {}
        snapshotKriteria.forEach((criterion, columnIndex) => {
          if (row[columnIndex] !== undefined) {
            scores[criterion.id] = Number(row[columnIndex])
          }
        })
        snapshotScores.set(applicationId, scores)
      })
    }

    if (snapshotScores.size === 0 && Array.isArray(snapshotInput)) {
      for (const applicant of snapshotInput) {
        snapshotScores.set(applicant.id, applicant.scores)
      }
    }

    const { data: apps } = appIds.length
      ? await supabase
          .from("applications")
          .select("id, user_id")
          .in("id", appIds)
      : { data: [] as Array<{ id: string; user_id: string }> }

    const userIds = (apps || []).map((a) => a.user_id)
    const { data: profiles } = userIds.length
      ? await supabase
          .from("profiles")
          .select("id, nama, nim, prodi")
          .in("id", userIds)
      : { data: [] as Array<{ id: string; nama: string | null; nim: string | null; prodi: string | null }> }

    const profileMap = new Map((profiles || []).map((p) => [p.id, p]))
    const appUserMap = new Map((apps || []).map((a) => [a.id, a.user_id]))

    const { data: appValues } = appIds.length && snapshotScores.size < appIds.length
      ? await supabase
          .from("application_values")
          .select("application_id, criteria_id, skor")
          .in("application_id", appIds)
      : { data: [] as Array<{ application_id: string; criteria_id: string; skor: number | null }> }

    const rankings = (rawResults || []).map((res) => {
      const uId = appUserMap.get(res.application_id) || ""
      const prof = profileMap.get(uId)
      const thisVals = (appValues || []).filter((v) => v.application_id === res.application_id)

      const scores: Record<string, number> = { ...(snapshotScores.get(res.application_id) || {}) }
      for (const v of thisVals) {
        if (scores[v.criteria_id] === undefined) {
          scores[v.criteria_id] = Number(v.skor ?? 0)
        }
      }

      return {
        ranking: res.ranking,
        name: prof?.nama || `Pelamar ${res.application_id.slice(0, 6)}`,
        nim: prof?.nim || "-",
        prodi: prof?.prodi || "-",
        dominasi: res.dominasi,
        didominasi: res.didominasi,
        netScore: res.net_score,
        passed: res.lolos,
        scores,
      }
    })

    const passedList = rankings.filter((r) => r.passed)
    const cutoffNetScore =
      snapshotThreshold.cutoff_net_score ??
      (passedList.length > 0 ? passedList[passedList.length - 1].netScore : 0)

    const exportData: ExportData = {
      periodName: period.nama,
      quota: period.kuota,
      thresholdC: snapshotThreshold.threshold_c ?? 0.5,
      thresholdD: snapshotThreshold.threshold_d ?? 0.5,
      cutoffNetScore,
      totalPassed: passedList.length,
      totalApplicants: rankings.length,
      criteria: snapshotKriteria.map((c) => ({
        id: c.id,
        name: c.nama,
        type: c.tipe,
        weight: c.bobot,
      })),
      rankings,
    }

    const buffer = await generateScholarshipExcel(exportData)
    const filename = `hasil-beasiswa-${period.nama.toLowerCase().replace(/[^a-z0-9]/g, "-")}.xlsx`

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    })
  } catch (err: unknown) {
    console.error("Error exporting Excel:", err)
    return new NextResponse("Gagal menghasilkan file Excel. Silakan coba lagi.", { status: 500 })
  }
}
