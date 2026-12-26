import { createSavedUrlMonthQueries } from '@/contexts/ai-chat/public-api'
import { isTimestampInLocalMonth } from '@/utils/localDateTime'

export const { findUrlsAddedInMonth, findSavedUrlsAddedInMonthPage } =
  createSavedUrlMonthQueries(isTimestampInLocalMonth)

export {
  DEFAULT_SAVED_URL_PAGE,
  DEFAULT_SAVED_URL_PAGE_SIZE,
  MAX_SAVED_URL_PAGE_SIZE,
  listSavedUrlPage,
  normalizeSavedUrlPageOptions,
  paginateSavedUrlRecords,
  paginateValues,
  searchSavedUrlsPage,
  sortSavedUrlRecords,
} from '@/contexts/ai-chat/public-api'
