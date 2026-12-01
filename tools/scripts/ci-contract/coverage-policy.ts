/**
 * 所有権ベースのカバレッジポリシー manifest（Issue #1212）。
 *
 * 旧契約は per-glob floor を path で固定していたため、file の一部だけを
 * legacy path から新 Context へ移すと、旧 glob が残存 file にマッチし続ける
 * 限り移行済み file が旧 floor から外れても検出できなかった。本 manifest は
 * 安定した policy ID を正とし、旧 path と移行先 path を同一 policy の
 * patterns として束ねる。config 側の glob は policy の実現手段にすぎない。
 *
 * Vitest の per-glob 集計に対する位置づけ: Vitest は glob ごとに一致 file の
 * 合算で threshold を判定する。同一 policy を複数 glob へ分割し、各 glob に
 * policy floor 以上を要求すれば、各部分集合が floor 以上であることから
 * 合算（件数加重平均）も floor 以上になる。したがって分割は弱体化ではなく
 * 同等以上の厳格さであり、本 manifest は glob 単位の floor を policy floor
 * 以上に固定することで union 基準を保証する。
 */

export type CoverageFloor = {
  readonly statements: number
  readonly branches: number
  readonly functions: number
  readonly lines: number
}

export type CoveragePolicy = {
  readonly id: string
  readonly floor: CoverageFloor
  /**
   * この policy が適用される path glob 群。旧 path と移行先 path を併記する。
   * file が 1 件も存在しない pattern は config への登録を要求しない
   * （全移行後の旧 glob 撤去と、移行前の新 glob 未登録をともに許可する）。
   * file が存在する pattern は config に同等以上の floor で登録必須。
   */
  readonly patterns: readonly string[]
}

/** 全 production file に適用される global floor の下限（policy ID: global）。 */
export const GLOBAL_FLOOR: CoverageFloor = {
  statements: 90,
  branches: 85,
  functions: 90,
  lines: 90,
}

export const COVERAGE_POLICIES: readonly CoveragePolicy[] = [
  {
    id: 'storage',
    floor: { statements: 95, branches: 88, functions: 90, lines: 95 },
    patterns: [
      'src/lib/storage/**',
      'src/contexts/settings/**',
      'src/contexts/analytics/**',
    ],
  },
  {
    // #1199 で src/lib/background/** は extension-runtime Context へ移行する。
    // 移行先 pattern を同じ policy に束ね、移行先 glob 未登録なら失敗させる。
    id: 'background',
    floor: { statements: 95, branches: 90, functions: 95, lines: 95 },
    patterns: [
      'src/lib/background/**',
      'src/contexts/extension-runtime/**',
      'src/contexts/ai-chat/**',
    ],
  },
  {
    id: 'import-export',
    floor: { statements: 95, branches: 90, functions: 95, lines: 95 },
    patterns: [
      'src/features/options/lib/import-export/**',
      'src/contexts/backup/**',
    ],
  },
  {
    // #1212 の再現例: conversation-history.ts だけを Context へ移しても、
    // src/contexts/ai-chat/** が同じ floor で登録されていなければ失敗する。
    id: 'ai-chat',
    floor: { statements: 95, branches: 85, functions: 95, lines: 95 },
    patterns: ['src/features/ai-chat/lib/**', 'src/contexts/ai-chat/**'],
  },
  {
    id: 'i18n',
    floor: { statements: 90, branches: 75, functions: 95, lines: 90 },
    patterns: ['src/features/i18n/**', 'src/contexts/i18n/**'],
  },
  {
    id: 'saved-tabs-domain',
    floor: { statements: 92, branches: 85, functions: 95, lines: 92 },
    patterns: ['src/contexts/saved-tabs/domain/**'],
  },
  {
    id: 'saved-tabs-application',
    floor: { statements: 93, branches: 86, functions: 94, lines: 93 },
    patterns: ['src/contexts/saved-tabs/application/**'],
  },
  {
    // #1207 で計測ベースラインに基づき承認された永続化層の floor。
    // 旧 storage から今後移行する file は lineage で元の floor も継承する。
    // 既存の persistence floor 自体は変更しない。
    id: 'saved-tabs-persistence',
    floor: { statements: 87, branches: 86, functions: 89, lines: 87 },
    patterns: ['src/contexts/saved-tabs/infrastructure/persistence/**'],
  },
  {
    id: 'saved-tabs-presentation',
    floor: { statements: 87, branches: 79, functions: 87, lines: 87 },
    patterns: ['src/contexts/saved-tabs/presentation/**'],
  },
]

