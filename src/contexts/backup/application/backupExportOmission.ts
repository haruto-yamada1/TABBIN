import { retainDomainCollections } from '@/contexts/saved-tabs/public-api'
import { BACKUP_RESOURCE_LIMITS } from '@/lib/persistence/backupResourcePolicy'
import type { JsonObject, JsonValue } from '@/lib/persistence/jsonValue'

import {
  getAttachmentBytes,
  getToolTracePayloadBytes,
  isRecognizableToolTrace,
  utf8Bytes,
} from './BackupV2ResourceUsage'
import type { BackupDataV2 } from './BackupV2Schema'

/** 除いた項目と、除いた理由になった上限の組み合わせ。 */
export type BackupExportOmissionReason =
  | 'url'
  | 'title'
  | 'favIcon'
  | 'notes'
  | 'attachment'
  | 'attachmentTotal'
  | 'toolTrace'
  | 'toolTraceTotal'

export type BackupExportOmission = {
  /** 属するドメインとプロジェクト。AI 会話の項目では空。 */
  readonly collectionIds: readonly string[]
  readonly detail: string
  readonly id: string
  readonly label: string
  readonly reason: BackupExportOmissionReason
  readonly section: 'aiChat' | 'savedTabs'
}

type Message = BackupDataV2['messages'][number]
type SavedTabs = BackupDataV2['savedTabs']
type SavedUrl = SavedTabs['urls'][number]

// 上限を超えた文字列をそのまま画面へ渡さない。
const MAX_TEXT_LENGTH = 200

const isJsonObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isJsonArray = (
  value: JsonValue | undefined,
): value is readonly JsonValue[] => Array.isArray(value)

const readText = (value: JsonValue | undefined, key: string): string => {
  const text = isJsonObject(value) ? value[key] : undefined
  return typeof text === 'string' ? text.slice(0, MAX_TEXT_LENGTH) : ''
}

const exceeds = (value: string | undefined, limit: number): boolean =>
  value !== undefined && utf8Bytes(value) > limit

const getUrlOmissionReason = (url: SavedUrl): 'title' | 'url' | undefined => {
  if (
    exceeds(url.url, BACKUP_RESOURCE_LIMITS.maxUrlBytes) ||
    exceeds(url.normalizedUrl, BACKUP_RESOURCE_LIMITS.maxUrlBytes)
  ) {
    return 'url'
  }
  return exceeds(url.title, BACKUP_RESOURCE_LIMITS.maxTitleBytes)
    ? 'title'
    : undefined
}

const omitFromSavedTabs = (
  savedTabs: SavedTabs,
): {
  readonly omissions: readonly BackupExportOmission[]
  readonly savedTabs: SavedTabs
} => {
  const collectionIdsByUrl = Map.groupBy(
    savedTabs.memberships,
    ({ urlId }) => urlId,
  )
  const describe = (
    url: SavedUrl,
    reason: BackupExportOmissionReason,
  ): BackupExportOmission => ({
    collectionIds: (collectionIdsByUrl.get(url.id) ?? []).map(
      ({ collectionId }) => collectionId,
    ),
    detail: url.url.slice(0, MAX_TEXT_LENGTH),
    id: url.id,
    label: url.title.slice(0, MAX_TEXT_LENGTH),
    reason,
    section: 'savedTabs',
  })

  const omittedUrls: BackupExportOmission[] = []
  const omittedFields: BackupExportOmission[] = []
  const urlsById = new Map<string, SavedUrl>()
  for (const url of savedTabs.urls) {
    const reason = getUrlOmissionReason(url)
    if (reason) {
      omittedUrls.push(describe(url, reason))
      continue
    }
    if (exceeds(url.favIconUrl, BACKUP_RESOURCE_LIMITS.maxUrlBytes)) {
      const { favIconUrl: _omitted, ...rest } = url
      omittedFields.push(describe(url, 'favIcon'))
      urlsById.set(url.id, rest)
      continue
    }
    urlsById.set(url.id, url)
  }

  const omittedUrlIds = new Set(omittedUrls.map(({ id }) => id))
  const affectedCollectionIds = new Set(
    omittedUrls.flatMap(({ collectionIds }) => collectionIds),
  )
  const memberships = savedTabs.memberships
    .filter(({ urlId }) => !omittedUrlIds.has(urlId))
    .map((membership) => {
      const url = urlsById.get(membership.urlId)
      if (
        !url ||
        !exceeds(membership.notes, BACKUP_RESOURCE_LIMITS.maxNotesBytes)
      ) {
        return membership
      }
      const { notes: _omitted, ...rest } = membership
      omittedFields.push({
        ...describe(url, 'notes'),
        collectionIds: [membership.collectionId],
      })
      return rest
    })

  return {
    omissions: [...omittedUrls, ...omittedFields],
    savedTabs: {
      ...savedTabs,
      collections: retainDomainCollections(
        { ...savedTabs, memberships },
        affectedCollectionIds,
      ),
      memberships,
      urls: [...urlsById.values()],
    },
  }
}

