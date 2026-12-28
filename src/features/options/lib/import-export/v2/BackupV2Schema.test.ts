import { describe, expect, it } from 'vitest'

import type { BackupSnapshot } from '@/contexts/backup/public-api'
import {
  BackupMapper,
  BACKUP_V2_SCHEMA_VERSION,
  BackupDataV2Schema,
  BackupV2EpochMillisecondsSchema,
  BackupEnvelopeV2Schema,
  PersistenceJsonRecordSchema,
  PersistenceMessageRecordSchema,
  PersistenceV2CollectionCategorySchema,
  PersistenceV2CollectionGroupSchema,
  PersistenceV2CollectionMembershipSchema,
  PersistenceV2CollectionSchema,
  PersistenceV2UrlSchema,
} from '@/contexts/backup/public-api'
import type { PersistenceV2Snapshot } from '@/contexts/saved-tabs/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'

const userSettings = {
  clickBehavior: 'saveCurrentTab',
  confirmDeleteAll: true,
  confirmDeleteEach: true,
  enableCategories: true,
  excludePatterns: ['z.example', 'a.example'],
  excludePinnedTabs: false,
  openAllInNewWindow: false,
  openUrlInBackground: false,
  protectFavoriteFromAutoRemoval: true,
  removeTabAfterExternalDrop: false,
  focusExistingOpenTab: false,
  removeTabAfterOpen: false,
  showRelativeSavedTime: false,
  showSavedTime: true,
} satisfies UserSettings

const createSavedTabs = (reverse = false): PersistenceV2Snapshot => {
  const urls = [
    {
      firstSavedAt: 10,
      firstSavedAtProvenance: 'legacy-fallback' as const,
      id: 'url-z',
      lastSavedAt: 20,
      lastSavedAtProvenance: 'exact' as const,
      normalizedUrl: 'https://z.example/',
      title: 'Z title',
      updatedAt: 20,
      url: 'https://z.example/',
    },
    {
      firstSavedAt: 10,
      firstSavedAtProvenance: 'legacy-fallback' as const,
      id: 'url-a',
      lastSavedAt: 20,
      lastSavedAtProvenance: 'exact' as const,
      normalizedUrl: 'https://a.example/',
      title: 'A title',
      updatedAt: 20,
      url: 'https://a.example/',
    },
  ] as const
  const memberships = urls.map(({ id }, index) => ({
    addedAt: 10,
    addedAtProvenance: 'exact' as const,
    collectionId: 'collection-1',
    notes: id,
    sortOrder: (index + 1) * 1024,
    updatedAt: 20,
    urlId: id,
  }))

  return {
    categories: [
      {
        collectionId: 'collection-1',
        createdAt: 10,
        id: 'category-1',
        keywords: reverse ? ['zeta', 'alpha'] : ['alpha', 'zeta'],
        name: 'Category',
        sortOrder: 1024,
        updatedAt: 20,
      },
    ],
    collections: [
      {
        createdAt: 10,
        definition: { domain: 'example.test', type: 'domain' },
        groupId: 'group-1',
        id: 'collection-1',
        name: 'Collection',
        sortOrder: 1024,
        updatedAt: 20,
      },
    ],
    groups: [
      {
        createdAt: 10,
        id: 'group-1',
        name: 'Group',
        sortOrder: 1024,
        updatedAt: 20,
      },
    ],
    memberships: reverse ? memberships.toReversed() : memberships,
    urls: reverse ? urls.toReversed() : urls,
  }
}

const createLogicalSnapshot = (reverse = false): BackupSnapshot => {
  const conversations = [
    {
      id: 'conversation-z',
      updatedAt: 20,
      value: reverse
        ? { nested: { z: 1, a: 2 }, title: 'Z' }
        : { title: 'Z', nested: { a: 2, z: 1 } },
    },
    {
      id: 'conversation-a',
      updatedAt: 20,
      value: { title: 'A' },
    },
  ] as const
  const messages = [
    {
      conversationId: 'conversation-z',
      createdAt: 20,
      id: 'message-z',
      value: reverse
        ? { role: 'assistant', content: 'Z' }
        : { content: 'Z', role: 'assistant' },
    },
    {
      conversationId: 'conversation-a',
      createdAt: 10,
      id: 'message-a',
      value: { content: 'A', role: 'user' },
    },
  ] as const
  const analyticsViews = [
    {
      id: 'view-z',
      updatedAt: 20,
      value: reverse ? { z: 1, a: 2 } : { a: 2, z: 1 },
    },
    { id: 'view-a', updatedAt: 10, value: { name: 'A' } },
  ] as const

  return {
    analyticsViews: reverse ? analyticsViews.toReversed() : analyticsViews,
    conversations: reverse ? conversations.toReversed() : conversations,
    messages: reverse ? messages.toReversed() : messages,
    revision: reverse ? 99 : 1,
    savedTabs: createSavedTabs(reverse),
  }
}

