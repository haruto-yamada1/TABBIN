import { expect, it } from 'vitest'

import type { SavedTabsMutableState } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsSessionPort'

import { findHiddenUrls, relistHiddenUrls } from './HiddenUrlRecoveryService'

const createState = (url: string): SavedTabsMutableState => ({
  categories: [],
  collections: [],
  groups: [],
  memberships: [],
  urls: [
    {
      firstSavedAt: 10,
      id: 'hidden',
      lastSavedAt: 10,
      normalizedUrl: url,
      title: 'Hidden',
      updatedAt: 10,
      url,
    },
  ],
})

const relist = (state: SavedTabsMutableState, timestamp: number) =>
  relistHiddenUrls(state, new Set(['hidden']), {
    idGenerator: () => 'site',
    timestamp,
  })

// 空ドメインのサイトは、一覧全体の読み込みを止める (#1269)。
it('ドメインのない URL は、サイトを作らずプロジェクトだけへ戻す', () => {
  const state = createState('file:///tmp/notes.txt')

  expect(relist(state, 20)).toBe(1)

  expect(state.collections.map(({ id }) => id)).toEqual([
    'custom-uncategorized',
  ])
  expect(state.memberships.map(({ collectionId }) => collectionId)).toEqual([
    'custom-uncategorized',
  ])
  expect(findHiddenUrls(state)).toEqual([])
})

it('時計が戻っていても、保存日時を前の値より過去にしない (#1310)', () => {
  const state = createState('https://example.com/')

  relist(state, 5)

  expect(state.urls[0]).toMatchObject({ lastSavedAt: 10, updatedAt: 10 })
})
