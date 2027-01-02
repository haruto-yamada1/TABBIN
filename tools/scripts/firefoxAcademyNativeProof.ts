import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

// Fixed on purpose. The native smoke walks the published curriculum, so a
// lesson or video that disappears from it would otherwise still pass.
const EXPECTED_LESSON_PATHS = 8
const EXPECTED_VIDEO_VARIANTS = 16

type AcademyNativeResult = {
  readonly academyUI: {
    readonly quality: {
      readonly lessonPaths: number
      readonly videoVariants: number
    }
  }
}

const assertAcademyCounts = ({ academyUI }: AcademyNativeResult): void => {
  const { lessonPaths, videoVariants } = academyUI.quality
  assert.equal(lessonPaths, EXPECTED_LESSON_PATHS, 'Academy lesson count')
  assert.equal(videoVariants, EXPECTED_VIDEO_VARIANTS, 'Academy video count')
}

/**
 * Writes the evidence for a failed count too, marked `failed` so that the
 * retained file never reports a success the run did not have.
 */
export const recordAcademyNativeProof = async (
  result: AcademyNativeResult,
  proofPath: string | undefined,
): Promise<void> => {
  let status = 'failed'
  try {
    assertAcademyCounts(result)
    status = 'passed'
  } finally {
    if (proofPath) {
      await mkdir(path.dirname(proofPath), { recursive: true })
      await writeFile(
        proofPath,
        `${JSON.stringify({ ...result, status }, null, 2)}\n`,
      )
    }
  }
}