describe('Backup V2 schemas', () => {
  it.each([true, false])(
    'roundtrips favorite %s without changing old backups',
    (isFavorite) => {
      const snapshot = createLogicalSnapshot()
      const data = BackupMapper.toBackupData(
        {
          ...snapshot,
          savedTabs: {
            ...snapshot.savedTabs,
            urls: snapshot.savedTabs.urls.map((url) => ({
              ...url,
              isFavorite,
            })),
          },
        },
        userSettings,
      )
      const serialized = JSON.stringify(data)
      const restored = BackupDataV2Schema.parse(JSON.parse(serialized))
      expect(
        restored.savedTabs.urls.every((url) => url.isFavorite === isFavorite),
      ).toBe(true)
      expect(
        BackupDataV2Schema.parse(
          BackupMapper.toBackupData(snapshot, userSettings),
        ).savedTabs.urls[0],
      ).not.toHaveProperty('isFavorite')
      expect(
        PersistenceV2UrlSchema.safeParse({
          ...snapshot.savedTabs.urls[0],
          isFavorite: 'true',
        }).success,
      ).toBe(false)
    },
  )

  it('imports older Backup V2 settings with favorite protection enabled', () => {
    const data = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )
    const {
      protectFavoriteFromAutoRemoval: _protectFavoriteFromAutoRemoval,
      ...legacySettings
    } = data.userSettings
    const parsed = BackupDataV2Schema.parse({
      ...data,
      userSettings: legacySettings,
    })

    expect(parsed.userSettings).toMatchObject({
      protectFavoriteFromAutoRemoval: true,
      showSavedTime: true,
    })
  })

  it('round-trips favorite protection OFF through Backup V2', () => {
    const data = BackupMapper.toBackupData(createLogicalSnapshot(), {
      ...userSettings,
      protectFavoriteFromAutoRemoval: false,
    })

    expect(
      BackupDataV2Schema.parse(data).userSettings
        .protectFavoriteFromAutoRemoval,
    ).toBe(false)
  })

  it('imports older Backup V2 settings with relative saved time disabled', () => {
    const data = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )
    const { showRelativeSavedTime: _relative, ...legacySettings } = {
      ...data.userSettings,
      showRelativeSavedTime: true,
    }
    const parsed = BackupDataV2Schema.parse({
      ...data,
      userSettings: legacySettings,
    })

    expect(parsed.userSettings).toMatchObject({
      showRelativeSavedTime: false,
      showSavedTime: true,
    })
  })

  it.each([true, false])(
    'round-trips the open tabs display setting %j in Backup V2',
    (showOpenTabs) => {
      const data = BackupMapper.toBackupData(createLogicalSnapshot(), {
        ...userSettings,
        showOpenTabs,
      })
      const serialized = JSON.stringify(data)
      const decoded: unknown = JSON.parse(serialized)
      expect(BackupDataV2Schema.parse(decoded).userSettings).toMatchObject({
        showOpenTabs,
      })
    },
  )

  it('accepts older backups without the open tabs display setting', () => {
    const data = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )
    expect(
      BackupDataV2Schema.parse(data).userSettings.showOpenTabs,
    ).toBeUndefined()
    expect(
      BackupDataV2Schema.safeParse({
        ...data,
        userSettings: { ...data.userSettings, showOpenTabs: 'true' },
      }).success,
    ).toBe(false)
  })

  it('round-trips relative saved time independently of its parent setting', () => {
    const settings = {
      ...userSettings,
      showRelativeSavedTime: true,
      showSavedTime: false,
    }
    const data = BackupMapper.toBackupData(createLogicalSnapshot(), settings)
    const serialized = JSON.stringify(data)
    const parsed: unknown = JSON.parse(serialized)

    expect(BackupDataV2Schema.parse(parsed).userSettings).toMatchObject({
      showRelativeSavedTime: true,
      showSavedTime: false,
    })
  })

  it.each(['true', 1, null])(
    'rejects invalid relative saved time %j in backups',
    (value) => {
      const data = BackupMapper.toBackupData(
        createLogicalSnapshot(),
        userSettings,
      )

      expect(
        BackupDataV2Schema.safeParse({
          ...data,
          userSettings: { ...data.userSettings, showRelativeSavedTime: value },
        }).success,
      ).toBe(false)
    },
  )

  it('preserves omitted optional metadata without adding undefined properties', () => {
    const url = {
      firstSavedAt: 0,
      id: 'url-1',
      lastSavedAt: 0,
      normalizedUrl: 'https://example.test/',
      title: 'Example',
      updatedAt: 0,
      url: 'https://example.test/',
    }
    const collection = {
      createdAt: 0,
      definition: { domain: 'example.test', type: 'domain' },
      id: 'collection-1',
      name: 'Example',
      sortOrder: 0,
      updatedAt: 0,
    }
    const membership = {
      addedAt: 0,
      collectionId: 'collection-1',
      sortOrder: 0,
      updatedAt: 0,
      urlId: 'url-1',
    }

    expect(PersistenceV2UrlSchema.parse(url)).toStrictEqual(url)
    expect(PersistenceV2CollectionSchema.parse(collection)).toStrictEqual(
      collection,
    )
    expect(
      PersistenceV2CollectionMembershipSchema.parse(membership),
    ).toStrictEqual(membership)
  })

  it.each([0, Number.MAX_SAFE_INTEGER])(
    'preserves valid epoch boundary %s and optional saved metadata',
    (timestamp) => {
      const url = {
        ...createSavedTabs().urls[0],
        favIconUrl: 'https://example.test/favicon.ico',
        firstSavedAt: timestamp,
        lastSavedAt: timestamp,
        updatedAt: timestamp,
      }
      const membership = {
        ...createSavedTabs().memberships[0],
        addedAt: timestamp,
        categoryId: 'category-1',
        updatedAt: timestamp,
      }

      expect(PersistenceV2UrlSchema.parse(url)).toStrictEqual(url)
      expect(
        PersistenceV2CollectionMembershipSchema.parse(membership),
      ).toStrictEqual(membership)
    },
  )

  it.each([0, 1, Number.MAX_SAFE_INTEGER])(
    'round-trips uncategorized insertion position %s through Backup V2',
    (position) => {
      const snapshot = createLogicalSnapshot()
      const sourceCollection = snapshot.savedTabs.collections[0]
      if (!sourceCollection) {
        throw new Error('Expected collection fixture')
      }
      const collection = {
        ...sourceCollection,
        uncategorizedCategoryPosition: position,
      }
      const data = BackupMapper.toBackupData(
        {
          ...snapshot,
          savedTabs: { ...snapshot.savedTabs, collections: [collection] },
        },
        userSettings,
      )
      const envelope = BackupEnvelopeV2Schema.parse({
        appVersion: '2026.10.3',
        data,
        exportedAt: '2026-10-03T00:00:00.000Z',
        schemaVersion: 2,
      })
      const serialized = JSON.stringify(envelope)
      const parsed: unknown = JSON.parse(serialized)
      const restored = BackupMapper.toLogicalSnapshot(
        BackupEnvelopeV2Schema.parse(parsed).data,
        42,
      )

      expect(restored.savedTabs.collections).toStrictEqual([collection])
      expect(restored.savedTabs.categories).toStrictEqual(
        snapshot.savedTabs.categories,
      )
      expect(envelope.schemaVersion).toBe(2)
    },
  )

  it.each([
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    '0',
    Number.NaN,
    undefined,
    -0,
    Number.POSITIVE_INFINITY,
    null,
  ])('rejects invalid uncategorized insertion position %s', (value) => {
    expect(
      PersistenceV2CollectionSchema.safeParse({
        ...createSavedTabs().collections[0],
        uncategorizedCategoryPosition: value,
      }).success,
    ).toBe(false)
  })

  it('keeps field-absent Backup V2 collections compatible without inventing a position', () => {
    const snapshot = createLogicalSnapshot()
    const data = BackupDataV2Schema.parse(
      BackupMapper.toBackupData(snapshot, userSettings),
    )

    expect(data.savedTabs.collections).toStrictEqual(
      snapshot.savedTabs.collections,
    )
    expect(data.savedTabs.collections[0]).not.toHaveProperty(
      'uncategorizedCategoryPosition',
    )
  })

  it('separates schema and app versions and round-trips JSON', () => {
    const data = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )
    const envelope = BackupEnvelopeV2Schema.parse({
      appVersion: '2026.7.28',
      data,
      exportedAt: '2026-07-28T00:00:00.000Z',
      schemaVersion: BACKUP_V2_SCHEMA_VERSION,
    })

    expect(envelope.schemaVersion).toBe(2)
    expect(envelope.appVersion).toBe('2026.7.28')
    const serialized = JSON.stringify(envelope)
    const parsed: unknown = JSON.parse(serialized)
    expect(BackupEnvelopeV2Schema.parse(parsed)).toEqual(envelope)
  })

  it('rejects unknown internal and legacy fields at every public boundary', () => {
    const data = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )
    const envelope = {
      appVersion: '2026.7.28',
      data,
      exportedAt: '2026-07-28T00:00:00.000Z',
      schemaVersion: 2,
    }

    expect(
      BackupEnvelopeV2Schema.safeParse({ ...envelope, revision: 1 }).success,
    ).toBe(false)
    expect(
      BackupDataV2Schema.safeParse({ ...data, recoverySnapshots: [] }).success,
    ).toBe(false)
    expect(
      BackupDataV2Schema.safeParse({
        ...data,
        savedTabs: { ...data.savedTabs, urlIds: [] },
      }).success,
    ).toBe(false)
    expect(
      BackupDataV2Schema.safeParse({
        ...data,
        savedTabs: {
          ...data.savedTabs,
          collections: [{ ...data.savedTabs.collections[0], urls: [] }],
        },
      }).success,
    ).toBe(false)
    expect(
      BackupDataV2Schema.safeParse({
        ...data,
        userSettings: { ...data.userSettings, legacySetting: true },
      }).success,
    ).toBe(false)
  })

  it('uses isJsonValue semantics for persistence record values', () => {
    const data = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )

    expect(
      BackupDataV2Schema.safeParse({
        ...data,
        conversations: [
          {
            id: 'conversation-invalid',
            updatedAt: 1,
            value: { invalid: Number.POSITIVE_INFINITY },
          },
        ],
      }).success,
    ).toBe(false)
  })

  it.each([
    {
      field: 'favIconUrl',
      record: createSavedTabs().urls[0],
      schema: PersistenceV2UrlSchema,
    },
    {
      field: 'groupId',
      record: createSavedTabs().collections[0],
      schema: PersistenceV2CollectionSchema,
    },
    {
      field: 'notes',
      record: createSavedTabs().memberships[0],
      schema: PersistenceV2CollectionMembershipSchema,
    },
  ])(
    'rejects explicit undefined for optional $field',
    ({ field, record, schema }) => {
      expect(schema.safeParse({ ...record, [field]: undefined }).success).toBe(
        false,
      )
    },
  )

  it.each([
    {
      fields: ['firstSavedAt', 'lastSavedAt', 'updatedAt'],
      name: 'saved URL',
      record: createSavedTabs().urls[0],
      schema: PersistenceV2UrlSchema,
    },
    {
      fields: ['createdAt', 'updatedAt'],
      name: 'collection',
      record: createSavedTabs().collections[0],
      schema: PersistenceV2CollectionSchema,
    },
    {
      fields: ['addedAt', 'updatedAt'],
      name: 'membership',
      record: createSavedTabs().memberships[0],
      schema: PersistenceV2CollectionMembershipSchema,
    },
    {
      fields: ['createdAt', 'updatedAt'],
      name: 'category',
      record: createSavedTabs().categories[0],
      schema: PersistenceV2CollectionCategorySchema,
    },
    {
      fields: ['createdAt', 'updatedAt'],
      name: 'group',
      record: createSavedTabs().groups[0],
      schema: PersistenceV2CollectionGroupSchema,
    },
    {
      fields: ['updatedAt'],
      name: 'JSON record',
      record: createLogicalSnapshot().conversations[0],
      schema: PersistenceJsonRecordSchema,
    },
    {
      fields: ['createdAt'],
      name: 'message record',
      record: createLogicalSnapshot().messages[0],
      schema: PersistenceMessageRecordSchema,
    },
  ])(
    'rejects invalid epoch milliseconds for $name',
    ({ fields, record, schema }) => {
      const invalidValues = [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, -0] as const

      for (const field of fields) {
        for (const value of invalidValues) {
          expect(
            schema.safeParse({ ...record, [field]: value }).success,
            `${field} accepted ${Object.is(value, -0) ? '-0' : value}`,
          ).toBe(false)
        }
      }
    },
  )

  // epoch refine の診断文言も契約として固定する。
  it('reports the epoch refinement message for invalid milliseconds', () => {
    const result = BackupV2EpochMillisecondsSchema.safeParse(-1)
    expect(result.success).toBe(false)
    const message = result.success ? undefined : result.error.issues[0]?.message
    expect(message).toBe('Expected non-negative epoch milliseconds')
  })

  it.each(['createdAt', 'updatedAt'] as const)(
    'rejects invalid epoch milliseconds for AI prompt %s',
    (field) => {
      const invalidValues = [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, -0] as const

      for (const value of invalidValues) {
        expect(
          BackupDataV2Schema.shape.userSettings.safeParse({
            ...userSettings,
            aiSystemPrompts: [
              {
                createdAt: 1,
                id: 'prompt-1',
                name: 'Prompt',
                template: 'Template',
                updatedAt: 2,
                [field]: value,
              },
            ],
          }).success,
          `${field} accepted ${Object.is(value, -0) ? '-0' : value}`,
        ).toBe(false)
      }
    },
  )
})

