import { z } from 'zod'

import type {
  PersistenceV2Collection,
  PersistenceV2CollectionCategory,
  PersistenceV2CollectionGroup,
  PersistenceV2CollectionMembership,
  PersistenceV2Snapshot,
  PersistenceV2Url,
} from '@/contexts/saved-tabs/public-api'
import {
  aiSystemPromptPresetSchema,
  UserSettingsSchema,
} from '@/contexts/settings/public-api'
import type { UserSettings } from '@/contexts/settings/public-api'
import { isJsonValue } from '@/lib/persistence/jsonValue'
import type { JsonValue } from '@/lib/persistence/jsonValue'

export const BACKUP_V2_SCHEMA_VERSION = 2 as const

export const BackupV2EpochMillisecondsSchema = z
  .number()
  .refine(
    (value) =>
      Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0),
    {
      error: 'Expected non-negative epoch milliseconds',
    },
  )

const jsonValueSchema = z.custom<JsonValue>(isJsonValue, {
  error: 'Expected a JSON-safe value',
})

const persistenceV2ProjectKeywordSettingsSchema = z.strictObject({
  domainKeywords: z.array(z.string()),
  titleKeywords: z.array(z.string()),
  urlKeywords: z.array(z.string()),
})

const persistenceV2CollectionDefinitionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    domain: z.string(),
    type: z.literal('domain'),
  }),
  z.strictObject({
    projectKeywords: persistenceV2ProjectKeywordSettingsSchema,
    type: z.literal('custom'),
  }),
])

export const PersistenceV2UrlSchema: z.ZodType<PersistenceV2Url> = z
  .strictObject({
    isFavorite: z.boolean().optional(),
    favIconUrl: z.string().optional(),
    firstSavedAt: BackupV2EpochMillisecondsSchema,
    firstSavedAtProvenance: z.enum(['exact', 'legacy-fallback']).optional(),
    id: z.string(),
    lastSavedAt: BackupV2EpochMillisecondsSchema,
    lastSavedAtProvenance: z.enum(['exact', 'legacy-fallback']).optional(),
    normalizedUrl: z.string(),
    title: z.string(),
    updatedAt: BackupV2EpochMillisecondsSchema,
    url: z.string(),
  })
  .refine(isJsonValue, { error: 'Expected a JSON-safe saved URL' })
  .transform((value): PersistenceV2Url => ({
    ...(value.isFavorite !== undefined ? { isFavorite: value.isFavorite } : {}),
    ...(value.favIconUrl !== undefined ? { favIconUrl: value.favIconUrl } : {}),
    firstSavedAt: value.firstSavedAt,
    ...(value.firstSavedAtProvenance !== undefined
      ? { firstSavedAtProvenance: value.firstSavedAtProvenance }
      : {}),
    id: value.id,
    lastSavedAt: value.lastSavedAt,
    ...(value.lastSavedAtProvenance !== undefined
      ? { lastSavedAtProvenance: value.lastSavedAtProvenance }
      : {}),
    normalizedUrl: value.normalizedUrl,
    title: value.title,
    updatedAt: value.updatedAt,
    url: value.url,
  }))

export const PersistenceV2CollectionSchema: z.ZodType<PersistenceV2Collection> =
  z
    .strictObject({
      createdAt: BackupV2EpochMillisecondsSchema,
      definition: persistenceV2CollectionDefinitionSchema,
      groupId: z.string().optional(),
      id: z.string(),
      name: z.string(),
      sortOrder: z.number(),
      uncategorizedCategoryPosition: z
        .number()
        .refine(
          (value) =>
            Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0),
          { error: 'Expected non-negative category insertion position' },
        )
        .optional(),
      updatedAt: BackupV2EpochMillisecondsSchema,
    })
    .refine(isJsonValue, { error: 'Expected a JSON-safe collection' })
    .transform((value): PersistenceV2Collection => ({
      createdAt: value.createdAt,
      definition: value.definition,
      ...(value.groupId !== undefined ? { groupId: value.groupId } : {}),
      id: value.id,
      name: value.name,
      sortOrder: value.sortOrder,
      ...(value.uncategorizedCategoryPosition !== undefined
        ? { uncategorizedCategoryPosition: value.uncategorizedCategoryPosition }
        : {}),
      updatedAt: value.updatedAt,
    }))

