/**
 * Architecture Guard の移行例外 baseline（Issue #1192）。
 *
 * 許可リスト化した依存規則に対する個別例外を、対象辺・理由・所有者・
 * 期限・割当 Issue とともに列挙する唯一の台帳。例外の実効範囲は
 * `.dependency-cruiser.cjs` 側の個別除外が持ち、本台帳はその対応を
 * `architectureExceptionBaseline.test.ts` が突き合わせて検証する。
 * 台帳に無い違反は CI で失敗し、期限切れ・対応する cruiser 側除外の
 * 無い entry・実在しない辺も失敗する。entry の追加はレビュー必須で、
 * 黙って増やすことはできない（ADR 0006）。
 */
export type ArchitectureExceptionBaselineEntry = {
  /** 例外を bounded にする cruiser rule 名。 */
  readonly rule: string
  /** 依存元の production / test file path。 */
  readonly from: string
  /** 依存先の file path。 */
  readonly to: string
  /** 例外を認める理由。 */
  readonly reason: string
  /** 解消責任を持つ所有者（Context / feature 名）。 */
  readonly owner: string
  /** 期限（YYYY-MM-DD）。過ぎた entry は CI で失敗する。 */
  readonly expires: string
  /** 解消を割り当てた後続 Issue 番号。 */
  readonly issue: number
  /**
   * cruiser 側の実装方式。`allowed-target` は専用 rule の許可対象、
   * `from-exclusion` は対象 rule の `from.pathNot` による個別除外。
   */
  readonly kind: 'allowed-target' | 'from-exclusion'
}

/** 移行例外の一覧。解消した辺の entry は削除すること（残すと失敗する）。 */
export const ARCHITECTURE_EXCEPTION_BASELINE: readonly ArchitectureExceptionBaselineEntry[] =
  [
    {
      rule: 'no-inner-layer-to-composition-or-entrypoints',
      from: 'src/features/academy/application/lib/domainPracticeAssessment.test.ts',
      to: 'src/app/composition/createPracticeComposition.ts',
      reason:
        'Academy の統合テストが本番 practice composition の配線と committed memory state の評価を検証するため',
      owner: 'academy',
      expires: '2027-03-31',
      issue: 1195,
      kind: 'from-exclusion',
    },
    {
      rule: 'no-saved-tabs-domain-outside-allowlist-exception-user-settings-defaults',
      from: 'src/contexts/saved-tabs/domain/services/UserSettingsDefaults.ts',
      to: 'src/features/ai-chat/lib/systemPromptPresets.ts',
      reason:
        'ユーザー設定の既定値が AI チャットの system prompt preset を参照する legacy 依存。ai-chat Context 分離で解消する',
      owner: 'saved-tabs',
      expires: '2027-03-31',
      issue: 1196,
      kind: 'allowed-target',
    },
    {
      rule: 'no-saved-tabs-domain-outside-allowlist-exception-user-settings-defaults',
      from: 'src/contexts/saved-tabs/domain/services/UserSettingsDefaults.ts',
      to: 'src/lib/storage/zod-storage.ts',
      reason:
        'ユーザー設定の既定値検証が storage の zod schema を再利用する legacy 依存。設定の所有権分離で解消する',
      owner: 'saved-tabs',
      expires: '2027-03-31',
      issue: 1198,
      kind: 'allowed-target',
    },
    {
      rule: 'no-ai-chat-tools-to-business-outside-i18n',
      from: 'src/constants/aiChatTools.ts',
      to: 'src/features/i18n/lib/language.ts',
      reason:
        'AI チャットツール定数が i18n の言語解決を参照する legacy 依存。ai-chat Context 分離で解消する',
      owner: 'ai-chat',
      expires: '2027-03-31',
      issue: 1196,
      kind: 'allowed-target',
    },
    {
      rule: 'no-ai-chat-tools-to-business-outside-i18n',
      from: 'src/constants/aiChatTools.ts',
      to: 'src/features/i18n/messages.ts',
      reason:
        'AI チャットツール定数が i18n のメッセージ型を参照する legacy 依存。ai-chat Context 分離で解消する',
      owner: 'ai-chat',
      expires: '2027-03-31',
      issue: 1196,
      kind: 'allowed-target',
    },
  ]
