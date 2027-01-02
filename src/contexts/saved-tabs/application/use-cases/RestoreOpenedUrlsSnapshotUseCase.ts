import type {
  OpenedUrlsRestoreSnapshot,
  RestoreOpenedUrlsSnapshotCommand,
} from '@/contexts/saved-tabs/application/commands/RestoreOpenedUrlsSnapshotCommand'
import type { RestoredSnapshotDto } from '@/contexts/saved-tabs/application/dto/RestoredSnapshotDto'
import type {
  SavedTabsParentCategoryDto,
  SavedTabsUrlRecordDto,
} from '@/contexts/saved-tabs/application/dto/SavedTabsPresentationDto'
import {
  toSavedTabsCustomProjectDto,
  toSavedTabsParentCategoryDto,
  toSavedTabsTabGroupDto,
} from '@/contexts/saved-tabs/application/mappers/SavedTabsPresentationMapper'
import type { CollectionProjectionDto } from '@/contexts/saved-tabs/domain/dto/CollectionProjectionDto'
import { createCustomProject } from '@/contexts/saved-tabs/domain/entities/CustomProject'
import type { CustomProject } from '@/contexts/saved-tabs/domain/entities/CustomProject'
import { createParentCategory } from '@/contexts/saved-tabs/domain/entities/ParentCategory'
import { createTabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import type { TabGroup } from '@/contexts/saved-tabs/domain/entities/TabGroup'
import { createUrlRecord } from '@/contexts/saved-tabs/domain/entities/UrlRecord'
import type { CustomProjectRepository } from '@/contexts/saved-tabs/domain/repositories/CustomProjectRepository'
import type { ParentCategoryRepository } from '@/contexts/saved-tabs/domain/repositories/ParentCategoryRepository'
import type { TabGroupRepository } from '@/contexts/saved-tabs/domain/repositories/TabGroupRepository'
import type { UrlRecordRepository } from '@/contexts/saved-tabs/domain/repositories/UrlRecordRepository'
import {
  mergeDeletedRecords,
  selectDeletedRecords,
} from '@/contexts/saved-tabs/domain/services/DeletionUndoMerger'
import type { UndoRecords } from '@/contexts/saved-tabs/domain/services/DeletionUndoMerger'
import { createCustomProjectId } from '@/contexts/saved-tabs/domain/value-objects/CustomProjectId'

/**
 * `RestoreOpenedUrlsSnapshotUseCase` が依存する repository 群。
 *
 * `ParentCategoryRepository` もオプション扱いとし、snapshot に
 * `parentCategories` が含まれる場合のみ保存する。
 */
export type RestoreOpenedUrlsSnapshotUseCaseDeps = {
  readonly tabGroupRepository: TabGroupRepository
  readonly urlRecordRepository: UrlRecordRepository
  readonly customProjectRepository: CustomProjectRepository
  readonly parentCategoryRepository: ParentCategoryRepository
}

/**
 * `RestoreOpenedUrlsSnapshotUseCase` の関数型。
 */
export type RestoreOpenedUrlsSnapshotUseCase = (
  command: RestoreOpenedUrlsSnapshotCommand,
) => Promise<RestoredSnapshotDto>

type Records = UndoRecords<SavedTabsUrlRecordDto>

const toRecords = (
  aggregates: readonly CollectionProjectionDto[],
  urls: Records['urls'],
): Records => ({
  categories: aggregates.flatMap(
    ({ collectionCategories }) => collectionCategories,
  ),
  collections: aggregates.map(({ collection }) => collection),
  memberships: aggregates.flatMap(({ memberships }) => memberships),
  urls,
})

const toAggregates = ({ categories, collections, memberships }: Records) => {
  const categoriesById = Map.groupBy(categories, (row) => row.collectionId)
  const membershipsById = Map.groupBy(memberships, (row) => row.collectionId)
  const tabGroups: TabGroup[] = []
  const customProjects: CustomProject[] = []
  for (const collection of collections) {
    const { definition, id } = collection
    const related = {
      collectionCategories: categoriesById.get(id) ?? [],
      memberships: membershipsById.get(id) ?? [],
    }
    if (definition.type === 'domain') {
      tabGroups.push(
        createTabGroup({
          ...related,
          collection: { ...collection, definition },
        }),
      )
    } else {
      customProjects.push(
        createCustomProject({
          ...related,
          collection: { ...collection, definition },
        }),
      )
    }
  }
  return { customProjects, tabGroups }
}

/** snapshot のうち復元する記録。`deleted` があれば、その削除で失われた分に絞る。 */
const toLostRecords = (snapshot: OpenedUrlsRestoreSnapshot): Records => {
  const records = toRecords(
    [...(snapshot.savedTabs ?? []), ...(snapshot.customProjects ?? [])],
    snapshot.urlRecords ?? [],
  )
  return snapshot.deleted
    ? selectDeletedRecords(records, snapshot.deleted)
    : records
}

/** 復元する URL だけを足し、いまある URL の記録は日時も含めて変えない。 */
const appendUrlRecords = async (
  repository: UrlRecordRepository,
  restored: readonly SavedTabsUrlRecordDto[],
): Promise<void> => {
  const [existing, existingRaw] = await Promise.all([
    repository.findAll(),
    repository.findAllRaw?.(),
  ])
  await repository.saveAll([...existing, ...restored.map(createUrlRecord)])
  if (existingRaw && repository.findAllRaw && repository.restoreAllRaw) {
    const restoredIds = new Set(restored.map(({ id }) => id))
    const saved = await repository.findAllRaw()
    await repository.restoreAllRaw([
      ...existingRaw,
      ...saved.filter(({ id }) => restoredIds.has(id)),
    ])
  }
}

/** いまは無い親カテゴリだけを足す。いまある親カテゴリの名前と所属は変えない。 */
const appendParentCategories = async (
  repository: ParentCategoryRepository,
  missing: readonly SavedTabsParentCategoryDto[],
  tabGroups: readonly TabGroup[],
): Promise<void> => {
  const restored = missing.map((category) => {
    const referencedIds = new Set(category.collections.map(({ id }) => id))
    return createParentCategory({
      ...category,
      collections: tabGroups
        .filter(({ collection: { groupId }, id }) =>
          groupId === undefined
            ? referencedIds.has(id)
            : groupId === category.id,
        )
        .map(({ collection, id }) => ({
          domain: collection.definition.domain,
          id,
        })),
    })
  })
  await repository.saveAll([...(await repository.findAll()), ...restored])
}

/** いまの並び順を保ち、並び順に無いプロジェクトだけを末尾へ足す。 */
const appendCustomProjectOrder = async (
  repository: CustomProjectRepository,
  snapshotOrder: readonly string[],
): Promise<readonly string[]> => {
  const current = await repository.findOrder()
  const order = new Set<string>([
    ...current,
    ...snapshotOrder.filter((id) => id.length > 0),
  ])
  if (order.size > current.length) {
    await repository.saveOrder([...order].map(createCustomProjectId))
  }
  return [...order]
}

/**
 * `RestoreOpenedUrlsSnapshotUseCase` を生成する。
 *
 * 責務:
 * 1. 削除で失われた項目だけを、いま保存されている状態へ統合する。
 * 2. 統合後の状態を `RestoredSnapshotDto` にまとめて返す。
 *
 * マージ戦略 (issue #1273):
 * - いま保存されている項目は消さず、値も置き換えない。削除後に保存した URL、
 *   作成・変更したカテゴリ、プロジェクト、並び順はそのまま残る。
 * - 削除後に保存し直された URL とサイトは、いまの記録を残し、復元する所属と
 *   設定をその ID へ付け替える。同じ URL やサイトの記録を2件にしない
 *   （issue #1268）。
 * - `snapshot.deleted` があれば、その削除の対象だけを復元する。削除後に別の
 *   操作で消した項目は復活させない。
 */
export const createRestoreOpenedUrlsSnapshotUseCase = (
  deps: RestoreOpenedUrlsSnapshotUseCaseDeps,
): RestoreOpenedUrlsSnapshotUseCase => {
  return async ({ snapshot }) => {
    const [
      tabGroups,
      customProjects,
      urlRecords,
      rawUrlRecords,
      parentCategories,
    ] = await Promise.all([
      deps.tabGroupRepository.findAll(),
      deps.customProjectRepository.findAll(),
      deps.urlRecordRepository.findAll(),
      deps.urlRecordRepository.findAllRaw?.(),
      deps.parentCategoryRepository.findAll(),
    ])
    const parentCategoryIds = new Set<string>(
      parentCategories.map(({ id }) => id),
    )
    const missingParentCategories = (snapshot.parentCategories ?? []).filter(
      ({ id }) => !snapshot.deleted && !parentCategoryIds.has(id),
    )
    const lost = toLostRecords(snapshot)
    const normalizedUrlById = new Map<string, string>(
      rawUrlRecords?.map(({ id, normalizedUrl }) => [id, normalizedUrl]),
    )
    // 取り込んだ記録は `url` と `normalizedUrl` が違うことがある。`url` だけで
    // 比べると別の URL とみなし、同じ URL が2件になって保存に失敗する (#1268)。
    const currentUrls = urlRecords.map((record) => ({
      ...record,
      normalizedUrl: normalizedUrlById.get(record.id) ?? record.url,
    }))
    const merged = mergeDeletedRecords(
      toRecords([...tabGroups, ...customProjects], currentUrls),
      lost,
      new Set([
        ...parentCategoryIds,
        ...missingParentCategories.map(({ id }) => id),
      ]),
    )
    const aggregates = toAggregates(merged)
    const currentUrlIds = new Set<string>(urlRecords.map(({ id }) => id))
    const restoredUrlRecords = merged.urls.filter(
      ({ id }) => !currentUrlIds.has(id),
    )
    const restoredTabGroupCount = lost.collections.filter(
      ({ definition }) => definition.type === 'domain',
    ).length

    if (restoredTabGroupCount > 0) {
      await deps.tabGroupRepository.saveAll(aggregates.tabGroups)
    }
    if (restoredUrlRecords.length > 0) {
      await appendUrlRecords(deps.urlRecordRepository, restoredUrlRecords)
    }
    if (
      lost.collections.some(({ definition }) => definition.type === 'custom')
    ) {
      await deps.customProjectRepository.saveAll(aggregates.customProjects)
    }
    if (missingParentCategories.length > 0) {
      await appendParentCategories(
        deps.parentCategoryRepository,
        missingParentCategories,
        aggregates.tabGroups,
      )
    }
    const restoredCustomProjectOrder =
      snapshot.customProjectOrder && !snapshot.deleted
        ? await appendCustomProjectOrder(
            deps.customProjectRepository,
            snapshot.customProjectOrder,
          )
        : undefined

    return {
      ...(restoredCustomProjectOrder ? { restoredCustomProjectOrder } : {}),
      restoredCustomProjects: (
        await deps.customProjectRepository.findAll()
      ).map(toSavedTabsCustomProjectDto),
      restoredParentCategories: (
        await deps.parentCategoryRepository.findAll()
      ).map(toSavedTabsParentCategoryDto),
      restoredTabGroupCount,
      restoredTabGroups: (await deps.tabGroupRepository.findAll()).map(
        toSavedTabsTabGroupDto,
      ),
      restoredUrlRecords,
    }
  }
}
