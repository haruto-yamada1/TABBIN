/**
 * 内層純粋性 ratchet の baseline（Issue #1200）。
 *
 * 2026-12-02 に `src/contexts` の domain / application production
 * ファイル 232 件を AST で実測した結果を台帳化したもの。実測値:
 * 純粋性違反 0 件、`as const` を除く assertion 11 件、抑制コメント
 * 10 件、400 行超ファイル 5 件。
 *
 * ratchet の規則（`innerLayerPurityGuard.test.ts` が検証）:
 * - 台帳に無い assertion / suppression / 400 行超ファイルは失敗する。
 * - 台帳の件数より実測が増えたら失敗する（引下げ方向の更新のみ可）。
 * - 台帳に残っているのに実測から消えた entry は失敗する（解消したら
 *   entry を削除すること）。
 * - 期限を過ぎた entry は失敗する。
 */

/** assertion / suppression の残存例外 1 件。 */
export type InnerLayerPurityExceptionEntry = {
  /** 対象ファイル（repo ルートからの相対パス）。 */
  readonly file: string
  /** 例外の種類。 */
  readonly kind: 'assertion' | 'suppression'
  /** 移行前の実装だけに適用する場合のソース全文の SHA-256。 */
  readonly sourceSha256?: string
  /** 実測件数。これを超える増加は失敗する。 */
  readonly count: number
  /** 例外を認める理由。 */
  readonly reason: string
  /** 解消責任を持つ所有者（Context / layer 名）。 */
  readonly owner: string
  /** 期限（YYYY-MM-DD）。 */
  readonly expires: string
  /** 解消を割り当てた Issue 番号。 */
  readonly issue: number
}

const BRANDED_CAST_REASON =
  '実行時バリデーション通過後に branded primitive を構築する境界 cast。正当な境界として根拠をコメントに残している'

/** branded cast（各 value object に 1 件ずつ）を生成する。 */
const brandedCastEntry = (file: string): InnerLayerPurityExceptionEntry => ({
  file,
  kind: 'assertion',
  count: 1,
  reason: BRANDED_CAST_REASON,
  owner: 'saved-tabs domain',
  expires: '2027-03-31',
  issue: 1200,
})

/** branded cast と対になる assertion 系 suppression を生成する。 */
const brandedSuppressionEntry = (
  file: string,
): InnerLayerPurityExceptionEntry => ({
  file,
  kind: 'suppression',
  count: 1,
  reason:
    'branded cast に対する consistent-type-assertions / no-unsafe-type-assertion の個別抑制。cast 本体は台帳の assertion 側で管理する',
  owner: 'saved-tabs domain',
  expires: '2027-03-31',
  issue: 1200,
})

const VALUE_OBJECT_FILES: readonly string[] = [
  'src/contexts/saved-tabs/domain/value-objects/CategoryName.ts',
  'src/contexts/saved-tabs/domain/value-objects/CustomProjectId.ts',
  'src/contexts/saved-tabs/domain/value-objects/DomainName.ts',
  'src/contexts/saved-tabs/domain/value-objects/ParentCategoryId.ts',
  'src/contexts/saved-tabs/domain/value-objects/SavedAt.ts',
  'src/contexts/saved-tabs/domain/value-objects/TabGroupId.ts',
  'src/contexts/saved-tabs/domain/value-objects/Url.ts',
  'src/contexts/saved-tabs/domain/value-objects/UrlRecordId.ts',
]

