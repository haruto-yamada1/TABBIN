import { describe, expect, it } from 'vitest'

import {
  createBackupExportSelection,
  createExportBackupV2UseCase,
  selectBackupExportOmissions,
} from '@/contexts/backup/public-api'
import type { BackupDataV2 } from '@/contexts/backup/public-api'
import { createHealthyPersistenceV2Snapshot } from '@/contexts/saved-tabs/domain/testing/persistenceV2IntegrityFixtures'
import { BACKUP_RESOURCE_LIMITS } from '@/lib/persistence/backupResourcePolicy'
import type { JsonValue } from '@/lib/persistence/jsonValue'
import { canonicalUserSettings } from '@/test/arbitraries/persistence/backupArbitrary'

type Source = Partial<
  Pick<BackupDataV2, 'conversations' | 'messages' | 'savedTabs'>
>

const exportSource = async (source: Source) =>
  createExportBackupV2UseCase({
    getAppVersion: () => '2.0.20',
    now: () => new Date(0),
    readUserSettings: async () => canonicalUserSettings,
    snapshotReader: {
      readConsistentSnapshot: async () => ({
        analyticsViews: [],
        conversations: [],
        messages: [],
        revision: 0,
        savedTabs: createHealthyPersistenceV2Snapshot(),
        ...source,
      }),
    },
  })()

const withAlphaUrl = (
  overrides: Partial<BackupDataV2['savedTabs']['urls'][number]>,
): BackupDataV2['savedTabs'] => {
  const savedTabs = createHealthyPersistenceV2Snapshot()
  const [alpha, beta] = savedTabs.urls
  return { ...savedTabs, urls: [{ ...alpha, ...overrides }, beta] }
}

const createMessage = (
  id: string,
  conversationId: string,
  value: JsonValue,
  createdAt = 1,
): BackupDataV2['messages'][number] => ({
  conversationId,
  createdAt,
  id,
  value,
})

const attachment = (filename: string, bytes: number) => ({
  content: 'a'.repeat(bytes),
  filename,
  kind: 'text',
  mediaType: 'text/plain',
})

const toolTrace = (title: string, bytes: number) => ({
  input: 'a'.repeat(bytes),
  state: 'output-available',
  title,
  toolCallId: title,
  toolName: 'search',
  type: 'dynamic-tool',
})

