import { describe, expect, it } from 'vitest'

import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import { createUrlRecordId } from '@/contexts/saved-tabs/domain/value-objects/UrlRecordId'
import { createTabGroup } from '@/contexts/saved-tabs/testing/createCurrentCollectionFixtures'

import {
  decideUrlRecordIdsToRemoveAfterOpen,
  lookupUrlRecordIdsByUrl,
  removeUrlRecordIdsFromTabGroups,
} from './OpenedUrlRemovalPolicy'

const buildUrlRecord = (id: string, url: string) =>
  createUrlRecord({
    id,
    url,
    title: id,
    savedAt: 1_700_000_000_000,
  })

describe('OpenedUrlRemovalPolicy.decideUrlRecordIdsToRemoveAfterOpen', () => {
  it('removeTabAfterOpen が true なら click 経路の URL を削除対象にする', () => {
    const result = decideUrlRecordIdsToRemoveAfterOpen({
      openedUrls: [
        { urlRecordId: createUrlRecordId('url-1'), origin: 'click' },
        { urlRecordId: createUrlRecordId('url-2'), origin: 'click' },
      ],
      settings: {
        protectFavoriteFromAutoRemoval: false,
        removeTabAfterOpen: true,
        removeTabAfterExternalDrop: false,
      },
    })
    expect([...result]).toStrictEqual([
      createUrlRecordId('url-1'),
      createUrlRecordId('url-2'),
    ])
  })

  it('removeTabAfterOpen が false なら click 経路は削除しない', () => {
    const result = decideUrlRecordIdsToRemoveAfterOpen({
      openedUrls: [
        { urlRecordId: createUrlRecordId('url-1'), origin: 'click' },
      ],
      settings: {
        protectFavoriteFromAutoRemoval: true,
        removeTabAfterOpen: false,
        removeTabAfterExternalDrop: true,
      },
    })
    expect(result.size).toBe(0)
  })

  it('externalDrop は removeTabAfterExternalDrop で判定する', () => {
    const result = decideUrlRecordIdsToRemoveAfterOpen({
      openedUrls: [
        { urlRecordId: createUrlRecordId('url-1'), origin: 'externalDrop' },
      ],
      settings: {
        protectFavoriteFromAutoRemoval: false,
        removeTabAfterOpen: false,
        removeTabAfterExternalDrop: true,
      },
    })
    expect(result.has(createUrlRecordId('url-1'))).toBe(true)
  })

  it.each([
    {
      expected: false,
      favorite: true,
      label: 'ON + favorite + click',
      origin: 'click' as const,
      protect: true,
    },
    {
      expected: true,
      favorite: false,
      label: 'ON + non-favorite + click',
      origin: 'click' as const,
      protect: true,
    },
    {
      expected: true,
      favorite: true,
      label: 'OFF + favorite + click',
      origin: 'click' as const,
      protect: false,
    },
    {
      expected: false,
      favorite: true,
      label: 'ON + favorite + externalDrop',
      origin: 'externalDrop' as const,
      protect: true,
    },
    {
      expected: true,
      favorite: undefined,
      label: 'ON + favorite flag unknown',
      origin: 'click' as const,
      protect: true,
    },
    {
      expected: true,
      favorite: true,
      label: 'OFF + favorite + externalDrop',
      origin: 'externalDrop' as const,
      protect: false,
    },
  ])(
    'favorite protection の削除マトリクス: $label',
    ({ expected, favorite, origin, protect }) => {
      const result = decideUrlRecordIdsToRemoveAfterOpen({
        openedUrls: [
          {
            ...(favorite === undefined ? {} : { isFavorite: favorite }),
            origin,
            urlRecordId: createUrlRecordId('url-1'),
          },
        ],
        settings: {
          protectFavoriteFromAutoRemoval: protect,
          removeTabAfterOpen: true,
          removeTabAfterExternalDrop: true,
        },
      })

      expect(result.has(createUrlRecordId('url-1'))).toBe(expected)
    },
  )

  it('外部ドロップの削除設定が OFF ならクリック設定に関係なく保持する', () => {
    const id = createUrlRecordId('url-1')
    const result = decideUrlRecordIdsToRemoveAfterOpen({
      openedUrls: [{ urlRecordId: id, origin: 'externalDrop' }],
      settings: {
        protectFavoriteFromAutoRemoval: false,
        removeTabAfterOpen: true,
        removeTabAfterExternalDrop: false,
      },
    })

    expect(result.size).toBe(0)
  })

  it('favorite protection が ON でも削除設定 OFF は優先される', () => {
    const result = decideUrlRecordIdsToRemoveAfterOpen({
      openedUrls: [
        {
          isFavorite: true,
          origin: 'click',
          urlRecordId: createUrlRecordId('url-1'),
        },
      ],
      settings: {
        protectFavoriteFromAutoRemoval: true,
        removeTabAfterOpen: false,
        removeTabAfterExternalDrop: false,
      },
    })

    expect(result.size).toBe(0)
  })
})