export const PersistenceV2CollectionMembershipSchema: z.ZodType<PersistenceV2CollectionMembership> =
  z
    .strictObject({
      addedAt: BackupV2EpochMillisecondsSchema,
      addedAtProvenance: z.enum(['exact', 'legacy-fallback']).optional(),
      categoryId: z.string().optional(),
      collectionId: z.string(),
      notes: z.string().optional(),
      sortOrder: z.number(),
      updatedAt: BackupV2EpochMillisecondsSchema,
      urlId: z.string(),
    })
    .refine(isJsonValue, { error: 'Expected a JSON-safe membership' })
    .transform((value): PersistenceV2CollectionMembership => ({
      addedAt: value.addedAt,
      ...(value.addedAtProvenance !== undefined
        ? { addedAtProvenance: value.addedAtProvenance }
        : {}),
      ...(value.categoryId !== undefined
        ? { categoryId: value.categoryId }
        : {}),
      collectionId: value.collectionId,
      ...(value.notes !== undefined ? { notes: value.notes } : {}),
      sortOrder: value.sortOrder,
      updatedAt: value.updatedAt,
      urlId: value.urlId,
    }))

export const PersistenceV2CollectionCategorySchema: z.ZodType<PersistenceV2CollectionCategory> =
  z.strictObject({
    collectionId: z.string(),
    createdAt: BackupV2EpochMillisecondsSchema,
    id: z.string(),
    keywords: z.array(z.string()),
    name: z.string(),
    sortOrder: z.number(),
    updatedAt: BackupV2EpochMillisecondsSchema,
  })

export const PersistenceV2CollectionGroupSchema: z.ZodType<PersistenceV2CollectionGroup> =
  z.strictObject({
    createdAt: BackupV2EpochMillisecondsSchema,
    id: z.string(),
    name: z.string(),
    sortOrder: z.number(),
    updatedAt: BackupV2EpochMillisecondsSchema,
  })

export const PersistenceV2SnapshotSchema: z.ZodType<PersistenceV2Snapshot> =
  z.strictObject({
    categories: z.array(PersistenceV2CollectionCategorySchema),
    collections: z.array(PersistenceV2CollectionSchema),
    groups: z.array(PersistenceV2CollectionGroupSchema),
    memberships: z.array(PersistenceV2CollectionMembershipSchema),
    urls: z.array(PersistenceV2UrlSchema),
  })

export const PersistenceJsonRecordSchema = z.strictObject({
  id: z.string(),
  updatedAt: BackupV2EpochMillisecondsSchema,
  value: jsonValueSchema,
})

export const PersistenceMessageRecordSchema = z.strictObject({
  conversationId: z.string(),
  createdAt: BackupV2EpochMillisecondsSchema,
  id: z.string(),
  value: jsonValueSchema,
})

const backupAiSystemPromptPresetSchema = z.strictObject({
  ...aiSystemPromptPresetSchema.shape,
  createdAt: BackupV2EpochMillisecondsSchema,
  updatedAt: BackupV2EpochMillisecondsSchema,
})

const BackupUserSettingsSchema: z.ZodType<UserSettings> = z
  .strictObject({
    ...UserSettingsSchema.shape,
    aiSystemPrompts: z.array(backupAiSystemPromptPresetSchema).optional(),
    // Older V2 backups predate favorite auto-removal protection.
    protectFavoriteFromAutoRemoval: z.boolean().default(true),
    // Older V2 backups predate the focus-existing-tab opt-in (issue #1044).
    focusExistingOpenTab: z.boolean().default(false),
    // Older V2 backups predate this opt-in display setting.
    showRelativeSavedTime: z.boolean().default(false),
  })
  .refine(isJsonValue, {
    error: 'Expected JSON-safe user settings',
  })
  .transform((settings): UserSettings => settings)

export const BackupDataV2Schema = z.strictObject({
  analyticsViews: z.array(PersistenceJsonRecordSchema),
  conversations: z.array(PersistenceJsonRecordSchema),
  messages: z.array(PersistenceMessageRecordSchema),
  savedTabs: PersistenceV2SnapshotSchema,
  userSettings: BackupUserSettingsSchema,
})

export type BackupDataV2 = z.infer<typeof BackupDataV2Schema>

// バックアップはファイル形式に基づく読み取りモデルを所有する。
// IndexedDB の型や書込計画は表に出さず、設定と revision は別に扱う。
export type BackupReplacement = {
  readonly analyticsViews: readonly BackupDataV2['analyticsViews'][number][]
  readonly conversations: readonly BackupDataV2['conversations'][number][]
  readonly messages: readonly BackupDataV2['messages'][number][]
  readonly savedTabs: BackupDataV2['savedTabs']
}

export type BackupSnapshot = BackupReplacement & { readonly revision: number }

export type BackupReplacementPort = {
  readonly replaceAll: (
    target: BackupReplacement,
    options?: { readonly expectedRevision: number },
  ) => Promise<{ readonly revision: number }>
}

export const BackupEnvelopeV2Schema = z.strictObject({
  appVersion: z.string().min(1),
  data: BackupDataV2Schema,
  exportedAt: z.iso.datetime(),
  schemaVersion: z.literal(BACKUP_V2_SCHEMA_VERSION),
})

export type BackupEnvelopeV2 = z.infer<typeof BackupEnvelopeV2Schema>
