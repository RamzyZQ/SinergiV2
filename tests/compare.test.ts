import { describe, it, expect } from "vitest"
import {
  calculateSAW,
  calculateTOPSIS,
  calculateSpearmanCorrelation,
  CompareCriterion,
  CompareAlternative,
} from "@/lib/compare"

describe("Comparative Methods (SAW & TOPSIS)", () => {
  const criteria: CompareCriterion[] = [
    { id: "c1", name: "IPK", type: "benefit", weight: 40 },
    { id: "c2", name: "Penghasilan", type: "cost", weight: 30 },
    { id: "c3", name: "Prestasi", type: "benefit", weight: 30 },
  ]

  const alternatives: CompareAlternative[] = [
    {
      id: "a1",
      name: "Budi",
      scores: { c1: 4.0, c2: 2.0, c3: 5.0 }, // high IPK, low income (good for cost), high prestasi
    },
    {
      id: "a2",
      name: "Siti",
      scores: { c1: 3.5, c2: 4.0, c3: 4.0 }, // medium IPK, high income (bad for cost), medium prestasi
    },
    {
      id: "a3",
      name: "Andi",
      scores: { c1: 3.0, c2: 5.0, c3: 2.0 }, // lower IPK, high income, low prestasi
    },
  ]

  it("calculates SAW correctly with benefit and cost criteria", () => {
    const sawResult = calculateSAW(criteria, alternatives, 2)

    expect(sawResult).toHaveLength(3)
    // Budi should be ranked #1
    expect(sawResult[0].id).toBe("a1")
    expect(sawResult[0].ranking).toBe(1)
    expect(sawResult[0].passed).toBe(true)

    // Andi should be ranked #3
    expect(sawResult[2].id).toBe("a3")
    expect(sawResult[2].ranking).toBe(3)
    expect(sawResult[2].passed).toBe(false)
  })

  it("calculates TOPSIS correctly with ideal solutions", () => {
    const topsisResult = calculateTOPSIS(criteria, alternatives, 2)

    expect(topsisResult).toHaveLength(3)
    // Budi should be ranked #1
    expect(topsisResult[0].id).toBe("a1")
    expect(topsisResult[0].ranking).toBe(1)
    expect(topsisResult[0].passed).toBe(true)

    // Closeness should be between 0 and 1
    expect(topsisResult[0].closeness).toBeGreaterThan(0)
    expect(topsisResult[0].closeness).toBeLessThanOrEqual(1)
  })

  it("applies cost direction once to ascending raw scale scores", () => {
    const costCriteria: CompareCriterion[] = [
      { id: "cost", name: "Penghasilan", type: "cost", weight: 100 },
    ]
    const costAlternatives: CompareAlternative[] = [
      { id: "high", name: "Penghasilan lebih tinggi", scores: { cost: 5 } },
      { id: "low", name: "Penghasilan lebih rendah", scores: { cost: 1 } },
    ]

    expect(calculateSAW(costCriteria, costAlternatives, 1)[0].id).toBe("low")
    expect(calculateTOPSIS(costCriteria, costAlternatives, 1)[0].id).toBe("low")
  })

  it("uses ELECTRE tie-break metadata for equal SAW and TOPSIS scores", () => {
    const tiedAlternatives: CompareAlternative[] = [
      {
        id: "lower-ipk",
        name: "A Student",
        scores: { c1: 4, c2: 2, c3: 3 },
        metadata: { ipk: 3.5 },
      },
      {
        id: "higher-ipk",
        name: "Z Student",
        scores: { c1: 4, c2: 2, c3: 3 },
        metadata: { ipk: 3.9 },
      },
    ]

    expect(calculateSAW(criteria, tiedAlternatives, 1)[0].id).toBe("higher-ipk")
    expect(calculateTOPSIS(criteria, tiedAlternatives, 1)[0].id).toBe("higher-ipk")
  })

  it("calculates Spearman correlation correctly", () => {
    const ranksA = [
      { id: "a1", ranking: 1 },
      { id: "a2", ranking: 2 },
      { id: "a3", ranking: 3 },
    ]
    const ranksB = [
      { id: "a1", ranking: 1 },
      { id: "a2", ranking: 2 },
      { id: "a3", ranking: 3 },
    ]

    const perfectCorr = calculateSpearmanCorrelation(ranksA, ranksB)
    expect(perfectCorr.coefficient).toBe(1.0)
    expect(perfectCorr.interpretation).toBe("Korelasi Sangat Kuat")

    const invertedRanks = [
      { id: "a1", ranking: 3 },
      { id: "a2", ranking: 2 },
      { id: "a3", ranking: 1 },
    ]
    const invertedCorr = calculateSpearmanCorrelation(ranksA, invertedRanks)
    expect(invertedCorr.coefficient).toBe(-1.0)
  })

  it("uses only shared IDs and averages tied ranks in Spearman correlation", () => {
    const tiedA = [
      { id: "a", ranking: 1 },
      { id: "b", ranking: 1 },
      { id: "c", ranking: 3 },
      { id: "d", ranking: 4 },
    ]
    const tiedB = [
      { id: "a", ranking: 1 },
      { id: "b", ranking: 2 },
      { id: "c", ranking: 2 },
      { id: "d", ranking: 4 },
      { id: "not-shared", ranking: 1 },
    ]

    expect(calculateSpearmanCorrelation(tiedA, tiedB).coefficient).toBe(0.833)
    expect(
      calculateSpearmanCorrelation(
        [{ id: "only-a", ranking: 1 }],
        [{ id: "only-b", ranking: 1 }]
      )
    ).toEqual({
      coefficient: 0,
      interpretation: "Tidak dapat dihitung (kurang dari dua alternatif yang sama)",
    })
  })
})
