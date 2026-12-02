import { describe, expect, it } from 'vitest'

import { BackupMapper, inspectBackupV2 } from '@/contexts/backup/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'

import backup from './fixtures/backup-v2-current.json'

const inspection = inspectBackupV2(backup)

describe('BackupMapper canonical ordering', () => {
  it('orders ids where one is a prefix of another by code points and length', () => {
    const snapshot = BackupMapper.toLogicalSnapshot(inspection.data, 3)
    const baseUrl = {
      firstSavedAt: 1,
      id: 'base',
      lastSavedAt: 1,
      normalizedUrl: 'https://base.example.test/',
      title: 'Base',
      updatedAt: 1,
      url: 'https://base.example.test/',
    }
    const withPrefixIds = {
      ...snapshot,
      savedTabs: {
        ...snapshot.savedTabs,
        urls: ['ab', 'a', 'aa', 'a'].map((id) => ({ ...baseUrl, id })),
      },
    }

    const result = BackupMapper.toBackupData(
      withPrefixIds,
      inspection.data.userSettings,
    )

    expect(result.savedTabs.urls.map(({ id }) => id)).toEqual([
      'a',
      'a',
      'aa',
      'ab',
    ])
  })

  it('rejects user settings that are not JSON-safe', () => {
    const snapshot = BackupMapper.toLogicalSnapshot(inspection.data, 3)
    const unsafeSettings = {
      ...inspection.data.userSettings,
      ollamaModel: 10n,
    } as unknown as UserSettings

    expect(() =>
      BackupMapper.toBackupData(snapshot, unsafeSettings),
    ).toThrowError(new TypeError('User settings must be JSON-safe'))
  })
})
