"use client"

import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { StatusBadge } from "@/components/status-badge"
import { Badge } from "@/components/ui/badge"
import { CandidateDetailData, CriterionInfo } from "./candidate-radar-dialog"
import { ArrowRight, CheckCircle2, XCircle, HelpCircle } from "lucide-react"

interface CandidateComparisonDialogProps {
  candidates: CandidateDetailData[]
  criteria: CriterionInfo[]
  open: boolean
  onOpenChange: (open: boolean) => void
  thresholdC: number
  thresholdD: number
  concordanceMatrix?: number[][]
  discordanceMatrix?: number[][]
  aggregateDominanceMatrix?: number[][]
  alternativeIndexMap?: Record<string, number>
}

export function CandidateComparisonDialog({
  candidates,
  criteria,
  open,
  onOpenChange,
  thresholdC,
  thresholdD,
  concordanceMatrix,
  discordanceMatrix,
  aggregateDominanceMatrix,
  alternativeIndexMap = {},
}: CandidateComparisonDialogProps) {
  if (candidates.length < 2) return null

  // Pairwise dominance calculation
  const getPairwiseRelation = (candA: CandidateDetailData, candB: CandidateDetailData) => {
    const idxA = alternativeIndexMap[candA.id]
    const idxB = alternativeIndexMap[candB.id]

    if (
      idxA === undefined ||
      idxB === undefined ||
      !aggregateDominanceMatrix ||
      !concordanceMatrix ||
      !discordanceMatrix
    ) {
      return null
    }

    const cAB = concordanceMatrix[idxA]?.[idxB]
    const dAB = discordanceMatrix[idxA]?.[idxB]
    const eAB = aggregateDominanceMatrix[idxA]?.[idxB]

    const cBA = concordanceMatrix[idxB]?.[idxA]
    const dBA = discordanceMatrix[idxB]?.[idxA]
    const eBA = aggregateDominanceMatrix[idxB]?.[idxA]

    if (
      cAB === undefined ||
      dAB === undefined ||
      eAB === undefined ||
      cBA === undefined ||
      dBA === undefined ||
      eBA === undefined
    ) {
      return null
    }

    return {
      aDominatesB: eAB === 1,
      bDominatesA: eBA === 1,
      aConcordant: cAB >= thresholdC,
      aNonDiscordant: dAB <= thresholdD,
      bConcordant: cBA >= thresholdC,
      bNonDiscordant: dBA <= thresholdD,
      cABText: cAB.toFixed(3),
      dABText: dAB.toFixed(3),
      cBAText: cBA.toFixed(3),
      dBAText: dBA.toFixed(3),
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="border-b pb-4">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-xl font-bold flex items-center gap-2">
                Komparasi Berdampingan Pelamar
              </DialogTitle>
              <DialogDescription className="text-xs">
                Perbandingan mendalam antar {candidates.length} kandidat berdasarkan kriteria dan relasi outranking ELECTRE I
              </DialogDescription>
            </div>
            <div className="text-right text-xs text-muted-foreground hidden sm:block">
              Threshold: <span className="font-mono font-medium">c = {thresholdC.toFixed(3)}</span> |{" "}
              <span className="font-mono font-medium">d = {thresholdD.toFixed(3)}</span>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6 pt-2">
          {/* Candidates Header Grid */}
          <div
            className={`grid gap-4 ${
              candidates.length === 2 ? "grid-cols-2" : "grid-cols-3"
            }`}
          >
            {candidates.map((cand, idx) => (
              <div
                key={cand.id}
                className="p-4 rounded-xl border bg-muted/20 relative overflow-hidden space-y-2"
              >
                <div className="flex items-center justify-between">
                  <Badge variant="outline" className="text-xs font-bold">
                    Kandidat {String.fromCharCode(65 + idx)}
                  </Badge>
                  <StatusBadge status={cand.passed ? "passed" : "not_passed"} size="sm" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-foreground line-clamp-1">{cand.name}</h4>
                  <p className="text-xs text-muted-foreground">NIM: {cand.nim || "-"}</p>
                </div>
                <div className="pt-2 border-t grid grid-cols-2 gap-2 text-center">
                  <div className="bg-background rounded-lg p-1.5 border">
                    <span className="text-[10px] text-muted-foreground block">Peringkat</span>
                    <span className="text-sm font-bold text-foreground">#{cand.ranking}</span>
                  </div>
                  <div className="bg-background rounded-lg p-1.5 border">
                    <span className="text-[10px] text-muted-foreground block">Net Score</span>
                    <span className="text-sm font-black text-primary">
                      {cand.netScore > 0 ? `+${cand.netScore}` : cand.netScore}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Pairwise Dominance Analysis (ELECTRE Outranking) */}
          <div className="rounded-xl border bg-card p-4 space-y-3">
            <h4 className="text-sm font-bold flex items-center gap-2">
              <HelpCircle className="size-4 text-primary" />
              Analisis Relasi Outranking Antar Kandidat
            </h4>
            <p className="text-xs text-muted-foreground">
              Menjelaskan apakah salah satu kandidat secara agregat mengeliminasi/mendominasi kandidat lain berdasarkan matriks dominasi E
            </p>

            <div className="space-y-3 pt-1">
              {!concordanceMatrix?.length ||
              !discordanceMatrix?.length ||
              !aggregateDominanceMatrix?.length ? (
                <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Data matriks perbandingan belum tersedia.
                </p>
              ) : (
                  <>
                    {candidates.map((candA, i) =>
                      candidates.slice(i + 1).map((candB) => {
                        const rel = getPairwiseRelation(candA, candB)
                        if (!rel) return null

                        const labelA = candA.name.split(" ")[0]
                        const labelB = candB.name.split(" ")[0]

                        return (
                          <div
                            key={`${candA.id}-${candB.id}`}
                            className="p-3.5 rounded-lg border bg-muted/30 text-xs space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-sm">
                              <span className="text-primary flex items-center gap-1.5">
                                {candA.name} <ArrowRight className="size-3.5" /> {candB.name}
                              </span>
                              <div>
                                {rel.aDominatesB && !rel.bDominatesA && (
                                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">
                                    {labelA} Mendominasi {labelB}
                                  </Badge>
                                )}
                                {!rel.aDominatesB && rel.bDominatesA && (
                                  <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">
                                    {labelB} Mendominasi {labelA}
                                  </Badge>
                                )}
                                {rel.aDominatesB && rel.bDominatesA && (
                                  <Badge variant="outline" className="border-amber-500 text-amber-600">
                                    Saling Mendominasi
                                  </Badge>
                                )}
                                {!rel.aDominatesB && !rel.bDominatesA && (
                                  <Badge variant="secondary" className="text-muted-foreground">
                                    Tidak Ada Dominasi Langsung
                                  </Badge>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-muted-foreground text-[11px]">
                              <div className="p-2 rounded bg-background border flex items-center justify-between">
                                <span>
                                  {labelA} → {labelB}: Concordance: <b className="text-foreground">{rel.cABText}</b> (≥ {thresholdC.toFixed(3)}? {rel.aConcordant ? "Ya" : "Tidak"}), Discordance: <b className="text-foreground">{rel.dABText}</b> (≤ {thresholdD.toFixed(3)}? {rel.aNonDiscordant ? "Ya" : "Tidak"})
                                </span>
                                {rel.aDominatesB ? (
                                  <CheckCircle2 className="size-4 text-emerald-600 shrink-0 ml-2" />
                                ) : (
                                  <XCircle className="size-4 text-muted-foreground shrink-0 ml-2" />
                                )}
                              </div>

                              <div className="p-2 rounded bg-background border flex items-center justify-between">
                                <span>
                                  {labelB} → {labelA}: Concordance: <b className="text-foreground">{rel.cBAText}</b> (≥ {thresholdC.toFixed(3)}? {rel.bConcordant ? "Ya" : "Tidak"}), Discordance: <b className="text-foreground">{rel.dBAText}</b> (≤ {thresholdD.toFixed(3)}? {rel.bNonDiscordant ? "Ya" : "Tidak"})
                                </span>
                                {rel.bDominatesA ? (
                                  <CheckCircle2 className="size-4 text-emerald-600 shrink-0 ml-2" />
                                ) : (
                                  <XCircle className="size-4 text-muted-foreground shrink-0 ml-2" />
                                )}
                              </div>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </>
              )}
            </div>
          </div>

          {/* Criteria Score Comparison Matrix */}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Tabel Komparasi Skor Kriteria</h4>
            <div className="rounded-lg border overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 border-b">
                  <tr className="text-muted-foreground text-left font-medium">
                    <th className="py-2.5 px-3">Kriteria & Bobot</th>
                    {candidates.map((cand, idx) => (
                      <th key={cand.id} className="py-2.5 px-3 text-center">
                        <div className="font-bold text-foreground">
                          {cand.name.split(" ")[0]} ({String.fromCharCode(65 + idx)})
                        </div>
                        <div className="text-[10px] text-muted-foreground font-normal">
                          Skor Skala
                        </div>
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-center">Kandidat Unggul</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {criteria.map((c) => {
                    const scores = candidates.map((cand) => cand.scores[c.id] ?? 0)
                    const maxScore = Math.max(...scores)
                    const minScore = Math.min(...scores)
                    const isAllEqual = scores.every((s) => s === scores[0])
                    const critMax =
                      typeof c.maxScore === "number" && c.maxScore > 0
                        ? c.maxScore
                        : Math.max(...scores, 5)

                    // Cost criteria follow raw scale direction (smaller score = better); benefit = larger score
                    const bestScore = c.type === "cost" ? minScore : maxScore
                    const worstScore = c.type === "cost" ? maxScore : minScore
                    const bestIndices = isAllEqual
                      ? []
                      : scores.reduce<number[]>(
                          (acc, s, idx) => (s === bestScore ? [...acc, idx] : acc),
                          []
                        )

                    return (
                      <tr key={c.id} className="hover:bg-muted/20 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-foreground">{c.name}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {c.type === "benefit" ? "Benefit" : "Cost"} • {c.weight}%
                          </div>
                        </td>

                        {candidates.map((cand) => {
                          const score = cand.scores[c.id] ?? 0
                          const isBest = !isAllEqual && score === bestScore
                          const isWorst = !isAllEqual && score === worstScore

                          return (
                            <td
                              key={cand.id}
                              className={`py-2.5 px-3 text-center font-bold ${
                                isBest
                                  ? "text-emerald-600 bg-emerald-50/30 dark:bg-emerald-950/20"
                                  : isWorst
                                  ? "text-rose-600"
                                  : "text-foreground"
                              }`}
                            >
                              {score} / {critMax}
                            </td>
                          )
                        })}

                        <td className="py-2.5 px-3 text-center font-medium">
                          {isAllEqual ? (
                            <span className="text-muted-foreground text-[11px]">Seimbang</span>
                          ) : (
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              {bestIndices.length > 1 && (
                                <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                  Seri:
                                </span>
                              )}
                              {bestIndices.map((idx) => (
                                <Badge
                                  key={candidates[idx]?.id ?? idx}
                                  variant="outline"
                                  className="text-emerald-700 border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20 text-[10px]"
                                >
                                  Kandidat {String.fromCharCode(65 + idx)} (
                                  {candidates[idx]?.name.split(" ")[0]})
                                </Badge>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
