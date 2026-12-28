import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'

import { describe, expect, it } from 'vitest'

import { analyzeInnerLayerSources } from './inner-layer-purity'
import type { InnerLayerSource } from './inner-layer-purity'
import {
  INNER_LAYER_MAX_FILE_LINES,
  INNER_LAYER_OVERSIZED_FILES,
  INNER_LAYER_PURITY_EXCEPTIONS,
} from './inner-layer-purity-baseline'

const repoRoot = resolve(import.meta.dirname, '../../..')
const contextsRoot = resolve(repoRoot, 'src', 'contexts')

/** 指定ディレクトリ配下の production ソースを再帰的に集める。 */
const collectProductionSources = (dir: string): InnerLayerSource[] => {
  const result: InnerLayerSource[] = []
  for (const entry of readdirSync(dir)) {
    const fullPath = resolve(dir, entry)
    if (statSync(fullPath).isDirectory()) {
      result.push(...collectProductionSources(fullPath))
      continue
    }
    if (!entry.endsWith('.ts') && !entry.endsWith('.tsx')) {
      continue
    }
    if (entry.includes('.test.') || entry.includes('.stories.')) {
      continue
    }
    result.push({
      path: relative(repoRoot, fullPath).split(sep).join('/'),
      source: readFileSync(fullPath, 'utf8'),
    })
  }
  return result
}

/** 全 Context の domain / application production ソースを集める。 */
const collectInnerLayerSources = (): InnerLayerSource[] => {
  const result: InnerLayerSource[] = []
  for (const context of readdirSync(contextsRoot)) {
    const layers = readdirSync(resolve(contextsRoot, context))
    for (const layer of ['domain', 'application']) {
      const layerRoot = resolve(contextsRoot, context, layer)
      if (layers.includes(layer)) {
        result.push(...collectProductionSources(layerRoot))
      }
    }
  }
  return result
}

const matchesSource = (source: string, digest: string) =>
  createHash('sha256').update(source).digest('hex') === digest

describe('issue #1200: 内層純粋性ガード', () => {
  const sources = collectInnerLayerSources()
  const analysis = analyzeInnerLayerSources(sources)
  const activeExceptions = INNER_LAYER_PURITY_EXCEPTIONS.filter((entry) => {
    if (entry.sourceSha256 === undefined) {
      return true
    }
    const source = sources.find((file) => file.path === entry.file)
    if (!source) {
      throw new Error(`例外元のファイルがありません: ${entry.file}`)
    }
    return matchesSource(source.source, entry.sourceSha256)
  })

  it('移行したファイルへ同数の assertion を再追加しても旧例外を使えない', () => {
    const original = 'const value = input as Value'
    const digest = createHash('sha256').update(original).digest('hex')
    expect(matchesSource(original, digest)).toBe(true)
    expect(matchesSource('const value = input', digest)).toBe(false)
    expect(matchesSource('const value = unsafe as Value', digest)).toBe(false)
  })

  it('走査対象の内層 production ファイルが存在する', () => {
    expect(analysis.files.length).toBeGreaterThan(200)
  })

  it('内層が利用する共有契約も禁止APIを呼ばない', () => {
    const shared = [
      'types/ai-chat-protocol',
      // Analytics splits chart-spec out of the protocol in #1197.
      ...readdirSync(resolve(repoRoot, 'src/types'))
        .filter((file) => file === 'chart-spec.ts')
        .map(() => 'types/chart-spec'),
      'types/capture-preview',
      'types/link-capture',
      'constants/aiChatLimits',
      'constants/linkCapture',
      'constants/productionNetworkPolicy',
      'utils/domain-normalize',
      'lib/url-filter',
      'lib/persistence/backupSchema',
      'lib/persistence/backupMigrationPipeline',
      'lib/persistence/backupResourcePolicy',
      'lib/persistence/capacity',
      'lib/persistence/jsonValue',
    ].map((name) => {
      const path = `src/${name}.ts`
      return { path, source: readFileSync(resolve(repoRoot, path), 'utf8') }
    })
    expect(analyzeInnerLayerSources(shared).violations).toEqual([])
  })

  it('実コードに純粋性違反が無い（迂回経路を含む）', () => {
    expect(analysis.violations).toEqual([])
  })

  it('assertion は台帳と完全一致する（増加も未解消の残存も失敗）', () => {
    const actual = new Map(
      analysis.files
        .filter((file) => file.assertionCount > 0)
        .map((file) => [file.path, file.assertionCount]),
    )
    const expected = new Map(
      activeExceptions
        .filter((entry) => entry.kind === 'assertion')
        .map((entry) => [entry.file, entry.count]),
    )
    expect(actual).toEqual(expected)
  })

  it('suppression は台帳と完全一致し、全件に理由が付いている', () => {
    const actual = new Map(
      analysis.files
        .filter((file) => file.suppressionCount > 0)
        .map((file) => [file.path, file.suppressionCount]),
    )
    const expected = new Map(
      activeExceptions
        .filter((entry) => entry.kind === 'suppression')
        .map((entry) => [entry.file, entry.count]),
    )
    expect(actual).toEqual(expected)
    const withoutReason = analysis.files.reduce(
      (sum, file) => sum + file.suppressionWithoutReasonCount,
      0,
    )
    expect(withoutReason).toBe(0)
  })

  it('400 行超ファイルは台帳の上限以内で、新規の巨大化が無い', () => {
    const oversized = new Map(
      INNER_LAYER_OVERSIZED_FILES.map((entry) => [entry.file, entry.maxLines]),
    )
    for (const file of analysis.files) {
      const limit = oversized.get(file.path) ?? INNER_LAYER_MAX_FILE_LINES
      expect(
        file.lineCount,
        `${file.path} が ${limit} 行の ratchet を超えています`,
      ).toBeLessThanOrEqual(limit)
    }
    // 台帳に残るファイルは実在し、上限は実測以上であること
    for (const entry of INNER_LAYER_OVERSIZED_FILES) {
      const measured = analysis.files.find((file) => file.path === entry.file)
      expect(measured, `台帳の ${entry.file} が実在しません`).toBeDefined()
      expect(measured?.lineCount ?? 0).toBeGreaterThan(
        INNER_LAYER_MAX_FILE_LINES,
      )
    }
  })

  it('台帳の期限が切れていない', () => {
    const today = new Date().toISOString().slice(0, 10)
    for (const entry of [
      ...INNER_LAYER_PURITY_EXCEPTIONS,
      ...INNER_LAYER_OVERSIZED_FILES,
    ]) {
      expect(
        entry.expires >= today,
        `${entry.file} の例外期限 ${entry.expires} が過ぎています`,
      ).toBe(true)
    }
  })
})

