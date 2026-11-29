import { describe, expect, it } from "vitest"
import { alignMatrixToIds } from "../src/app/(admin)/admin/periods/[id]/results/matrix-utils"

describe("alignMatrixToIds", () => {
  it("reorders rows and columns to match ranking IDs", () => {
    const matrix = {
      rowIds: ["candidate-b", "candidate-a"],
      matrix: [
        [0, 0.2],
        [0.8, 0],
      ],
    }

    expect(alignMatrixToIds(matrix, ["candidate-a", "candidate-b"])).toEqual([
      [0, 0.8],
      [0.2, 0],
    ])
  })

  it("uses snapshot IDs for legacy matrix arrays", () => {
    expect(
      alignMatrixToIds(
        [
          [0, 1],
          [0, 0],
        ],
        ["candidate-a", "candidate-b"],
        ["candidate-a", "candidate-b"]
      )
    ).toEqual([
      [0, 1],
      [0, 0],
    ])
  })

  it("rejects empty or incomplete matrices instead of misaligning candidates", () => {
    expect(alignMatrixToIds({ rowIds: [], matrix: [] }, ["candidate-a"])).toBeUndefined()
    expect(
      alignMatrixToIds(
        { rowIds: ["candidate-a"], matrix: [[0]] },
        ["candidate-a", "candidate-b"]
      )
    ).toBeUndefined()
    expect(
      alignMatrixToIds(
        { rowIds: ["candidate-a", "candidate-b"], matrix: [[0], [1, 0]] },
        ["candidate-a", "candidate-b"]
      )
    ).toBeUndefined()
  })
})
