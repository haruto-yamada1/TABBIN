import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

type TsConfig = {
  extends?: string
  compilerOptions?: Record<string, unknown>
}

const repoRoot = resolve(import.meta.dirname, '../../..')

/** tsconfig を読み込む。 */
const loadTsConfig = (path: string): TsConfig =>
  JSON.parse(readFileSync(path, 'utf8')) as TsConfig

/**
 * `extends` を辿って effective な compilerOptions を合成する。
 * 子の設定が親を上書きする TypeScript の継承規則に従う。
 */
const resolveEffectiveCompilerOptions = (
  path: string,
): Record<string, unknown> => {
  const config = loadTsConfig(path)
  const parent = config.extends
    ? resolveEffectiveCompilerOptions(
        resolve(dirname(path), config.extends) +
          (config.extends.endsWith('.json') ? '' : '.json'),
      )
    : {}
  return { ...parent, ...config.compilerOptions }
}

describe('issue #1200: effective tsconfig の型安全設定', () => {
  const effective = resolveEffectiveCompilerOptions(
    resolve(repoRoot, 'tsconfig.json'),
  )

  it.each([
    'strict',
    'noUncheckedIndexedAccess',
    'exactOptionalPropertyTypes',
    'noImplicitOverride',
    'noFallthroughCasesInSwitch',
    'verbatimModuleSyntax',
  ])('%s が継承込みで有効になっている', (option) => {
    expect(effective[option]).toBe(true)
  })

  it('ルート tsconfig が型安全設定を無効化していない', () => {
    const root = loadTsConfig(resolve(repoRoot, 'tsconfig.json'))
    for (const option of [
      'strict',
      'noUncheckedIndexedAccess',
      'exactOptionalPropertyTypes',
    ]) {
      expect(root.compilerOptions?.[option]).not.toBe(false)
    }
  })
})
