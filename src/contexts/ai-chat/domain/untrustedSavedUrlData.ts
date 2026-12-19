import { listSavedUrlPage } from '@/contexts/ai-chat/domain/savedUrlQuery'
import type { SavedUrlRecord } from '@/contexts/ai-chat/domain/savedUrlQuery'

/** 未信頼な保存済みURLデータを prompt へ渡す際の開始境界マーカー。 */
export const UNTRUSTED_SAVED_URL_DATA_OPEN = '[BEGIN UNTRUSTED SAVED URL DATA]'
/** 未信頼な保存済みURLデータを prompt へ渡す際の終了境界マーカー。 */
export const UNTRUSTED_SAVED_URL_DATA_CLOSE = '[END UNTRUSTED SAVED URL DATA]'
const UNTRUSTED_MARKER_REPLACEMENT = '[untrusted marker removed]'
/** 未信頼フィールド1件の最大コードポイント数。 */
export const MAX_UNTRUSTED_SAVED_URL_FIELD_LENGTH = 500
/** context へ含める直近の保存済みURL件数。 */
export const RECENT_SAVED_URL_CONTEXT_LIMIT = 20

// Control, bidi, zero-width, and line-separator characters could make saved
// data look like new prompt instructions or spoof how the text is displayed.
const UNSAFE_UNTRUSTED_TEXT_CHARACTERS =
  // eslint-disable-next-line eslint/no-control-regex -- The control range is the boundary being normalized.
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g
const BOUNDARY_MARKER_PATTERN = /\[(?:BEGIN|END) UNTRUSTED SAVED URL DATA\]/gi

const truncateCodePoints = (value: string, maxLength: number): string => {
  const characters = Array.from(value)
  return characters.length <= maxLength
    ? value
    : characters.slice(0, maxLength).join('')
}

/**
 * 未信頼テキストを prompt 境界の内側へ安全に入れられる形へ正規化する。
 * 制御文字・双方向制御・境界マーカー自体を除去し、長さを制限する。
 */
export const sanitizeUntrustedSavedUrlText = (value: string): string =>
  truncateCodePoints(
    value
      .replace(UNSAFE_UNTRUSTED_TEXT_CHARACTERS, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(BOUNDARY_MARKER_PATTERN, UNTRUSTED_MARKER_REPLACEMENT),
    MAX_UNTRUSTED_SAVED_URL_FIELD_LENGTH,
  )

const formatSavedUrlContextEntry = (
  record: SavedUrlRecord,
  index: number,
): string =>
  [
    `${index + 1}.`,
    sanitizeUntrustedSavedUrlText(record.title),
    '|',
    sanitizeUntrustedSavedUrlText(record.url),
    '|',
    `domain=${sanitizeUntrustedSavedUrlText(record.domain)}`,
  ].join(' ')

/** context summary に必要な表示文言。言語解決は呼び出し側が注入する。 */
export type SavedUrlContextMessages = {
  readonly recentTabs: string
  readonly savedTabsCount: (count: number) => string
  readonly untrustedSavedUrlNotice: string
}

/**
 * 保存済みURLを未信頼データとして境界マーカーで囲んだ summary を作る。
 * 保存データが system / user の指示へ昇格しないよう、件数・見出しは
 * 呼び出し側の信頼できる文言だけを使い、レコード内容は sanitize する。
 */
export const buildSavedUrlContextSummary = (
  records: readonly SavedUrlRecord[],
  messages: SavedUrlContextMessages,
): string => {
  const recentSavedUrlPage = listSavedUrlPage([...records], {
    page: 1,
    pageSize: RECENT_SAVED_URL_CONTEXT_LIMIT,
    sortDirection: 'desc',
  })

  return [
    messages.savedTabsCount(recentSavedUrlPage.totalItems),
    messages.recentTabs,
    messages.untrustedSavedUrlNotice,
    UNTRUSTED_SAVED_URL_DATA_OPEN,
    ...recentSavedUrlPage.items.map(formatSavedUrlContextEntry),
    UNTRUSTED_SAVED_URL_DATA_CLOSE,
  ].join('\n')
}