/** assertion / suppression の残存例外台帳。 */
export const INNER_LAYER_PURITY_EXCEPTIONS: readonly InnerLayerPurityExceptionEntry[] =
  [
    ...VALUE_OBJECT_FILES.map(brandedCastEntry),
    ...VALUE_OBJECT_FILES.map(brandedSuppressionEntry),
    {
      file: 'src/contexts/saved-tabs/domain/testing/persistenceV2IntegrityFixtures.ts',
      kind: 'assertion',
      count: 2,
      reason:
        '不正な永続化データを意図的に構築する test 支援 fixture の `as unknown as` cast',
      owner: 'saved-tabs domain',
      expires: '2027-03-31',
      issue: 1200,
    },
    {
      file: 'src/contexts/saved-tabs/application/testing/SavedTabsPresentationStubs.ts',
      // #1203 で Proxy が消えた時点で許容量は 0。後から追加した cast は許可しない。
      sourceSha256:
        'ef773b6b0de8124aacba27cd43c1100e40c399982a79045f060f6828a0bed9d0',
      kind: 'assertion',
      count: 1,
      reason:
        '未 stub メソッドで例外を投げる Proxy を UseCases 型へ適合させる test 支援 cast',
      owner: 'saved-tabs application',
      expires: '2027-03-31',
      issue: 1200,
    },
    {
      file: 'src/contexts/saved-tabs/application/use-cases/DeleteSavedUrlUseCase.ts',
      kind: 'suppression',
      count: 1,
      reason:
        'complexity 抑制。TODO(#557) で責務分割して解消する計画がコメントに残っている',
      owner: 'saved-tabs application',
      expires: '2027-03-31',
      issue: 557,
    },
    {
      file: 'src/contexts/saved-tabs/application/use-cases/DeleteSavedUrlsUseCase.ts',
      kind: 'suppression',
      count: 1,
      reason:
        'complexity 抑制。TODO(#557) で責務分割して解消する計画がコメントに残っている',
      owner: 'saved-tabs application',
      expires: '2027-03-31',
      issue: 557,
    },
  ]

/** 400 行超を許容する内層ファイルと、その上限行数（実測値）。 */
export type InnerLayerOversizedFileEntry = {
  readonly file: string
  /** 実測行数。この行数を超える増加は失敗する。 */
  readonly maxLines: number
  readonly reason: string
  readonly owner: string
  readonly expires: string
  readonly issue: number
}

/** 400 行超ファイルの台帳。新規の 400 行超はこの台帳への追加が必要。 */
export const INNER_LAYER_OVERSIZED_FILES: readonly InnerLayerOversizedFileEntry[] =
  [
    {
      file: 'src/contexts/saved-tabs/domain/services/PersistenceIntegrityChecker.ts',
      maxLines: 702,
      reason:
        '永続化整合性検査の単一責務サービス。分割は後続の責務分離 Issue で扱う',
      owner: 'saved-tabs domain',
      expires: '2027-03-31',
      issue: 1200,
    },
    {
      file: 'src/contexts/saved-tabs/application/services/SavedTabsOrganizationPlanningService.ts',
      maxLines: 479,
      reason: '整理計画の単一責務サービス。現状以上の増加を ratchet で抑止する',
      owner: 'saved-tabs application',
      expires: '2027-03-31',
      issue: 1200,
    },
    {
      file: 'src/contexts/saved-tabs/application/services/SemanticSearchService.ts',
      maxLines: 469,
      reason: '意味検索の単一責務サービス。現状以上の増加を ratchet で抑止する',
      owner: 'saved-tabs application',
      expires: '2027-03-31',
      issue: 1200,
    },
    {
      file: 'src/contexts/saved-tabs/domain/services/ExpiredUrlRecoveryService.ts',
      maxLines: 468,
      reason: '期限切れ URL 復旧の単一責務サービス。現状以上の増加を抑止する',
      owner: 'saved-tabs domain',
      expires: '2027-03-31',
      issue: 1200,
    },
    {
      file: 'src/contexts/saved-tabs/application/use-cases/OpenAllSavedUrlsUseCase.ts',
      maxLines: 436,
      reason: '一括オープン use-case。現状以上の増加を ratchet で抑止する',
      owner: 'saved-tabs application',
      expires: '2027-03-31',
      issue: 1200,
    },
  ]

/** 内層 production ファイルの行数 ratchet 閾値（新規ファイル向け）。 */
export const INNER_LAYER_MAX_FILE_LINES = 400
