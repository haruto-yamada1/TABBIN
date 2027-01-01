import type { UserSettings } from '@/contexts/settings/public-api'

import type { BackupExportOmission } from './backupExportOmission'
import { ALL_BACKUP_IMPORT_SECTIONS } from './BackupV2ImportDiff'
import type { BackupImportSelection } from './BackupV2ImportDiff'
import { countBackupV2Entities } from './BackupV2Inspector'
import type { BackupPreviewEntityCounts } from './BackupV2Inspector'
import { BackupEnvelopeV2Schema } from './BackupV2Schema'
import type { BackupDataV2, BackupEnvelopeV2 } from './BackupV2Schema'

export type BackupExportSelection = {
  readonly sections: BackupImportSelection
  readonly collectionIds: readonly string[]
  readonly includeUncollectedUrls: boolean
}

/** 選択画面に並べるドメインとプロジェクト。 */
export type BackupExportCollection = Pick<
  BackupDataV2['savedTabs']['collections'][number],
  'id' | 'name'
>

/** `collections` には、上限を超える項目を除く前の一覧を渡す。 */
export const createBackupExportSelection = (
  collections: readonly BackupExportCollection[],
): BackupExportSelection => ({
  sections: { ...ALL_BACKUP_IMPORT_SECTIONS },
  collectionIds: collections.map(({ id }) => id),
  includeUncollectedUrls: true,
})

const selectSavedTabs = (
  savedTabs: BackupDataV2['savedTabs'],
  selection: BackupExportSelection,
): BackupDataV2['savedTabs'] => {
  if (!selection.sections.savedTabs) {
    return {
      categories: [],
      collections: [],
      groups: [],
      memberships: [],
      urls: [],
    }
  }

  const collectionIds = new Set(selection.collectionIds)
  if (
    selection.includeUncollectedUrls &&
    savedTabs.collections.every(({ id }) => collectionIds.has(id))
  ) {
    // A complete backup also preserves groups without any collections.
    return savedTabs
  }

  const collections = savedTabs.collections.filter(({ id }) =>
    collectionIds.has(id),
  )
  const selectedCollectionIds = new Set(collections.map(({ id }) => id))
  const memberships = savedTabs.memberships.filter(({ collectionId }) =>
    selectedCollectionIds.has(collectionId),
  )
  const selectedUrlIds = new Set(memberships.map(({ urlId }) => urlId))
  const collectedUrlIds = new Set(
    savedTabs.memberships.map(({ urlId }) => urlId),
  )
  const groupIds = new Set(collections.map(({ groupId }) => groupId))

  return {
    categories: savedTabs.categories.filter(({ collectionId }) =>
      selectedCollectionIds.has(collectionId),
    ),
    collections,
    groups: savedTabs.groups.filter(({ id }) => groupIds.has(id)),
    memberships,
    urls: savedTabs.urls.filter(
      ({ id }) =>
        selectedUrlIds.has(id) ||
        (selection.includeUncollectedUrls && !collectedUrlIds.has(id)),
    ),
  }
}

/** 選択したデータに属する、除かれた項目だけを返す。 */
export const selectBackupExportOmissions = (
  omissions: readonly BackupExportOmission[],
  selection: BackupExportSelection,
): readonly BackupExportOmission[] => {
  const selectedIds = new Set(selection.collectionIds)
  return omissions.filter(({ collectionIds, section }) => {
    if (!selection.sections[section]) {
      return false
    }
    if (section === 'aiChat') {
      return true
    }
    return collectionIds.length === 0
      ? selection.includeUncollectedUrls
      : collectionIds.some((id) => selectedIds.has(id))
  })
}

export const prepareBackupExport = (
  backup: BackupEnvelopeV2,
  selection: BackupExportSelection,
  defaultSettings: UserSettings,
): {
  readonly envelope: BackupEnvelopeV2
  readonly counts: BackupPreviewEntityCounts
} => {
  const { sections } = selection
  const envelope = BackupEnvelopeV2Schema.parse({
    ...backup,
    data: {
      analyticsViews: sections.analyticsViews ? backup.data.analyticsViews : [],
      conversations: sections.aiChat ? backup.data.conversations : [],
      messages: sections.aiChat ? backup.data.messages : [],
      savedTabs: selectSavedTabs(backup.data.savedTabs, selection),
      userSettings: sections.userSettings
        ? backup.data.userSettings
        : defaultSettings,
    },
  })
  return { envelope, counts: countBackupV2Entities(envelope.data) }
}
