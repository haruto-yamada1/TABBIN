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

/** Writes the evidence before the check, so that a failed count is kept too. */
export const recordAcademyNativeProof = async (
  result: AcademyNativeResult,
  proofPath: string | undefined,
): Promise<void> => {
  if (proofPath) {
    await mkdir(path.dirname(proofPath), { recursive: true })
    await writeFile(proofPath, `${JSON.stringify(result, null, 2)}\n`)
  }
  const { lessonPaths, videoVariants } = result.academyUI.quality
  assert.equal(lessonPaths, EXPECTED_LESSON_PATHS, 'Academy lesson count')
  assert.equal(videoVariants, EXPECTED_VIDEO_VARIANTS, 'Academy video count')
}
