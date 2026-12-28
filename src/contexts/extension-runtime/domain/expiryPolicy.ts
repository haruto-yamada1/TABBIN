import type { AutoDeletePeriod } from '@/types/background'

const SECOND_MS = 1000
const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60
const HOURS_PER_DAY = 24
const THIRTY_SECONDS = 30
const SEVEN_DAYS = 7
const FOURTEEN_DAYS = 14
const THIRTY_DAYS = 30
const ONE_HUNDRED_EIGHTY_DAYS = 180
const THREE_HUNDRED_SIXTY_FIVE_DAYS = 365
const MINUTE_MS = SECONDS_PER_MINUTE * SECOND_MS
const HOUR_MS = MINUTES_PER_HOUR * MINUTE_MS
const DAY_MS = HOURS_PER_DAY * HOUR_MS

const AUTO_DELETE_PERIODS = new Set<string>([
  'never',
  '30sec',
  '1min',
  '1hour',
  '1day',
  '7days',
  '14days',
  '30days',
  '180days',
  '365days',
])

/** 設定値が既知の自動削除期間かどうかを判定する純粋policy。 */
export const isAutoDeletePeriod = (
  period: string,
): period is AutoDeletePeriod => AUTO_DELETE_PERIODS.has(period)

/** 自動削除期間をミリ秒へ変換する。'never' は null（削除しない）。 */
export const getExpirationPeriodMs = (
  period: AutoDeletePeriod,
): number | null => {
  switch (period) {
    case '30sec': {
      return THIRTY_SECONDS * SECOND_MS
    }
    case '1min': {
      return MINUTE_MS
    }
    case '1hour': {
      return HOUR_MS
    }
    case '1day': {
      return DAY_MS
    }
    case '7days': {
      return SEVEN_DAYS * DAY_MS
    }
    case '14days': {
      return FOURTEEN_DAYS * DAY_MS
    }
    case '30days': {
      return THIRTY_DAYS * DAY_MS
    }
    case '180days': {
      return ONE_HUNDRED_EIGHTY_DAYS * DAY_MS
    }
    case '365days': {
      return THREE_HUNDRED_SIXTY_FIVE_DAYS * DAY_MS
    }
    case 'never': {
      return null
    }
    default: {
      return null
    }
  }
}

/**
 * 期限切れ判定の境界時刻を求める純粋policy。
 * 時計は呼び出し境界から now として注入し、'never' と不正な期間は null を返す。
 */
export const resolveExpirationCutoff = (
  period: string,
  now: number,
): number | null => {
  if (!isAutoDeletePeriod(period)) {
    return null
  }
  const periodMs = getExpirationPeriodMs(period)
  return periodMs === null ? null : now - periodMs
}
