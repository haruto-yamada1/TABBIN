import { describe, expect, it } from 'vitest'

import { isDragTimestampCurrent, matchesDragIdentity } from './dragPolicy'

describe('drag policy', () => {
  it('TTLの境界と時計逆行を拒否する', () => {
    expect(isDragTimestampCurrent(100, 99)).toBe(false)
    expect(isDragTimestampCurrent(100, 100)).toBe(true)
    expect(isDragTimestampCurrent(100, 10_099)).toBe(true)
    expect(isDragTimestampCurrent(100, 10_100)).toBe(false)
  })

  it('異なるdragIdやURL、送信元、record IDを拒否する', () => {
    const drag = {
      url: 'https://example.com/',
      dragId: 'd1',
      sourceTabId: 1,
      urlRecordId: 'r1',
    }
    expect(matchesDragIdentity(drag, drag)).toBe(true)
    expect(matchesDragIdentity(drag, { ...drag, dragId: undefined })).toBe(
      false,
    )
    expect(matchesDragIdentity(drag, { ...drag, dragId: 'd2' })).toBe(false)
    expect(matchesDragIdentity(drag, { ...drag, sourceTabId: 2 })).toBe(false)
    expect(matchesDragIdentity(drag, { ...drag, urlRecordId: 'r2' })).toBe(
      false,
    )
    expect(
      matchesDragIdentity(drag, { ...drag, url: 'https://other.example/' }),
    ).toBe(false)
    expect(matchesDragIdentity(drag, { ...drag, urlRecordId: undefined })).toBe(
      true,
    )
    expect(matchesDragIdentity({ ...drag, sourceTabId: undefined }, drag)).toBe(
      true,
    )
  })
})
