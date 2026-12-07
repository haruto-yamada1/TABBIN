import { describe, expect, it } from 'vitest'

import {
  getExpirationPeriodMs,
  isAutoDeletePeriod,
  resolveExpirationCutoff,
} from './expiryPolicy'

describe('expiry policy', () => {
  it('既知の期間だけを受け付け、未知の期間を拒否する', () => {
    expect(isAutoDeletePeriod('never')).toBe(true)
    expect(isAutoDeletePeriod('7days')).toBe(true)
    expect(isAutoDeletePeriod('2days')).toBe(false)
    expect(isAutoDeletePeriod('')).toBe(false)
  })

  it('期間をミリ秒へ変換し、never は null を返す', () => {
    expect(getExpirationPeriodMs('30sec')).toBe(30_000)
    expect(getExpirationPeriodMs('1min')).toBe(60_000)
    expect(getExpirationPeriodMs('1hour')).toBe(3_600_000)
    expect(getExpirationPeriodMs('1day')).toBe(86_400_000)
    expect(getExpirationPeriodMs('7days')).toBe(604_800_000)
    expect(getExpirationPeriodMs('14days')).toBe(1_209_600_000)
    expect(getExpirationPeriodMs('30days')).toBe(2_592_000_000)
    expect(getExpirationPeriodMs('180days')).toBe(15_552_000_000)
    expect(getExpirationPeriodMs('365days')).toBe(31_536_000_000)
    expect(getExpirationPeriodMs('never')).toBeNull()
  })

  it('注入された現在時刻から境界時刻を求め、無効な入力では削除しない', () => {
    const now = 1_800_000_000_000
    expect(resolveExpirationCutoff('1day', now)).toBe(now - 86_400_000)
    expect(resolveExpirationCutoff('30sec', now)).toBe(now - 30_000)
    expect(resolveExpirationCutoff('never', now)).toBeNull()
    expect(resolveExpirationCutoff('unknown', now)).toBeNull()
  })
})
