import { describe, expect, it } from 'vitest'

import type { SavedTabsMutableState } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsSessionPort'
import {
  buildAnalyticsRecords,
  buildInsightRecords,
} from '@/contexts/saved-tabs/application/queries/buildBackgroundSavedTabsProjectionQuery'

import {
  saveTabs,
  removeSelectedUrls,
} from './BackgroundSavedTabsMutationsService'

const createState = (): SavedTabsMutableState => ({
  categories: [],
  collections: [],
  groups: [],
  memberships: [],
  urls: [],
})

describe('background saved tabs use cases', () => {
  it('保存と再保存はURLを重複させず、既存のタイトル保護と所属を維持する', () => {
    const state = createState()
    let id = 0
    const idGenerator = () => `id-${String(++id)}`
    const first = saveTabs(
      state,
      [{ url: 'https://example.com/', title: 'Original' }],
      { idGenerator, timestamp: 1, preserveExistingTitle: false },
    )
    expect(first.savedUrls).toEqual(['https://example.com/'])
    const result = saveTabs(
      state,
      [{ url: 'https://example.com/', title: 'Updated' }],
      { idGenerator, timestamp: 2, preserveExistingTitle: true },
    )
    expect(result.resavedRefreshedCount).toBe(1)
    expect(state.urls).toHaveLength(1)
    expect(state.urls[0]?.title).toBe('Original')
    expect(state.memberships).toHaveLength(2)
    expect(buildInsightRecords(state)).toHaveLength(1)
    expect(buildAnalyticsRecords(state).length).toBeGreaterThan(0)
    const url = state.urls[0]
    if (!url) {
      throw new Error('missing saved url')
    }
    expect(removeSelectedUrls(state, new Set([url.id]))).toBe(1)
    expect(state.urls).toEqual([])
    expect(state.memberships).toEqual([])
    expect(state.collections.map(({ id }) => id)).toEqual([
      'custom-uncategorized',
    ])
  })

  it('invalid URLを保存せず、状態を変更しない', () => {
    const state = createState()
    const result = saveTabs(state, [{ url: 'invalid' }], {
      idGenerator: () => 'unused',
      timestamp: 1,
      preserveExistingTitle: false,
    })
    expect(result.savedUrls).toEqual([])
    expect(state).toEqual(createState())
  })
})
