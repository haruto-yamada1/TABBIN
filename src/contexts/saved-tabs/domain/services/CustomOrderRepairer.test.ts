import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'

import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/entities/PersistenceModelV2'
import { fastCheckParameters } from '@/test/arbitraries/persistence/fastCheckParameters'
import { validPersistenceV2SnapshotArbitrary } from '@/test/arbitraries/persistence/persistenceSnapshotArbitrary'
import {
  createCustomCollectionFixture,
  createDomainCollectionFixture,
  createMembershipFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import { repairOverlappingCustomOrders } from './CustomOrderRepairer'

const createSnapshot = (
  overrides: Partial<PersistenceV2Snapshot>,
): PersistenceV2Snapshot => ({
  categories: [],
  collections: [],
  groups: [],
  memberships: [],
  urls: [],
  ...overrides,
})

const projects = (...orders: readonly (readonly [string, number])[]) =>
  orders.map(([id, sortOrder]) =>
    createCustomCollectionFixture(id, id, 1, sortOrder),
  )

const memberships = (
  collectionId: string,
  ...orders: readonly (readonly [string, number])[]
) =>
  orders.map(([urlId, sortOrder]) =>
    createMembershipFixture(collectionId, urlId, 1, sortOrder),
  )

/** 画面と同じく、番号の順に並べ、同じ番号は記録の順のままにする。 */
const inOrder = <Item extends { readonly sortOrder: number }>(
  items: readonly Item[],
) => items.toSorted((left, right) => left.sortOrder - right.sortOrder)

const isOverlapping = (items: readonly { readonly sortOrder: number }[]) =>
  new Set(items.map(({ sortOrder }) => sortOrder)).size !== items.length

describe('repairOverlappingCustomOrders (#1316)', () => {
  it('番号が重なったプロジェクトを、番号と ID の順で 0 から振り直す', () => {
    const snapshot = createSnapshot({
      collections: projects(['a', 2], ['b', 0], ['c', 1], ['d', 0]),
    })

    expect(repairOverlappingCustomOrders(snapshot)).toEqual({
      ...snapshot,
      collections: projects(['a', 3], ['b', 0], ['c', 2], ['d', 1]),
    })
  })

  it('番号が重なった一覧の URL だけを振り直し、ほかのプロジェクトは変えない', () => {
    const untouched = memberships('other', ['x', 1024], ['y', 4096])
    const snapshot = createSnapshot({
      collections: projects(['other', 5], ['project', 9]),
      memberships: [
        ...untouched,
        ...memberships('project', ['x', 1], ['y', 0], ['z', 0]),
      ],
    })

    const repaired = repairOverlappingCustomOrders(snapshot)

    expect(repaired).toEqual({
      ...snapshot,
      memberships: [
        ...untouched,
        ...memberships('project', ['x', 2], ['y', 0], ['z', 1]),
      ],
    })
    expect(repaired.memberships[0]).toBe(untouched[0])
  })

  it('別々のプロジェクトの URL が同じ番号でも、重なりとみなさない', () => {
    const snapshot = createSnapshot({
      collections: projects(['a', 0], ['b', 1]),
      memberships: [
        ...memberships('a', ['x', 0], ['y', 1]),
        ...memberships('b', ['x', 0], ['y', 1]),
      ],
    })

    expect(repairOverlappingCustomOrders(snapshot)).toBe(snapshot)
  })

  it('Domain モードの番号は、重なっていても変えない', () => {
    const snapshot = createSnapshot({
      collections: [
        createDomainCollectionFixture('a', 'a.example', 1, 0),
        createDomainCollectionFixture('b', 'b.example', 1, 0),
        ...projects(['c', 0]),
      ],
      memberships: memberships('a', ['x', 0], ['y', 0]),
    })

    expect(repairOverlappingCustomOrders(snapshot)).toBe(snapshot)
  })

  it('記録の渡し方の順番が違っても、同じ番号になる', () => {
    const collections = projects(['a', 1], ['b', 0], ['c', 0], ['d', 1])
    const orderOf = (items: PersistenceV2Snapshot['collections']) =>
      Object.fromEntries(
        repairOverlappingCustomOrders(
          createSnapshot({ collections: items }),
        ).collections.map(({ id, sortOrder }) => [id, sortOrder]),
      )

    expect(orderOf(collections)).toEqual({ a: 2, b: 0, c: 1, d: 3 })
    expect(orderOf(collections.toReversed())).toEqual(orderOf(collections))
  })

  it('どのデータでも、重なりがなくなり、2 回目は何も変えず、並び順のほかは残る', () => {
    fc.assert(
      fc.property(
        validPersistenceV2SnapshotArbitrary,
        // 重なりが起きやすいように、番号の範囲を狭める。
        fc.integer({ max: 4, min: 1 }),
        (valid, range) => {
          const narrow = <Item extends { readonly sortOrder: number }>(
            item: Item,
          ) => ({ ...item, sortOrder: item.sortOrder % range })
          const snapshot = {
            ...valid,
            collections: valid.collections.map(narrow),
            memberships: valid.memberships.map(narrow),
          }
          const repaired = repairOverlappingCustomOrders(snapshot)
          const customs = repaired.collections.filter(
            ({ definition }) => definition.type === 'custom',
          )

          expect(isOverlapping(customs)).toBe(false)
          for (const { id } of customs) {
            expect(
              isOverlapping(
                repaired.memberships.filter(
                  ({ collectionId }) => collectionId === id,
                ),
              ),
            ).toBe(false)
          }
          expect(repairOverlappingCustomOrders(repaired)).toBe(repaired)

          const withoutOrder = ({
            collections,
            memberships: saved,
            ...rest
          }: PersistenceV2Snapshot) => ({
            ...rest,
            collections: collections.map((item) => ({ ...item, sortOrder: 0 })),
            memberships: saved.map((item) => ({ ...item, sortOrder: 0 })),
          })
          expect(withoutOrder(repaired)).toEqual(withoutOrder(snapshot))
        },
      ),
      fastCheckParameters,
    )
  })

  it('ID 順の記録では、修復の前後で画面の並びが変わらない', () => {
    const snapshot = createSnapshot({
      collections: projects(['a', 1], ['b', 0], ['c', 1], ['d', 0]),
      memberships: memberships('a', ['w', 2], ['x', 0], ['y', 2], ['z', 0]),
    })
    const repaired = repairOverlappingCustomOrders(snapshot)

    expect(inOrder(repaired.collections).map(({ id }) => id)).toEqual(
      inOrder(snapshot.collections).map(({ id }) => id),
    )
    expect(inOrder(repaired.memberships).map(({ urlId }) => urlId)).toEqual(
      inOrder(snapshot.memberships).map(({ urlId }) => urlId),
    )
  })
})
