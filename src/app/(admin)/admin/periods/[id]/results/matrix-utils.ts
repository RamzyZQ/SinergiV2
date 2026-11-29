export function alignMatrixToIds(
  value: unknown,
  orderedIds: string[],
  fallbackRowIds: string[] = []
): number[][] | undefined {
  if (!Array.isArray(value) && (!value || typeof value !== "object")) {
    return undefined
  }

  const matrix = Array.isArray(value)
    ? value
    : (value as { matrix?: unknown }).matrix

  if (
    !Array.isArray(matrix) ||
    matrix.length === 0 ||
    !matrix.every(
      (row) =>
        Array.isArray(row) &&
        row.every((cell) => typeof cell === "number" && Number.isFinite(cell))
    )
  ) {
    return undefined
  }

  const storedRowIds = Array.isArray(value)
    ? undefined
    : (value as { rowIds?: unknown }).rowIds
  const rowIds =
    Array.isArray(storedRowIds) &&
    storedRowIds.length === matrix.length &&
    storedRowIds.every((id) => typeof id === "string")
      ? (storedRowIds as string[])
      : fallbackRowIds

  if (
    rowIds.length !== matrix.length ||
    new Set(rowIds).size !== rowIds.length ||
    orderedIds.length === 0 ||
    new Set(orderedIds).size !== orderedIds.length
  ) {
    return undefined
  }

  const sourceIndexById = new Map(rowIds.map((id, index) => [id, index]))
  const sourceIndexes = orderedIds.map((id) => sourceIndexById.get(id))

  if (
    sourceIndexes.some((index) => index === undefined) ||
    matrix.some((row) => row.length !== rowIds.length)
  ) {
    return undefined
  }

  const validSourceIndexes = sourceIndexes.filter(
    (index): index is number => index !== undefined
  )

  return validSourceIndexes.map((rowIndex) =>
    validSourceIndexes.map((columnIndex) => matrix[rowIndex][columnIndex])
  )
}
