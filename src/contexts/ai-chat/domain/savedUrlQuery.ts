/**
 * 保存済みURLの読み取り専用レコード。
 * AI Chat の tool / context 構築が必要とする構造だけを持ち、
 * Saved Tabs の永続化型や UI 型には依存しない。
 */
export type SavedUrlRecord = {
  domain: string
  id: string
  parentCategories: string[]
  projectCategories: string[]
  savedAt: number
  savedInProjects: string[]
  savedInTabGroups: string[]
  subCategories: string[]
  title: string
  url: string
}

/** 保存済みURLページの並び順。 */
export type SavedUrlSortDirection = 'asc' | 'desc'

/** 保存済みURLページ取得の入力。 */
export type SavedUrlPageOptions = {
  page?: number
  pageSize?: number
  sortDirection?: SavedUrlSortDirection
}

/** 保存済みURLページ。件数と前後ページ有無を含む読み取り専用結果。 */
export type SavedUrlPage<T> = {
  hasNextPage: boolean
  hasPreviousPage: boolean
  items: T[]
  page: number
  pageSize: number
  sortDirection: SavedUrlSortDirection
  totalItems: number
  totalPages: number
}

export const DEFAULT_SAVED_URL_PAGE = 1
export const DEFAULT_SAVED_URL_PAGE_SIZE = 50
export const MAX_SAVED_URL_PAGE_SIZE = 200

const clampPositiveInteger = (
  value: number | undefined,
  fallback: number,
): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }

  return Math.max(1, Math.trunc(value))
}

/** ページ入力を安全な範囲へ正規化する。 */
export const normalizeSavedUrlPageOptions = (
  options: SavedUrlPageOptions = {},
): Required<
  Pick<SavedUrlPageOptions, 'page' | 'pageSize' | 'sortDirection'>
> => {
  const page = clampPositiveInteger(options.page, DEFAULT_SAVED_URL_PAGE)
  const pageSize = Math.min(
    clampPositiveInteger(options.pageSize, DEFAULT_SAVED_URL_PAGE_SIZE),
    MAX_SAVED_URL_PAGE_SIZE,
  )
  const sortDirection: SavedUrlSortDirection =
    options.sortDirection === 'asc' ? 'asc' : 'desc'

  return {
    page,
    pageSize,
    sortDirection,
  }
}

/** 保存日時の昇順 / 降順へ並び替えた新しい配列を返す。 */
export const sortSavedUrlRecords = (
  records: SavedUrlRecord[],
  sortDirection: SavedUrlSortDirection,
): SavedUrlRecord[] =>
  records.toSorted((left, right) =>
    sortDirection === 'desc'
      ? right.savedAt - left.savedAt
      : left.savedAt - right.savedAt,
  )

/** 任意の値列を指定ページ分だけ切り出す。 */
export const paginateValues = <Value>(
  values: readonly Value[],
  options: SavedUrlPageOptions = {},
): Omit<SavedUrlPage<Value>, 'sortDirection'> => {
  const { page, pageSize } = normalizeSavedUrlPageOptions(options)
  const totalItems = values.length
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
  const startIndex = (page - 1) * pageSize
  const endIndex = startIndex + pageSize

  return {
    hasNextPage: totalPages > 0 && page < totalPages,
    hasPreviousPage: totalItems > 0 && page > 1,
    items: values.slice(startIndex, endIndex),
    page,
    pageSize,
    totalItems,
    totalPages,
  }
}

/** 並び替え済みレコードのページを返す。 */
export const paginateSavedUrlRecords = (
  records: SavedUrlRecord[],
  options: SavedUrlPageOptions = {},
): SavedUrlPage<SavedUrlRecord> => {
  const normalized = normalizeSavedUrlPageOptions(options)
  return {
    ...paginateValues(
      sortSavedUrlRecords(records, normalized.sortDirection),
      normalized,
    ),
    sortDirection: normalized.sortDirection,
  }
}

/** 保存済みURLの一覧ページを返す読み取り専用 query。 */
export const listSavedUrlPage = (
  records: SavedUrlRecord[],
  options: SavedUrlPageOptions = {},
): SavedUrlPage<SavedUrlRecord> => paginateSavedUrlRecords(records, options)

type MatchesMonth = (
  timestamp: number,
  year: number,
  month: number,
  timeZone?: string,
) => boolean

export const createSavedUrlMonthQueries = (
  isTimestampInLocalMonth: MatchesMonth,
) => {
  /** 指定したローカル月へ保存されたレコードだけを返す。 */
  const findUrlsAddedInMonth = (
    records: SavedUrlRecord[],
    year: number,
    month: number,
    timeZone?: string,
  ): SavedUrlRecord[] =>
    records.filter((record) =>
      isTimestampInLocalMonth(record.savedAt, year, month, timeZone),
    )

  /** 指定月のレコードのページを返す。 */
  const findSavedUrlsAddedInMonthPage = (
    records: SavedUrlRecord[],
    options: SavedUrlPageOptions & {
      month: number
      year: number
    },
  ): SavedUrlPage<SavedUrlRecord> =>
    paginateSavedUrlRecords(
      findUrlsAddedInMonth(records, options.year, options.month),
      options,
    )

  return { findUrlsAddedInMonth, findSavedUrlsAddedInMonthPage }
}

/** タイトル・URL・分類へ部分一致するレコードだけを返す。 */
export const searchSavedUrls = (
  records: SavedUrlRecord[],
  query: string,
): SavedUrlRecord[] => {
  const normalizedQuery = query.trim().toLowerCase()

  if (!normalizedQuery) {
    return records
  }

  return records.filter((record) => {
    const haystacks = [
      record.title,
      record.url,
      record.domain,
      ...record.savedInProjects,
      ...record.subCategories,
      ...record.projectCategories,
      ...record.parentCategories,
    ]

    return haystacks.some((value) =>
      value.toLowerCase().includes(normalizedQuery),
    )
  })
}

/** 検索結果のページを返す。 */
export const searchSavedUrlsPage = (
  records: SavedUrlRecord[],
  options: SavedUrlPageOptions & {
    query: string
  },
): SavedUrlPage<SavedUrlRecord> =>
  paginateSavedUrlRecords(searchSavedUrls(records, options.query), options)