describe('BackupMapper', () => {
  it('preserves special own JSON keys without mutating prototypes', () => {
    const value = {
      nested: {
        ['__proto__']: { extra: true },
        constructor: 'name',
        prototype: null,
      },
    }
    const data = BackupMapper.toBackupData(
      {
        ...createLogicalSnapshot(),
        analyticsViews: [{ id: 'view', updatedAt: 1, value }],
      },
      userSettings,
    )
    const result = BackupMapper.toLogicalSnapshot(data, 2)
    expect(result.analyticsViews[0]?.value).toStrictEqual(value)
  })

  it('omits revision and canonicalizes unordered containers and JSON keys', () => {
    const forward = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )
    const reversed = BackupMapper.toBackupData(createLogicalSnapshot(true), {
      ...userSettings,
      excludePatterns: userSettings.excludePatterns.toReversed(),
    })

    expect(forward).not.toHaveProperty('revision')
    expect(JSON.stringify(forward)).toBe(JSON.stringify(reversed))
    expect(forward.savedTabs.urls.map(({ id }) => id)).toEqual([
      'url-a',
      'url-z',
    ])
    expect(forward.savedTabs.categories[0]?.keywords).toEqual(['alpha', 'zeta'])
    expect(forward.conversations.map(({ id }) => id)).toEqual([
      'conversation-a',
      'conversation-z',
    ])
  })

  it('injects import revision explicitly instead of reading backup metadata', () => {
    const data = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      userSettings,
    )
    const snapshot = BackupMapper.toLogicalSnapshot(data, 42)

    expect(snapshot.revision).toBe(42)
    expect(snapshot.savedTabs).toEqual(data.savedTabs)
    expect(snapshot.conversations).toEqual(data.conversations)
    expect(() => BackupMapper.toLogicalSnapshot(data, -1)).toThrow('revision')
  })

  it('preserves startup mode and pin preference independently through V2', () => {
    const data = BackupMapper.toBackupData(createLogicalSnapshot(), {
      ...userSettings,
      startupPageMode: 'background',
      pinStartupPage: false,
    })
    expect(data.userSettings).toMatchObject({
      startupPageMode: 'background',
      pinStartupPage: false,
    })
  })

  it('preserves the semantic order of AI system prompts', () => {
    const settingsWithPrompts = {
      ...userSettings,
      aiSystemPrompts: [
        {
          createdAt: 1,
          id: 'prompt-z',
          name: 'First',
          template: 'First template',
          updatedAt: 2,
        },
        {
          createdAt: 3,
          id: 'prompt-a',
          name: 'Second',
          template: 'Second template',
          updatedAt: 4,
        },
      ],
    } satisfies UserSettings

    const mapped = BackupMapper.toBackupData(
      createLogicalSnapshot(),
      settingsWithPrompts,
    )

    expect(mapped.userSettings.aiSystemPrompts?.map(({ id }) => id)).toEqual([
      'prompt-z',
      'prompt-a',
    ])
  })
})
