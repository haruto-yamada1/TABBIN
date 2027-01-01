import {
  BackupResourceLimitError,
  assertBackupSerializedBytes,
  createEmptyBackupResourceUsage,
  validateBackupResourceUsage,
} from '@/lib/persistence/backupResourcePolicy'
import type {
  BackupResourceName,
  BackupResourceUsage,
} from '@/lib/persistence/backupResourcePolicy'

import type { BackupDataV2 } from './BackupV2Schema'

type MutableBackupResourceUsage = {
  -readonly [Key in keyof BackupResourceUsage]: BackupResourceUsage[Key]
}

type JsonRecord = Record<string, unknown>

const BASE64_BLOCK_LENGTH = 4
const BASE64_BYTES_PER_BLOCK = 3
const BASE64_DOUBLE_PADDING_LENGTH = 2
const BASE64_SINGLE_PADDING_LENGTH = 1
const textEncoder = new TextEncoder()

const isJsonRecord = (value: unknown): value is JsonRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const readString = (
  value: JsonRecord,
  property: string,
): string | undefined => {
  const candidate = value[property]
  return typeof candidate === 'string' ? candidate : undefined
}

export const utf8Bytes = (value: string): number =>
  textEncoder.encode(value).byteLength

const createInvalidMetricError = (
  resource: Exclude<BackupResourceName, 'serializedBytes'>,
): BackupResourceLimitError => {
  const result = validateBackupResourceUsage({
    ...createEmptyBackupResourceUsage(),
    [resource]: Number.NaN,
  })
  if (result.success) {
    throw new Error(`Missing backup resource policy for ${resource}`)
  }
  return new BackupResourceLimitError(result.error)
}

const safeAdd = (
  left: number,
  right: number,
  resource: Exclude<BackupResourceName, 'serializedBytes'>,
): number => {
  if (
    !Number.isSafeInteger(left) ||
    left < 0 ||
    !Number.isSafeInteger(right) ||
    right < 0 ||
    left > Number.MAX_SAFE_INTEGER - right
  ) {
    throw createInvalidMetricError(resource)
  }
  return left + right
}

const observeUtf8Maximum = (
  usage: MutableBackupResourceUsage,
  resource:
    | 'keywordBytes'
    | 'messageContentBytes'
    | 'nameBytes'
    | 'notesBytes'
    | 'titleBytes'
    | 'urlBytes',
  value: string,
): MutableBackupResourceUsage => {
  const next = { ...usage }
  next[resource] = Math.max(next[resource], utf8Bytes(value))
  return next
}

const getDecodedBase64Bytes = (value: string): number | null => {
  const match = /^data:[^,]*;base64,(?<payload>[A-Za-z0-9+/]*={0,2})$/u.exec(
    value,
  )
  const payload = match?.groups?.payload
  if (
    payload === undefined ||
    payload.length % BASE64_BLOCK_LENGTH === BASE64_SINGLE_PADDING_LENGTH
  ) {
    return null
  }

  let padding = 0
  if (payload.endsWith('==')) {
    padding = BASE64_DOUBLE_PADDING_LENGTH
  } else if (payload.endsWith('=')) {
    padding = BASE64_SINGLE_PADDING_LENGTH
  }
  const decodedBytes =
    Math.floor(
      (payload.length * BASE64_BYTES_PER_BLOCK) / BASE64_BLOCK_LENGTH,
    ) - padding
  return Number.isSafeInteger(decodedBytes) && decodedBytes >= 0
    ? decodedBytes
    : null
}

export const getAttachmentBytes = (attachment: JsonRecord): number | null => {
  const content = readString(attachment, 'content')
  const kind = readString(attachment, 'kind')
  if (content === undefined || (kind !== 'image' && kind !== 'text')) {
    return null
  }
  if (kind === 'image') {
    return getDecodedBase64Bytes(content) ?? utf8Bytes(content)
  }
  return utf8Bytes(content)
}

export const isRecognizableToolTrace = (
  value: unknown,
): value is JsonRecord => {
  if (!isJsonRecord(value) || !Object.hasOwn(value, 'input')) {
    return false
  }
  return ['state', 'title', 'toolCallId', 'toolName', 'type'].every(
    (property) => readString(value, property) !== undefined,
  )
}

export const getToolTracePayloadBytes = (toolTrace: JsonRecord): number => {
  const getSerializedBytes = (value: unknown): number => {
    const serialized: unknown = JSON.stringify(value)
    if (typeof serialized !== 'string') {
      throw createInvalidMetricError('toolTraceBytes')
    }
    return utf8Bytes(serialized)
  }

  const inputBytes = getSerializedBytes(toolTrace.input)
  if (!Object.hasOwn(toolTrace, 'output')) {
    return inputBytes
  }
  return safeAdd(
    inputBytes,
    getSerializedBytes(toolTrace.output),
    'toolTraceBytes',
  )
}

const collectKeywords = (
  usage: MutableBackupResourceUsage,
  keywords: readonly string[],
): MutableBackupResourceUsage => {
  let next = {
    ...usage,
    keywordsPerEntity: Math.max(usage.keywordsPerEntity, keywords.length),
  }
  for (const keyword of keywords) {
    next = observeUtf8Maximum(next, 'keywordBytes', keyword)
  }
  return next
}

