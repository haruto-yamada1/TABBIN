import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { recordAcademyNativeProof } from './firefoxAcademyNativeProof'

const resultWith = (lessonPaths: number, videoVariants: number) => ({
  status: 'passed',
  academyUI: { quality: { lessonPaths, videoVariants } },
})

describe('native Academy proof', () => {
  let root = ''
  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'tabbin-academy-proof-'))
  })
  afterEach(() => {
    rmSync(root, { force: true, recursive: true })
  })

  it('writes the whole result for 8 lessons and 16 videos', async () => {
    const proofPath = path.join(root, 'nested', 'proof.json')
    await recordAcademyNativeProof(resultWith(8, 16), proofPath)
    expect(JSON.parse(readFileSync(proofPath, 'utf8'))).toEqual(
      resultWith(8, 16),
    )
  })

  it.each([
    [7, 16, 'Academy lesson count'],
    [9, 16, 'Academy lesson count'],
    [8, 15, 'Academy video count'],
  ])(
    'fails on %i lessons and %i videos, and keeps the evidence',
    async (lessons, videos, message) => {
      const proofPath = path.join(root, 'proof.json')
      await expect(
        recordAcademyNativeProof(resultWith(lessons, videos), proofPath),
      ).rejects.toThrow(message)
      expect(JSON.parse(readFileSync(proofPath, 'utf8'))).toEqual({
        ...resultWith(lessons, videos),
        status: 'failed',
      })
    },
  )

  it('checks the counts without a proof path', async () => {
    await expect(
      recordAcademyNativeProof(resultWith(8, 16), undefined),
    ).resolves.toBeUndefined()
    await expect(
      recordAcademyNativeProof(resultWith(0, 0), undefined),
    ).rejects.toThrow('Academy lesson count')
  })
})