describe('上限を超える項目の書き出し', () => {
  it('上限以内のデータは何も除かない', async () => {
    const url = `https://alpha.test/${'a'.repeat(
      BACKUP_RESOURCE_LIMITS.maxUrlBytes - 'https://alpha.test/'.length,
    )}`
    const savedTabs = withAlphaUrl({ normalizedUrl: url, url })
    const { envelope, omissions } = await exportSource({ savedTabs })
    expect(omissions).toEqual([])
    expect(envelope.data.savedTabs.urls).toEqual(savedTabs.urls)
    expect(envelope.data.savedTabs.memberships).toHaveLength(2)
    expect(envelope.data.savedTabs.collections).toHaveLength(2)
  })

  it.each([
    [
      'url',
      {
        url: `https://alpha.test/${'あ'.repeat(BACKUP_RESOURCE_LIMITS.maxUrlBytes / 2)}`,
      },
    ],
    [
      'url',
      {
        normalizedUrl: `https://alpha.test/${'a'.repeat(BACKUP_RESOURCE_LIMITS.maxUrlBytes)}`,
      },
    ],
    ['title', { title: 'a'.repeat(BACKUP_RESOURCE_LIMITS.maxTitleBytes + 1) }],
  ] as const)(
    '%s が上限を超えるタブは、配置ごと除いて知らせる',
    async (reason, overrides) => {
      const savedTabs = withAlphaUrl(overrides)
      const { envelope, omissions } = await exportSource({ savedTabs })

      expect(envelope.data.savedTabs.urls).toEqual([savedTabs.urls[1]])
      expect(envelope.data.savedTabs.memberships).toEqual([
        expect.objectContaining({ urlId: 'url-beta' }),
      ])
      // カテゴリは利用者の設定なので、タブがなくなってもサイトごと残す。
      expect(envelope.data.savedTabs.collections).toHaveLength(2)
      expect(omissions).toEqual([
        {
          collectionIds: ['collection-domain'],
          detail: savedTabs.urls[0]?.url.slice(0, 200),
          id: 'url-alpha',
          label: savedTabs.urls[0]?.title.slice(0, 200),
          reason,
          section: 'savedTabs',
        },
      ])
    },
  )

  it('タブも設定もなくなるサイトは、空のまま残さない', async () => {
    const long = `https://alpha.test/${'a'.repeat(BACKUP_RESOURCE_LIMITS.maxUrlBytes)}`
    const savedTabs = withAlphaUrl({ normalizedUrl: long, url: long })
    const { collections, envelope, omissions } = await exportSource({
      savedTabs: {
        ...savedTabs,
        categories: [],
        collections: savedTabs.collections.map(
          ({ groupId: _groupId, ...collection }) => collection,
        ),
        memberships: savedTabs.memberships.map(
          ({ categoryId: _categoryId, ...membership }) => membership,
        ),
      },
    })
    expect(envelope.data.savedTabs.collections.map(({ id }) => id)).toEqual([
      'collection-custom',
    ])

    // 消えたサイトの省略も、既定の全体の書き出しで知らせる。
    const all = createBackupExportSelection(collections)
    expect(all.collectionIds.toSorted()).toEqual([
      'collection-custom',
      'collection-domain',
    ])
    expect(selectBackupExportOmissions(omissions, all)).toEqual([
      expect.objectContaining({ id: 'url-alpha', reason: 'url' }),
    ])
    expect(
      selectBackupExportOmissions(omissions, {
        ...all,
        collectionIds: ['collection-custom'],
      }),
    ).toEqual([])
  })

  it('アイコンとメモは、その値だけを除いてタブを残す', async () => {
    const savedTabs = withAlphaUrl({
      favIconUrl: `data:image/png;base64,${'a'.repeat(BACKUP_RESOURCE_LIMITS.maxUrlBytes)}`,
    })
    const { envelope, omissions } = await exportSource({
      savedTabs: {
        ...savedTabs,
        memberships: savedTabs.memberships.map((membership) => ({
          ...membership,
          notes:
            membership.urlId === 'url-beta'
              ? 'a'.repeat(BACKUP_RESOURCE_LIMITS.maxNotesBytes + 1)
              : 'short',
        })),
      },
    })

    expect(envelope.data.savedTabs.urls).toHaveLength(2)
    expect(envelope.data.savedTabs.urls[0]).not.toHaveProperty('favIconUrl')
    expect(
      envelope.data.savedTabs.memberships.map(({ notes, urlId }) => [
        urlId,
        notes,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['url-alpha', 'short'],
        ['url-beta', undefined],
      ]),
    )
    expect(omissions.map(({ id, reason }) => [id, reason])).toEqual([
      ['url-alpha', 'favIcon'],
      ['url-beta', 'notes'],
    ])
  })

  it('1件の上限を超える添付とツール記録だけを除き、メッセージは残す', async () => {
    const small = attachment('small.txt', 1)
    const { envelope, omissions } = await exportSource({
      conversations: [
        { id: 'chat', updatedAt: 1, value: { title: '調べもの' } },
      ],
      messages: [
        createMessage('message', 'chat', {
          attachments: [
            attachment(
              'big.txt',
              BACKUP_RESOURCE_LIMITS.maxAttachmentBytes + 1,
            ),
            small,
            'unknown',
          ],
          content: '質問',
          toolTraces: [
            toolTrace('検索', BACKUP_RESOURCE_LIMITS.maxToolTraceBytes),
            { unknown: true },
          ],
        }),
      ],
    })
    expect(envelope.data.messages[0]?.value).toEqual({
      attachments: [small, 'unknown'],
      content: '質問',
      toolTraces: [{ unknown: true }],
    })
    expect(omissions).toEqual([
      {
        collectionIds: [],
        detail: '調べもの',
        id: 'message:0',
        label: 'big.txt',
        reason: 'attachment',
        section: 'aiChat',
      },
      expect.objectContaining({ label: '検索', reason: 'toolTrace' }),
    ])
  })

  it('合計の上限では、新しい会話と新しいメッセージの添付を残す', async () => {
    const { maxAttachmentAggregateBytes, maxAttachmentBytes } =
      BACKUP_RESOURCE_LIMITS
    const capacity = maxAttachmentAggregateBytes / maxAttachmentBytes
    // ID の順と新しさの順を逆にし、並び順を ID に頼らないことを確かめる。
    const newIds = Array.from(
      { length: capacity - 1 },
      (_, index) => `new-${String(99 - index)}`,
    )
    const createFull = (
      id: string,
      conversationId: string,
      createdAt?: number,
    ) =>
      createMessage(
        id,
        conversationId,
        {
          attachments: [attachment(`${id}.txt`, maxAttachmentBytes)],
          content: id,
        },
        createdAt,
      )
    const { envelope, omissions } = await exportSource({
      conversations: [
        {
          id: 'a-old',
          updatedAt: 1,
          value: { messageIds: ['old-2', 'old-1'], title: '古い会話' },
        },
        {
          id: 'b-new',
          updatedAt: 2,
          value: { messageIds: newIds, title: '新しい会話' },
        },
      ],
      messages: [
        createFull('old-1', 'a-old'),
        createFull('old-2', 'a-old'),
        ...newIds.map((id) => createFull(id, 'b-new')),
      ],
    })
    expect(envelope.data.messages).toHaveLength(newIds.length + 2)
    expect(omissions).toEqual([
      expect.objectContaining({
        detail: '古い会話',
        label: 'old-2.txt',
        reason: 'attachmentTotal',
      }),
    ])
  })

  it('ツール記録の合計も、作成日時の新しいものから残す', async () => {
    const { maxToolTraceAggregateBytes } = BACKUP_RESOURCE_LIMITS
    const count = 9
    const bytes = Math.floor(maxToolTraceAggregateBytes / (count - 1)) - 2
    const { omissions } = await exportSource({
      conversations: [{ id: 'chat', updatedAt: 1, value: { title: 'chat' } }],
      messages: Array.from({ length: count }, (_, index) =>
        createMessage(
          `message-${index}`,
          'chat',
          { content: '', toolTraces: [toolTrace(`trace-${index}`, bytes)] },
          index,
        ),
      ),
    })
    expect(omissions).toEqual([
      expect.objectContaining({ label: 'trace-0', reason: 'toolTraceTotal' }),
    ])
  })

  it('選択したデータに属する項目だけを知らせる', async () => {
    const long = `https://alpha.test/${'a'.repeat(BACKUP_RESOURCE_LIMITS.maxUrlBytes)}`
    const savedTabs = withAlphaUrl({ normalizedUrl: long, url: long })
    const { collections, omissions } = await exportSource({
      conversations: [{ id: 'chat', updatedAt: 1, value: { title: 'chat' } }],
      messages: [
        createMessage('message', 'chat', {
          attachments: [
            attachment(
              'big.txt',
              BACKUP_RESOURCE_LIMITS.maxAttachmentBytes + 1,
            ),
          ],
          content: '',
        }),
      ],
      savedTabs: {
        ...savedTabs,
        urls: [
          ...savedTabs.urls,
          {
            firstSavedAt: 1,
            id: 'url-uncollected',
            lastSavedAt: 1,
            normalizedUrl: `${long}2`,
            title: '',
            updatedAt: 1,
            url: `${long}2`,
          },
        ],
      },
    })
    const all = createBackupExportSelection(collections)
    const select = (overrides: Partial<typeof all>) =>
      selectBackupExportOmissions(omissions, { ...all, ...overrides }).map(
        ({ id }) => id,
      )

    expect(select({})).toEqual(['url-alpha', 'url-uncollected', 'message:0'])
    expect(select({ collectionIds: ['collection-custom'] })).toEqual([
      'url-uncollected',
      'message:0',
    ])
    expect(select({ includeUncollectedUrls: false })).toEqual([
      'url-alpha',
      'message:0',
    ])
    expect(
      select({
        sections: { ...all.sections, aiChat: false, savedTabs: false },
      }),
    ).toEqual([])
  })
})