const collectMessageResources = (
  usage: MutableBackupResourceUsage,
  value: unknown,
): MutableBackupResourceUsage => {
  if (!isJsonRecord(value)) {
    return usage
  }

  let next = { ...usage }

  const content = readString(value, 'content')
  if (content !== undefined) {
    next = observeUtf8Maximum(next, 'messageContentBytes', content)
  }

  const attachments = value.attachments
  if (Array.isArray(attachments)) {
    let recognizedAttachments = 0
    for (const attachment of attachments) {
      if (!isJsonRecord(attachment)) {
        continue
      }
      const bytes = getAttachmentBytes(attachment)
      if (bytes === null) {
        continue
      }
      recognizedAttachments = safeAdd(
        recognizedAttachments,
        1,
        'attachmentsPerMessage',
      )
      next = {
        ...next,
        attachments: safeAdd(next.attachments, 1, 'attachments'),
        attachmentBytes: Math.max(next.attachmentBytes, bytes),
        attachmentAggregateBytes: safeAdd(
          next.attachmentAggregateBytes,
          bytes,
          'attachmentAggregateBytes',
        ),
      }
    }
    next = {
      ...next,
      attachmentsPerMessage: Math.max(
        next.attachmentsPerMessage,
        recognizedAttachments,
      ),
    }
  }

  const charts = value.charts
  if (Array.isArray(charts)) {
    for (const chart of charts) {
      if (!isJsonRecord(chart) || !Array.isArray(chart.data)) {
        continue
      }
      const dataPoints = chart.data.length
      next = {
        ...next,
        chartDataPoints: safeAdd(
          next.chartDataPoints,
          dataPoints,
          'chartDataPoints',
        ),
        chartDataPointsPerChart: Math.max(
          next.chartDataPointsPerChart,
          dataPoints,
        ),
      }
    }
  }

  const toolTraces = value.toolTraces
  if (Array.isArray(toolTraces)) {
    for (const toolTrace of toolTraces) {
      if (!isRecognizableToolTrace(toolTrace)) {
        continue
      }
      const bytes = getToolTracePayloadBytes(toolTrace)
      next = {
        ...next,
        toolTraces: safeAdd(next.toolTraces, 1, 'toolTraces'),
        toolTraceBytes: Math.max(next.toolTraceBytes, bytes),
        toolTraceAggregateBytes: safeAdd(
          next.toolTraceAggregateBytes,
          bytes,
          'toolTraceAggregateBytes',
        ),
      }
    }
  }
  return next
}

/**
 * Measures the numeric Backup V2 metrics without retaining user content.
 *
 * Local data can exceed the file limits, so this does not enforce them.
 */
export const measureBackupV2ResourceUsage = (
  data: BackupDataV2,
  serializedBytes: number,
): BackupResourceUsage => {
  let usage: MutableBackupResourceUsage = {
    ...createEmptyBackupResourceUsage(),
    analyticsViews: data.analyticsViews.length,
    categories: data.savedTabs.categories.length,
    collections: data.savedTabs.collections.length,
    conversations: data.conversations.length,
    groups: data.savedTabs.groups.length,
    memberships: data.savedTabs.memberships.length,
    messages: data.messages.length,
    serializedBytes,
    urls: data.savedTabs.urls.length,
  }

  for (const url of data.savedTabs.urls) {
    usage = observeUtf8Maximum(usage, 'urlBytes', url.url)
    usage = observeUtf8Maximum(usage, 'urlBytes', url.normalizedUrl)
    if (url.favIconUrl !== undefined) {
      usage = observeUtf8Maximum(usage, 'urlBytes', url.favIconUrl)
    }
    usage = observeUtf8Maximum(usage, 'titleBytes', url.title)
  }

  for (const collection of data.savedTabs.collections) {
    usage = observeUtf8Maximum(usage, 'nameBytes', collection.name)
    if (collection.definition.type === 'custom') {
      usage = collectKeywords(usage, [
        ...collection.definition.projectKeywords.domainKeywords,
        ...collection.definition.projectKeywords.titleKeywords,
        ...collection.definition.projectKeywords.urlKeywords,
      ])
    }
  }

  for (const category of data.savedTabs.categories) {
    usage = observeUtf8Maximum(usage, 'nameBytes', category.name)
    usage = collectKeywords(usage, category.keywords)
  }

  for (const group of data.savedTabs.groups) {
    usage = observeUtf8Maximum(usage, 'nameBytes', group.name)
  }

  for (const membership of data.savedTabs.memberships) {
    if (membership.notes !== undefined) {
      usage = observeUtf8Maximum(usage, 'notesBytes', membership.notes)
    }
  }

  const messagesByConversation = new Map<string, number>()
  for (const message of data.messages) {
    const count = safeAdd(
      messagesByConversation.get(message.conversationId) ?? 0,
      1,
      'messagesPerConversation',
    )
    messagesByConversation.set(message.conversationId, count)
    usage.messagesPerConversation = Math.max(
      usage.messagesPerConversation,
      count,
    )
    usage = collectMessageResources(usage, message.value)
  }
  return usage
}

/**
 * Collects the metrics and enforces the Backup V2 file limits.
 *
 * `serializedBytes` is supplied by the compact envelope serializer so callers
 * validate the exact representation that will be written.
 */
export const collectBackupV2ResourceUsage = (
  data: BackupDataV2,
  serializedBytes: number,
): BackupResourceUsage => {
  const usage = measureBackupV2ResourceUsage(data, serializedBytes)
  // Logical overflow is reported before serialized overflow.
  const validation = validateBackupResourceUsage({
    ...usage,
    serializedBytes: 0,
  })
  if (!validation.success) {
    throw new BackupResourceLimitError(validation.error)
  }
  assertBackupSerializedBytes(serializedBytes)
  return usage
}