/** 合計の上限では新しい会話を優先して残すため、新しい順に並べる。 */
const sortMessagesNewestFirst = ({
  conversations,
  messages,
}: BackupDataV2): readonly Message[] => {
  const conversationRanks = new Map(
    conversations
      .toSorted((left, right) => right.updatedAt - left.updatedAt)
      .map(({ id }, index) => [id, index]),
  )
  const positions = new Map(
    conversations.flatMap(({ value }) => {
      const messageIds = isJsonObject(value) ? value.messageIds : undefined
      return isJsonArray(messageIds)
        ? messageIds.map((id, index): [JsonValue, number] => [id, index])
        : []
    }),
  )
  const rank = ({ conversationId }: Message): number =>
    conversationRanks.get(conversationId) ?? conversations.length
  const position = ({ id }: Message): number => positions.get(id) ?? 0
  return messages.toSorted(
    (left, right) =>
      rank(left) - rank(right) ||
      position(right) - position(left) ||
      right.createdAt - left.createdAt,
  )
}

/** 残す項目のサイズだけを足し、1件または合計の上限を超える理由を返す。 */
const createSizeBudget = <Reason>(
  single: { readonly limit: number; readonly reason: Reason },
  total: { readonly limit: number; readonly reason: Reason },
) => {
  let usedBytes = 0
  return (bytes: number): Reason | undefined => {
    if (bytes > single.limit) {
      return single.reason
    }
    if (usedBytes + bytes > total.limit) {
      return total.reason
    }
    usedBytes += bytes
    return undefined
  }
}

const omitFromMessages = (
  data: BackupDataV2,
): {
  readonly messages: BackupDataV2['messages']
  readonly omissions: readonly BackupExportOmission[]
} => {
  const payloads = [
    {
      check: createSizeBudget<BackupExportOmissionReason>(
        {
          limit: BACKUP_RESOURCE_LIMITS.maxAttachmentBytes,
          reason: 'attachment',
        },
        {
          limit: BACKUP_RESOURCE_LIMITS.maxAttachmentAggregateBytes,
          reason: 'attachmentTotal',
        },
      ),
      key: 'attachments',
      labelKey: 'filename',
      measure: (item: JsonObject) => getAttachmentBytes(item),
    },
    {
      check: createSizeBudget<BackupExportOmissionReason>(
        {
          limit: BACKUP_RESOURCE_LIMITS.maxToolTraceBytes,
          reason: 'toolTrace',
        },
        {
          limit: BACKUP_RESOURCE_LIMITS.maxToolTraceAggregateBytes,
          reason: 'toolTraceTotal',
        },
      ),
      key: 'toolTraces',
      labelKey: 'title',
      measure: (item: JsonObject) =>
        isRecognizableToolTrace(item) ? getToolTracePayloadBytes(item) : null,
    },
  ] as const
  const conversationTitles = new Map(
    data.conversations.map(({ id, value }) => [id, readText(value, 'title')]),
  )
  const omissions: BackupExportOmission[] = []
  const keptValues = new Map<Message, JsonObject>()

  for (const message of sortMessagesNewestFirst(data)) {
    for (const { check, key, labelKey, measure } of payloads) {
      const value = keptValues.get(message) ?? message.value
      const items = isJsonObject(value) ? value[key] : undefined
      if (!isJsonObject(value) || !isJsonArray(items)) {
        continue
      }
      const kept = items.filter((item, index) => {
        const bytes = isJsonObject(item) ? measure(item) : null
        const reason = bytes === null ? undefined : check(bytes)
        if (!reason) {
          return true
        }
        omissions.push({
          collectionIds: [],
          detail: conversationTitles.get(message.conversationId) ?? '',
          id: `${message.id}:${index}`,
          label: readText(item, labelKey),
          reason,
          section: 'aiChat',
        })
        return false
      })
      if (kept.length < items.length) {
        keptValues.set(message, { ...value, [key]: kept })
      }
    }
  }

  return {
    messages: data.messages.map((message) => ({
      ...message,
      value: keptValues.get(message) ?? message.value,
    })),
    omissions,
  }
}

/**
 * 上限を超える項目だけを書き出しの対象から除き、除いた項目を返す。
 *
 * アイコンやメモのように省略できる値は、その値だけを除く。URL かタイトルが
 * 上限を超えるタブは、値を切り詰めると別の内容になるため、タブごと除く。
 * 手元のデータは変更しない。件数などの残りの上限は、呼び出し側が検査する。
 */
export const omitOversizedBackupItems = (
  data: BackupDataV2,
): {
  readonly data: BackupDataV2
  readonly omissions: readonly BackupExportOmission[]
} => {
  const { omissions: savedTabOmissions, savedTabs } = omitFromSavedTabs(
    data.savedTabs,
  )
  const { messages, omissions: messageOmissions } = omitFromMessages(data)
  return {
    data: { ...data, messages, savedTabs },
    omissions: [...savedTabOmissions, ...messageOmissions],
  }
}
