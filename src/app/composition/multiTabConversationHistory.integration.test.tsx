// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest'

import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { useSharedAiChatHistory } from '@/features/ai-chat/hooks/useSharedAiChatHistory'
import type {
  AiChatConversation,
  AiChatConversationMessage,
} from '@/features/ai-chat/types'

import {
  getAiConversationHistoryDataPlane,
  resetAiConversationHistoryDataPlaneForTesting,
} from './aiConversationHistoryDataPlane'

const mocked = vi.hoisted(() => ({ getRuntime: vi.fn(), logError: vi.fn() }))

vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime',
  () => ({ getPersistenceBootstrapRuntime: mocked.getRuntime }),
)
vi.mock('@/lib/logging/logger', () => ({ logger: { error: mocked.logError } }))
vi.mock('@/features/i18n/context/I18nProvider', () => {
  const t = (key: string) => key
  return { useI18n: () => ({ language: 'en', t }) }
})

const question = (id: string, content = id): AiChatConversationMessage => ({
  content,
  id,
  role: 'user',
})
const answer = (
  id: string,
  content: string,
  isStreaming = false,
): AiChatConversationMessage => ({
  content,
  id,
  isStreaming,
  role: 'assistant',
})
const createConversation = (id: string, updatedAt: number) => ({
  createdAt: updatedAt,
  id,
  messages: [question(`${id}-q1`), answer(`${id}-a1`, `${id} answer`)],
  title: `${id}-q1`,
  updatedAt,
})
const conversationX = createConversation('x', 20)
const conversationY = createConversation('y', 10)

const openTab = async () => {
  const { result } = renderHook(() => useSharedAiChatHistory())
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  return result
}
type Tab = Awaited<ReturnType<typeof openTab>>

const send = (tab: Tab, ...added: AiChatConversationMessage[]) => {
  const messages = tab.current.activeConversation?.messages ?? []
  act(() => tab.current.updateMessages([...messages, ...added]))
}

const readConversations = async () => {
  const { conversations } = await getAiConversationHistoryDataPlane().read()
  return new Map(
    (conversations as AiChatConversation[]).map(({ id, messages }) => [
      id,
      messages.map((message) => message.id),
    ]),
  )
}

const listedIds = (tab: Tab) => tab.current.historyItems.map(({ id }) => id)