/**
 * 登録済み Context 名。未登録の Context が出現したら fail closed とし、
 * manifest へ明示登録（分類・policy 決定）してから移行する。
 * 一覧は docs/architecture/ddd.md の移行対象と #1191 の所有権に合わせる。
 */
export const KNOWN_CONTEXTS: readonly string[] = [
  'saved-tabs',
  'ai-chat',
  'academy',
  'analytics',
  'settings',
  'backup',
  'extension-runtime',
  'i18n',
]

export type Classification = {
  /** 所有者（context 名、feature 名、または横断分類）。 */
  readonly owner: string
  /** 適用される policy ID。固有 floor がない所有者は 'global'。 */
  readonly policyId: string
}

/** Saved Tabs のレイヤー固有 floor を他 Context の分類から分離する。 */
const classifySavedTabs = (rest: string): Classification => {
  if (rest.startsWith('domain/')) {
    return {
      owner: 'context:saved-tabs/domain',
      policyId: 'saved-tabs-domain',
    }
  }
  if (rest.startsWith('application/')) {
    return {
      owner: 'context:saved-tabs/application',
      policyId: 'saved-tabs-application',
    }
  }
  if (rest.startsWith('infrastructure/persistence/')) {
    return {
      owner: 'context:saved-tabs/infrastructure/persistence',
      policyId: 'saved-tabs-persistence',
    }
  }
  if (rest.startsWith('presentation/')) {
    return {
      owner: 'context:saved-tabs/presentation',
      policyId: 'saved-tabs-presentation',
    }
  }
  return { owner: 'context:saved-tabs', policyId: 'global' }
}

const contextClassification = (file: string): Classification | undefined => {
  const match = /^src\/contexts\/([^/]+)\/(.+)$/.exec(file)
  if (!match) {
    return undefined
  }
  const context = match[1] ?? ''
  const rest = match[2] ?? ''
  if (
    rest !== 'public-api.ts' &&
    !/^(domain|application|infrastructure|presentation|testing)\//.test(rest)
  ) {
    return undefined
  }
  if (context === 'saved-tabs') {
    return classifySavedTabs(rest)
  }
  if (context === 'ai-chat') {
    return { owner: 'context:ai-chat', policyId: 'ai-chat' }
  }
  if (context === 'i18n') {
    return { owner: 'context:i18n', policyId: 'i18n' }
  }
  if (context === 'extension-runtime') {
    // #1199 の移行先。旧 src/lib/background/** の background policy を継承する。
    return { owner: 'context:extension-runtime', policyId: 'background' }
  }
  if (context === 'settings' || context === 'analytics') {
    return { owner: `context:${context}`, policyId: 'storage' }
  }
  if (context === 'backup') {
    return { owner: 'context:backup', policyId: 'import-export' }
  }
  if (context === 'academy') {
    // 旧 per-glob floor を持たない Context。global の適用は暗黙の fallback
    // ではなく、この明示的な分類を根拠とする。
    return { owner: `context:${context}`, policyId: 'global' }
  }
  // 未登録 Context は分類を返さない。呼び出し側が未分類として失敗させ、
  // 広い fallback で global へ落として旧 policy を逃れる経路を塞ぐ。
  return undefined
}