describe('OpenedUrlRemovalPolicy.lookupUrlRecordIdsByUrl', () => {
  it('URL 文字列に対応する UrlRecordId を抽出する', () => {
    const records = [
      buildUrlRecord('url-1', 'https://example.com/a'),
      buildUrlRecord('url-2', 'https://example.com/b'),
      buildUrlRecord('url-3', 'https://example.com/c'),
    ]
    const result = lookupUrlRecordIdsByUrl({
      urlRecords: records,
      urls: ['https://example.com/a', 'https://example.com/c'],
    })
    expect([...result]).toStrictEqual([
      createUrlRecordId('url-1'),
      createUrlRecordId('url-3'),
    ])
  })

  it('該当しない URL は無視する', () => {
    const result = lookupUrlRecordIdsByUrl({
      urlRecords: [buildUrlRecord('url-1', 'https://example.com/a')],
      urls: ['https://other.example.com'],
    })
    expect(result.size).toBe(0)
  })
})

describe('OpenedUrlRemovalPolicy.removeUrlRecordIdsFromTabGroups', () => {
  it('削除対象 ID を取り除いた TabGroup を返す', () => {
    const group = createTabGroup({
      id: 'group-1',
      domain: 'example.com',
      memberships: ['url-1', 'url-2', 'url-3'].map((urlId) => ({ urlId })),
    })
    const result = removeUrlRecordIdsFromTabGroups({
      tabGroups: [group],
      urlRecordIdsToRemove: new Set([createUrlRecordId('url-2')]),
    })
    expect(result).toHaveLength(1)
    expect(result[0]?.memberships.map(({ urlId }) => urlId)).toStrictEqual([
      'url-1',
      'url-3',
    ])
  })

  it('すべての URL が削除されたら TabGroup ごと除外する', () => {
    const group = createTabGroup({
      id: 'group-1',
      domain: 'example.com',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const result = removeUrlRecordIdsFromTabGroups({
      tabGroups: [group],
      urlRecordIdsToRemove: new Set([createUrlRecordId('url-1')]),
    })
    expect(result).toHaveLength(0)
  })

  it('削除対象が空集合の場合は元の配列をそのまま複製して返す', () => {
    const group = createTabGroup({
      id: 'group-1',
      domain: 'example.com',
      memberships: ['url-1'].map((urlId) => ({ urlId })),
    })
    const result = removeUrlRecordIdsFromTabGroups({
      tabGroups: [group],
      urlRecordIdsToRemove: new Set(),
    })
    expect(result).toStrictEqual([group])
  })

  // 削除対象が別グループにあっても、無関係なグループを変更しない。
  it('対象外グループを保持し、入力の membership を変更しない', () => {
    const retained = createTabGroup({
      id: 'retained',
      domain: 'example.com',
      memberships: [{ urlId: 'url-1' }],
    })
    const changed = createTabGroup({
      id: 'changed',
      domain: 'other.example.com',
      memberships: [{ urlId: 'url-2' }, { urlId: 'url-3' }],
    })
    const result = removeUrlRecordIdsFromTabGroups({
      tabGroups: [retained, changed],
      urlRecordIdsToRemove: new Set([createUrlRecordId('url-2')]),
    })

    expect(result[0]).toBe(retained)
    expect(result[1]?.memberships.map(({ urlId }) => urlId)).toStrictEqual([
      'url-3',
    ])
    expect(changed.memberships.map(({ urlId }) => urlId)).toStrictEqual([
      'url-2',
      'url-3',
    ])
  })

  it('URL 削除後の件数が正しく更新される', () => {
    const group = createTabGroup({
      id: 'group-1',
      domain: 'example.com',
      memberships: ['url-1', 'url-2', 'url-3', 'url-4'].map((urlId) => ({
        urlId,
      })),
    })
    const result = removeUrlRecordIdsFromTabGroups({
      tabGroups: [group],
      urlRecordIdsToRemove: new Set([
        createUrlRecordId('url-2'),
        createUrlRecordId('url-4'),
      ]),
    })
    expect(result[0]?.memberships.map(({ urlId }) => urlId)).toHaveLength(2)
    expect(result[0]?.memberships.map(({ urlId }) => urlId)).toStrictEqual([
      'url-1',
      'url-3',
    ])
  })
})
