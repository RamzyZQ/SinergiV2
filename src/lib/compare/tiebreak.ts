import { CompareAlternative } from "./types"

export type ComparisonTieBreakRule = "ipk" | "penghasilan" | "waktu_submit" | string

export function compareByElectreTieBreak(
  a: CompareAlternative,
  b: CompareAlternative,
  tieBreakOrder: ComparisonTieBreakRule[] = ["ipk", "penghasilan", "waktu_submit"]
): number {
  for (const rule of tieBreakOrder) {
    if (rule === "ipk") {
      const ipkA =
        typeof a.metadata?.ipk === "number" && Number.isFinite(a.metadata.ipk)
          ? a.metadata.ipk
          : 0
      const ipkB =
        typeof b.metadata?.ipk === "number" && Number.isFinite(b.metadata.ipk)
          ? b.metadata.ipk
          : 0
      const difference = ipkB - ipkA
      if (difference !== 0) return difference
    } else if (rule === "penghasilan") {
      const incA =
        typeof a.metadata?.penghasilan === "number" && Number.isFinite(a.metadata.penghasilan)
          ? a.metadata.penghasilan
          : Infinity
      const incB =
        typeof b.metadata?.penghasilan === "number" && Number.isFinite(b.metadata.penghasilan)
          ? b.metadata.penghasilan
          : Infinity
      const difference = incA - incB
      if (difference !== 0) return difference
    } else if (rule === "waktu_submit") {
      const parsedA = a.metadata?.submittedAt
        ? new Date(a.metadata.submittedAt).getTime()
        : Infinity
      const parsedB = b.metadata?.submittedAt
        ? new Date(b.metadata.submittedAt).getTime()
        : Infinity
      const timeA = Number.isFinite(parsedA) ? parsedA : Infinity
      const timeB = Number.isFinite(parsedB) ? parsedB : Infinity
      if (timeA !== timeB) return timeA - timeB
    }
  }

  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
}