const prefixClassification: readonly (readonly [string, Classification])[] = [
  ['src/lib/storage/', { owner: 'lib:storage', policyId: 'storage' }],
  ['src/lib/background/', { owner: 'lib:background', policyId: 'background' }],
  [
    'src/features/options/lib/import-export/',
    { owner: 'feature:options/import-export', policyId: 'import-export' },
  ],
  [
    'src/features/ai-chat/lib/',
    { owner: 'feature:ai-chat', policyId: 'ai-chat' },
  ],
  ['src/features/i18n/', { owner: 'feature:i18n', policyId: 'i18n' }],
  ['src/app/composition/', { owner: 'app:composition', policyId: 'global' }],
  ['src/components/', { owner: 'shared:ui-components', policyId: 'global' }],
  ['src/constants/', { owner: 'shared:constants', policyId: 'global' }],
  ['src/entrypoints/', { owner: 'platform:entrypoints', policyId: 'global' }],
  ['src/hooks/', { owner: 'shared:ui-hooks', policyId: 'global' }],
  ['src/lib/', { owner: 'platform:lib', policyId: 'global' }],
  ['src/platform/', { owner: 'platform', policyId: 'global' }],
  ['src/shared/', { owner: 'shared', policyId: 'global' }],
  ['src/test/', { owner: 'test-support', policyId: 'global' }],
  ['src/types/', { owner: 'shared:types', policyId: 'global' }],
  ['src/utils/', { owner: 'shared:utils', policyId: 'global' }],
]

/**
 * production file を所有者と policy へ分類する。分類できない file は
 * undefined を返し、呼び出し側が未分類として失敗させる（広い fallback で
 * 黙認しない）。feature 配下は feature 名を所有者とする。
 *
 * @example
 * classifyProductionFile('src/contexts/ai-chat/application/a.ts')?.policyId // 'ai-chat'
 */
export const classifyProductionFile = (
  file: string,
): Classification | undefined => {
  const context = contextClassification(file)
  if (context) {
    return context
  }
  for (const [prefix, classification] of prefixClassification) {
    if (file.startsWith(prefix)) {
      return classification
    }
  }
  const feature = /^src\/features\/([^/]+)\//.exec(file)
  if (feature) {
    return { owner: `feature:${feature[1] ?? ''}`, policyId: 'global' }
  }
  return undefined
}

/** src/contexts/<name>/ の Context 名。Context 配下でなければ undefined。 */
export const contextNameOf = (file: string): string | undefined =>
  /^src\/contexts\/([^/]+)\//.exec(file)?.[1]

/**
 * 本番コードを指す coverage 除外の個別監査（Issue #1212）。
 * path 形式で src 配下を除外する pattern は、ここに分類・理由・見直し条件を
 * 記録しなければ契約で失敗する。宣言的定数表のように実行ロジックを持つ
 * file は除外せず分母へ戻す（defaultColors は専用テストが既にあるため
 * #1212 で除外を撤去した）。
 */
export const PRODUCTION_EXCLUSION_AUDIT: Readonly<
  Record<string, { readonly category: string; readonly review: string }>
> = {
  'src/components/ui/**': {
    category: 'generated-ui-primitives',
    review: '生成 UI 部品。手書き部品へ置換する場合は分母へ戻す。',
  },
  'src/components/ai-elements/**': {
    category: 'vendored-ui-kit',
    review: 'vendored kit。自作化した部品は分母へ戻しテストを追加する。',
  },
  'src/components/ModeToggle.tsx': {
    category: 'theme-primitive-untested',
    review: '専用テスト追加時に除外を撤去する。',
  },
  'src/components/ThemeProvider.tsx': {
    category: 'theme-primitive-untested',
    review: '専用テスト追加時に除外を撤去する。',
  },
  'src/entrypoints/options/main.tsx': {
    category: 'entrypoint-bootstrap',
    review:
      'legacy redirect の初期化と再 export のみの bootstrap。本体ロジックは shared 側で検証する。',
  },
  'src/lib/storybook/**': {
    category: 'storybook-support',
    review: 'Storybook 支援コードで拡張機能の実行時コードではない。',
  },
}
