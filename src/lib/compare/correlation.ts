import { SpearmanCorrelation } from "./types"

/**
 * Calculates Spearman's Rank Correlation Coefficient (r_s) between two sets of rankings
 * Formula: r_s = 1 - (6 * sum(d_i^2)) / (n * (n^2 - 1))
 */
export function calculateSpearmanCorrelation(
  rankingsA: Array<{ id: string; ranking: number }>,
  rankingsB: Array<{ id: string; ranking: number }>
): SpearmanCorrelation {
  const rankAById = new Map(rankingsA.map((item) => [item.id, item.ranking]))
  const rankBById = new Map(rankingsB.map((item) => [item.id, item.ranking]))
  const sharedIds = [...rankAById.keys()].filter((id) => rankBById.has(id))
  const n = sharedIds.length

  if (n < 2) {
    return {
      coefficient: 0,
      interpretation: "Tidak dapat dihitung (kurang dari dua alternatif yang sama)",
    }
  }

  const averageRanks = (values: number[]) => {
    const sorted = values
      .map((value, index) => ({ value, index }))
      .sort((a, b) => a.value - b.value)
    const result = Array<number>(values.length)

    for (let start = 0; start < sorted.length;) {
      let end = start + 1
      while (end < sorted.length && sorted[end].value === sorted[start].value) end++
      const averageRank = ((start + 1) + end) / 2
      for (let index = start; index < end; index++) {
        result[sorted[index].index] = averageRank
      }
      start = end
    }

    return result
  }

  const valuesA = sharedIds.map((id) => rankAById.get(id)!)
  const valuesB = sharedIds.map((id) => rankBById.get(id)!)
  const ranksA = averageRanks(valuesA)
  const ranksB = averageRanks(valuesB)
  const meanA = ranksA.reduce((sum, rank) => sum + rank, 0) / n
  const meanB = ranksB.reduce((sum, rank) => sum + rank, 0) / n
  let covariance = 0
  let varianceA = 0
  let varianceB = 0

  for (let index = 0; index < n; index++) {
    const centeredA = ranksA[index] - meanA
    const centeredB = ranksB[index] - meanB
    covariance += centeredA * centeredB
    varianceA += centeredA * centeredA
    varianceB += centeredB * centeredB
  }

  const denominator = Math.sqrt(varianceA * varianceB)
  if (denominator === 0) {
    return {
      coefficient: 0,
      interpretation: "Tidak dapat dihitung (peringkat tidak bervariasi)",
    }
  }

  const coefficient = Number((covariance / denominator).toFixed(3))

  let interpretation = "Tidak Berkorelasi"
  const absCoeff = Math.abs(coefficient)

  if (absCoeff >= 0.8) {
    interpretation = "Korelasi Sangat Kuat"
  } else if (absCoeff >= 0.6) {
    interpretation = "Korelasi Kuat"
  } else if (absCoeff >= 0.4) {
    interpretation = "Korelasi Sedang"
  } else if (absCoeff >= 0.2) {
    interpretation = "Korelasi Lemah"
  } else {
    interpretation = "Sangat Lemah / Tidak Terkorelasi"
  }

  return {
    coefficient,
    interpretation,
  }
}