describe('issue #1200: 純粋性スキャナの負例 / 正例 fixture', () => {
  const fixturePath = 'src/contexts/fixture/domain/sample.ts'
  const negativeCases: readonly (readonly [string, string])[] = [
    ['Date.now()', 'current-time'],
    ['new Date()', 'current-time'],
    ['Math.random()', 'random'],
    ['{ const fetch = local; fetch() } fetch()', 'restricted-global-property'],
    ['if (ok) { let Math = local } Math.random()', 'random'],
    ['{ { class Date {} } Date.now() }', 'current-time'],
    ['{ function fetch() {} } fetch()', 'restricted-global-property'],
    ['const load = function fetch() {}; fetch()', 'restricted-global-property'],
    ['const load = (fetch) => fetch(); fetch()', 'restricted-global-property'],
    [
      'try {} catch ({fetch}) { fetch() } fetch()',
      'restricted-global-property',
    ],
    ['for (let Math of items) { Math.random() } Math.random()', 'random'],
    ['for (const Date in items) {} Date.now()', 'current-time'],
    ['for (let fetch = local; ok;) {} fetch()', 'restricted-global-property'],
    ['switch (Date.now()) { case 1: let Date = local }', 'current-time'],
    ['switch (x) { case 1: let Math = local } Math.random()', 'random'],
    [
      '{ const {port: [fetch]} = source } fetch()',
      'restricted-global-property',
    ],
    [
      'function f(){ { var fetch = local } } fetch()',
      'restricted-global-property',
    ],
    ['class C { static { var Math = local } } Math.random()', 'random'],
    ['const C = class Date {}; new Date()', 'current-time'],
    [
      'function f(x = fetch()){ var fetch = local }',
      'restricted-global-property',
    ],
    [
      'function f(x = fetch()){ function fetch() {} }',
      'restricted-global-property',
    ],
    [
      'import type { fetch } from "./types"; fetch()',
      'restricted-global-property',
    ],
    ['declare const fetch: unknown; fetch()', 'restricted-global-property'],
    [
      'const g = globalThis; const a = g; { const g = local; a.fetch() }',
      'restricted-global-property',
    ],
    [
      'const MathAlias = Math; { const Math = local; MathAlias.random() }',
      'random',
    ],
    ['const D = Date; new (D)()', 'current-time'],
    ['const C = class { [fetch()](fetch) {} }', 'restricted-global-property'],
    ['crypto.randomUUID()', 'id-generation'],
    ['fetch("https://example.com")', 'restricted-global-property'],
    ['globalThis.fetch("https://example.com")', 'restricted-global-property'],
    [
      "globalThis['fetch']('https://example.com')",
      'restricted-global-property',
    ],
    ['window.localStorage.getItem("k")', 'restricted-global-property'],
    ['globalThis.chrome.tabs', 'restricted-global-property'],
    [
      'const g = globalThis\ng.fetch("https://example.com")',
      'restricted-global-property',
    ],
    [
      'const { fetch: fetchFn } = globalThis\nfetchFn("https://example.com")',
      'restricted-global-property',
    ],
    ["Reflect.get(globalThis, 'fetch')", 'reflect-bypass'],
    ['eval("code")', 'dynamic-code'],
    ['new Function("code")', 'dynamic-code'],
    ['chrome.tabs.query({})', 'restricted-global-reference'],
    ['localStorage.getItem("k")', 'restricted-global-reference'],
    ['(globalThis).fetch("https://example.com")', 'restricted-global-property'],
    [
      'const first = globalThis\nconst second = first\nsecond.fetch("https://example.com")',
      'restricted-global-property',
    ],
    [
      "const { 'fetch': request } = globalThis\nrequest('https://example.com')",
      'restricted-global-property',
    ],
    ["Reflect['get'](globalThis, 'fetch')", 'reflect-bypass'],
    ['const { now } = Date\nnow()', 'current-time'],
    ['Date()', 'current-time'],
    ['Function("return 1")()', 'dynamic-code'],
    [
      'const request = fetch\nrequest("https://example.com")',
      'restricted-global-reference',
    ],
    [
      'const viaPort = (fetch: () => unknown): unknown => fetch()\nconst load = (): unknown => fetch("https://example.com")',
      'restricted-global-property',
    ],
  ]

  it('負例はすべて検出される', () => {
    const sources = negativeCases.map(([source], index) => ({
      path: `src/contexts/fixture/domain/negative-${index}.ts`,
      source: `${source}\n`,
    }))
    const { violations } = analyzeInnerLayerSources(sources)
    for (const [index, [, expectedKind]] of negativeCases.entries()) {
      const path = `src/contexts/fixture/domain/negative-${index}.ts`
      expect(
        violations.some(
          (violation) =>
            violation.path === path && violation.kind === expectedKind,
        ),
        `負例 ${index} (${expectedKind}) が検出されませんでした`,
      ).toBe(true)
    }
  })

  it('resolves shadowing, function-scoped var and lexical declarations at each reference', () => {
    const cleanCases = [
      'function f(){ { var fetch = local } fetch() }',
      'function f({port: [fetch]}) { { const Math = local; Math.random() } fetch() }',
      'const run = function fetch(){ fetch() }',
      'const run = ({fetch}) => fetch()',
      'try {} catch (fetch) { fetch() }',
      'for (const Math of items) { Math.random() }',
      'switch (x) { case 1: const fetch = local; fetch() }',
      '{ class Date {} new Date() }',
      'const C = class Date { static run(){ return new Date() } }',
      'class C { fetch() {} }',
      'function run(globalThis){ const g = globalThis; g.fetch() }',
      'const g = globalThis; function run(g){ g.fetch() }',
      'function run(Reflect) { Reflect.get(globalThis, "fetch") }',
      'const x = { fetch() {} }',
      'function run(Date) { new Date(); Date.now() }',
    ]
    const { violations } = analyzeInnerLayerSources(
      cleanCases.map((source, index) => ({
        path: `src/contexts/fixture/domain/clean-${index}.ts`,
        source,
      })),
    )
    expect(violations).toEqual([])
  })

  it('production から test fixture への import を検出する', () => {
    const { violations } = analyzeInnerLayerSources([
      {
        path: fixturePath,
        source:
          "import { stub } from '@/contexts/saved-tabs/application/testing/stub'\nexport const value = stub\n",
      },
    ])
    expect(violations.map((violation) => violation.kind)).toContain(
      'test-fixture-import',
    )
  })

  it('再エクスポートと動的 import からも test fixture 依存を検出する', () => {
    const { violations } = analyzeInnerLayerSources([
      {
        path: fixturePath,
        source: [
          "export { stub } from './testing/stub'",
          "export const load = (): Promise<unknown> => import('./testing/stub')",
          '',
        ].join('\n'),
      },
    ])
    expect(
      violations.filter(
        (violation) => violation.kind === 'test-fixture-import',
      ),
    ).toHaveLength(2)
  })

  it('抑制トークンはコメント内だけで数える', () => {
    const { files } = analyzeInnerLayerSources([
      {
        path: fixturePath,
        source: [
          'export const help = "@ts-ignore"',
          '// @ts-expect-error -- 理由あり',
          'export const value = 1',
          '',
        ].join('\n'),
      },
    ])
    expect(files[0]?.suppressionCount).toBe(1)
    expect(files[0]?.suppressionWithoutReasonCount).toBe(0)
  })

  it('正例（純粋変換・注入された port・ローカル束縛）は検出されない', () => {
    const { violations } = analyzeInnerLayerSources([
      {
        path: fixturePath,
        source: [
          'export const fromEpoch = (epoch: number): Date => new Date(epoch)',
          'export const parsed = Date.parse("2026-01-01T00:00:00.000Z")',
          'export const host = new URL("https://example.com/path").hostname',
          'type Clock = { now: () => number }',
          'export const nowViaPort = (clock: Clock): number => clock.now()',
          'export const label = (document: { domain: string }): string => document.domain',
          'export const literal = "example" as const',
          'export const randomViaPort = (Math: { random: () => number }): number => Math.random()',
          "import document from './documentPort'",
          'export const title = document.title',
        ].join('\n'),
      },
    ])
    expect(violations).toEqual([])
  })
})
