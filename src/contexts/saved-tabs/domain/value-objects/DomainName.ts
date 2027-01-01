import { SavedTabsDomainError } from '@/contexts/saved-tabs/domain/errors/SavedTabsDomainError'

declare const domainNameBrand: unique symbol

/**
 * 保存タブのドメイン名を表す不変値オブジェクト。
 *
 * `example.com` のような hostname を想定し、空文字列・空白のみ・
 * スキーム付き文字列（`https://...`）は不正値として扱う。
 * 比較を安定させるため、内部表現は小文字に正規化して保持する。
 *
 * @example
 * ```ts
 * const domain = createDomainName('Example.com')
 * domainNameToString(domain) // 'example.com'
 * ```
 */
export type DomainName = string & { readonly [domainNameBrand]: 'DomainName' }

const SCHEME_SEPARATOR = '://'

/**
 * ドメインのない URL をまとめた保存済みコレクションの、読み込み時の代替名。
 *
 * #1269 の修正前は `file:///` などを空のドメイン名で保存していた。`DomainName`
 * は空文字列を許さないため、そのままでは一覧全体を読み込めない。`<` は host に
 * 使えない文字なので、実在するドメインとは衝突しない。
 */
export const HOSTLESS_DOMAIN_NAME = '<hostless>'

/**
 * スキーム付き URL 文字列から hostname を取り出し、
 * `createDomainName` に渡せる形へ正規化する。
 *
 * 旧 chrome.storage やインポートデータの `domain` フィールドに
 * `https://example.com` のような URL 形式が入っていたケースの互換用。
 * スキームが無い場合は入力をそのまま返し、パース失敗時も入力をそのまま返す
 *（後段の `createDomainName` で再度弾く）。
 */
export const normalizeDomainString = (value: string): string => {
  if (!value.includes(SCHEME_SEPARATOR)) {
    return value
  }
  try {
    return new URL(value).hostname
  } catch {
    return value
  }
}

/**
 * `DomainName` 値オブジェクトを生成する。
 *
 * 入力は trim と小文字化のみを行い、`hostname` 抽出のような
 * 重い処理は行わない（呼び出し側で URL から hostname を取り出す前提）。
 */
export const createDomainName = (value: string): DomainName => {
  if (typeof value !== 'string') {
    throw new SavedTabsDomainError(
      'ドメイン名は文字列で指定してください',
      'INVALID_DOMAIN_NAME',
    )
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    throw new SavedTabsDomainError(
      'ドメイン名は空文字列にできません',
      'INVALID_DOMAIN_NAME',
    )
  }
  if (trimmed.includes(SCHEME_SEPARATOR)) {
    throw new SavedTabsDomainError(
      'ドメイン名にスキームを含めることはできません',
      'INVALID_DOMAIN_NAME',
    )
  }
  // OK: createDomainName は正規化後のブランド型タグ付けに限定
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- branded primitive constructor boundary after runtime validation
  return trimmed.toLowerCase() as DomainName
}

/**
 * `createDomainName` の安全版。`normalizeDomainString` で正規化した結果が
 * 不正（空文字列・スキーム残留・パース失敗で hostname が取れない等）の場合は
 * 例外を投げず `null` を返す。
 *
 * 旧ストレージの `parentCategories[].domainNames` に混入した不正エントリ
 * （`https://` の host-less スキーム、`://invalid` のパース失敗形など）を、
 * カテゴリ全体の読み込み失敗にせず個別にスキップするために使う
 * (CodeRabbit PR #625 review 指摘)。
 */
export const tryCreateDomainName = (value: string): DomainName | null => {
  try {
    return createDomainName(normalizeDomainString(value))
  } catch {
    return null
  }
}

/**
 * `DomainName` を生文字列へ戻す。永続化や UI へ渡すための変換口。
 */
export const domainNameToString = (domain: DomainName): string => domain

/**
 * 2 つの `DomainName` を比較する。生成時に正規化済みのため大小文字差は出ない。
 */
export const equalsDomainName = (a: DomainName, b: DomainName): boolean =>
  a === b