describe('AI chat history shared by two tabs', () => {
  let connectionManager: IndexedDbConnectionManager

  beforeEach(() => {
    vi.clearAllMocks()
    const stored: Record<string, unknown> = {}
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async () => structuredClone(stored),
          set: async (values: Record<string, unknown>) => {
            Object.assign(stored, structuredClone(values))
          },
        },
      },
    })
    connectionManager = new IndexedDbConnectionManager({
      databaseName: 'multi-tab-conversation-history',
      indexedDb: new IDBFactory(),
    })
    const run = async <Result,>(operation: () => Promise<Result>) => operation()
    mocked.getRuntime.mockReturnValue({
      connectionManager,
      operationGate: { runIndexedDbRead: run, runIndexedDbWrite: run },
    })
    resetAiConversationHistoryDataPlaneForTesting()
  })

  afterEach(() => {
    cleanup()
    connectionManager.close()
    resetAiConversationHistoryDataPlaneForTesting()
    vi.unstubAllGlobals()
  })

  const seed = async () => {
    await getAiConversationHistoryDataPlane().change({
      activeConversationId: conversationX.id,
      put: [{ conversation: conversationX }, { conversation: conversationY }],
    })
  }

  // A tab that receives no notification keeps the list it loaded when it opened.
  describe.each([
    { name: 'receiving changes', receivesChanges: true },
    { name: 'holding a stale list', receivesChanges: false },
  ])('$name', ({ receivesChanges }) => {
    beforeEach(() => {
      if (!receivesChanges) {
        vi.stubGlobal('BroadcastChannel', undefined)
      }
    })

    it('keeps the conversations started separately in both tabs', async () => {
      const tabA = await openTab()
      const tabB = await openTab()

      send(tabB, question('from-b'))
      await waitFor(async () =>
        expect((await readConversations()).size).toBe(1),
      )
      send(tabA, question('from-a'))

      await waitFor(async () =>
        expect([...(await readConversations()).values()].flat()).toHaveLength(
          2,
        ),
      )
      expect(
        [...(await readConversations()).values()].map((ids) => ids.join(',')),
      ).toEqual(expect.arrayContaining(['from-a', 'from-b']))
      expect(tabA.current.activeConversation?.title).toBe('from-a')
      expect(tabB.current.activeConversation?.title).toBe('from-b')
      expect(tabA.current.historyError).toBeNull()
    })

    it('does not bring back a conversation deleted in the other tab', async () => {
      await seed()
      const tabA = await openTab()
      const tabB = await openTab()

      act(() => tabB.current.deleteConversation('y'))
      await waitFor(async () =>
        expect([...(await readConversations()).keys()]).toEqual(['x']),
      )
      send(tabA, question('x-q2'))

      await waitFor(async () =>
        expect((await readConversations()).get('x')).toContain('x-q2'),
      )
      expect([...(await readConversations()).keys()]).toEqual(['x'])
    })

    it('keeps messages added to the same conversation in both tabs', async () => {
      await seed()
      const tabA = await openTab()
      const tabB = await openTab()

      send(tabB, question('from-b'))
      await waitFor(async () =>
        expect((await readConversations()).get('x')).toContain('from-b'),
      )
      send(tabA, question('from-a'))

      await waitFor(async () =>
        expect((await readConversations()).get('x')).toEqual([
          'x-q1',
          'x-a1',
          'from-b',
          'from-a',
        ]),
      )
    })
  })

  it('reports a question sent to a deleted conversation instead of restoring it', async () => {
    await seed()
    vi.stubGlobal('BroadcastChannel', undefined)
    const tabA = await openTab()
    const tabB = await openTab()
    act(() => tabB.current.deleteConversation('x'))
    await waitFor(async () =>
      expect([...(await readConversations()).keys()]).toEqual(['y']),
    )

    send(tabA, question('x-q2'))

    await waitFor(() => expect(tabA.current.historyError).toBe('save'))
    await waitFor(() => expect(listedIds(tabA)).toEqual(['y']))
    expect(tabA.current.activeConversation?.id).toBe('y')
    expect([...(await readConversations()).keys()]).toEqual(['y'])
  })

  it('shows additions, answers and deletions from the other tab', async () => {
    await seed()
    const tabA = await openTab()
    const tabB = await openTab()

    send(tabB, question('x-q2'), answer('x-a2', 'New answer'))
    await waitFor(() =>
      expect(tabA.current.activeConversation?.messages.at(-1)?.content).toBe(
        'New answer',
      ),
    )

    act(() => tabB.current.createConversation())
    send(tabB, question('z-q1'))
    await waitFor(() => expect(tabA.current.historyItems).toHaveLength(3))
    expect(tabA.current.activeConversation?.id).toBe('x')

    act(() => tabB.current.deleteConversation('x'))
    await waitFor(() => expect(tabA.current.historyItems).toHaveLength(2))
    expect(tabA.current.activeConversation?.title).toBe('z-q1')
  })

  it('opens a new conversation when the other tab deletes the last one', async () => {
    await getAiConversationHistoryDataPlane().change({
      activeConversationId: 'x',
      put: [{ conversation: conversationX }],
    })
    const tabA = await openTab()
    const tabB = await openTab()

    act(() => tabB.current.deleteConversation('x'))
    await waitFor(() => expect(listedIds(tabA)).toEqual([]))
    expect(tabA.current.activeConversation?.messages).toEqual([])

    send(tabA, question('next'))
    await waitFor(async () =>
      expect([...(await readConversations()).values()]).toEqual([['next']]),
    )
  })

  it('refreshes a stale list when the tab regains focus', async () => {
    await seed()
    vi.stubGlobal('BroadcastChannel', undefined)
    const tabA = await openTab()
    const tabB = await openTab()
    act(() => tabB.current.deleteConversation('y'))
    await waitFor(async () =>
      expect([...(await readConversations()).keys()]).toEqual(['x']),
    )
    expect(listedIds(tabA)).toEqual(['x', 'y'])

    act(() => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => expect(listedIds(tabA)).toEqual(['x']))
  })

  it('shows the answer finished in the other tab while this tab was opening', async () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const dataPlane = getAiConversationHistoryDataPlane()
    const generating = {
      ...conversationX,
      messages: [question('x-q1'), answer('x-a1', 'Partial', true)],
    }
    const finished = {
      ...conversationX,
      messages: [question('x-q1'), answer('x-a1', 'Finished')],
    }
    await dataPlane.change({
      activeConversationId: 'x',
      put: [{ conversation: generating }],
    })
    const read = dataPlane.read
    vi.spyOn(dataPlane, 'read').mockImplementationOnce(async () => {
      const beforeFinish = await read()
      await dataPlane.change({
        activeConversationId: 'x',
        put: [{ conversation: finished, lastKnown: generating }],
      })
      return beforeFinish
    })

    const tab = await openTab()

    expect(tab.current.activeConversation?.messages).toEqual(finished.messages)
  })

  it('finishes a failed deletion with the next save instead of restoring it', async () => {
    await seed()
    vi.stubGlobal('BroadcastChannel', undefined)
    const tab = await openTab()
    vi.spyOn(
      getAiConversationHistoryDataPlane(),
      'change',
    ).mockRejectedValueOnce(new Error('unavailable'))
    act(() => tab.current.deleteConversation('y'))
    await waitFor(() => expect(tab.current.historyError).toBe('save'))
    expect([...(await readConversations()).keys()]).toEqual(['x', 'y'])

    // Reading the stored list again must not undo the deletion on screen.
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    send(tab, question('x-q2'))

    await waitFor(async () =>
      expect([...(await readConversations()).keys()]).toEqual(['x']),
    )
    await waitFor(() => expect(tab.current.historyError).toBeNull())
    expect(listedIds(tab)).toEqual(['x'])
  })

  it('does not interrupt an answer being generated when another tab opens and writes', async () => {
    await seed()
    const tabA = await openTab()
    send(tabA, question('x-q2'), answer('x-a2', '', true))
    await waitFor(async () =>
      expect((await readConversations()).get('x')).toContain('x-a2'),
    )
    const generating = tabA.current.activeConversation
    assert.isNotNull(generating)

    // Opening the page marks unfinished answers as interrupted.
    const tabB = await openTab()
    expect(tabB.current.activeConversation?.messages.at(-1)).toMatchObject({
      content: 'aiChat.interruptedResponse',
      isStreaming: false,
    })
    send(tabB, question('from-b'))
    act(() => tabB.current.deleteConversation('y'))
    await waitFor(() => expect(listedIds(tabA)).toEqual(['x']))
    expect(tabA.current.activeConversation).toBe(generating)

    act(() =>
      tabA.current.updateMessages(
        generating.messages.map((message) =>
          message.id === 'x-a2' ? answer('x-a2', 'Finished') : message,
        ),
      ),
    )

    const expected = ['x-q1', 'x-a1', 'x-q2', 'x-a2', 'from-b']
    await waitFor(() => {
      for (const tab of [tabA, tabB]) {
        const messages = tab.current.activeConversation?.messages ?? []
        expect(messages.map(({ id }) => id)).toEqual(expected)
        expect(messages.find(({ id }) => id === 'x-a2')?.content).toBe(
          'Finished',
        )
      }
    })
    expect((await readConversations()).get('x')).toEqual(expected)
  })

  describe('leaving a conversation while its answer is being generated', () => {
    const interrupted = {
      content: 'aiChat.interruptedResponse',
      id: 'x-a2',
      isStreaming: false,
      role: 'assistant',
    }
    const readMessages = async (id: string) => {
      const { conversations } = await getAiConversationHistoryDataPlane().read()
      return (conversations as AiChatConversation[]).find(
        (conversation) => conversation.id === id,
      )?.messages
    }

    it.each([
      {
        leave: (tab: Tab) => tab.current.selectConversation('y'),
        name: 'another conversation is opened',
      },
      {
        leave: (tab: Tab) => tab.current.createConversation(),
        name: 'a new conversation is started',
      },
    ])('saves the answer as interrupted when $name', async ({ leave }) => {
      await seed()
      const tab = await openTab()
      send(tab, question('x-q2'), answer('x-a2', '', true))

      act(() => leave(tab))

      expect(tab.current.activeConversation?.id).not.toBe('x')
      const expected = [
        ...conversationX.messages,
        question('x-q2'),
        interrupted,
      ]
      await waitFor(async () =>
        expect(await readMessages('x')).toEqual(expected),
      )
      expect(await readMessages('y')).toEqual(conversationY.messages)
      expect(tab.current.historyError).toBeNull()

      act(() => tab.current.selectConversation('x'))
      expect(tab.current.activeConversation?.messages).toEqual(expected)
    })

    it('marks the first answer of a conversation that was just started', async () => {
      await seed()
      const tab = await openTab()
      act(() => tab.current.createConversation())
      const startedId = tab.current.activeConversation?.id
      assert.isDefined(startedId)
      send(tab, question('z-q1'), answer('x-a2', '', true))

      act(() => tab.current.createConversation())

      await waitFor(async () =>
        expect(await readMessages(startedId)).toEqual([
          question('z-q1'),
          interrupted,
        ]),
      )
    })

    it('keeps a finished answer and the answer another tab is generating', async () => {
      await seed()
      const tabA = await openTab()
      const tabB = await openTab()
      send(tabB, question('x-q2'), answer('x-a2', '', true))
      await waitFor(() =>
        expect(tabA.current.activeConversation?.messages).toHaveLength(4),
      )

      act(() => tabA.current.selectConversation('y'))
      act(() => tabA.current.selectConversation('x'))
      await waitFor(async () =>
        expect((await readMessages('x'))?.at(-1)?.isStreaming).toBe(true),
      )

      act(() =>
        tabB.current.updateMessages([
          ...conversationX.messages,
          question('x-q2'),
          answer('x-a2', 'Finished'),
        ]),
      )
      act(() => tabB.current.selectConversation('y'))
      await waitFor(() =>
        expect(tabA.current.activeConversation?.messages.at(-1)?.content).toBe(
          'Finished',
        ),
      )
      expect((await readMessages('x'))?.at(-1)?.content).toBe('Finished')
    })
  })
})
