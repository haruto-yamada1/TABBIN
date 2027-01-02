// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest'

import { IndexedDbConnectionManager } from '@/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbConnectionManager'
import { LazySavedTabsChatWidget } from '@/features/ai-chat/components/LazySavedTabsChatWidget'
import { AiChatRoute } from '@/features/ai-chat/routes/AiChatRoute'

import {
  getAiConversationHistoryDataPlane,
  resetAiConversationHistoryDataPlaneForTesting,
} from './aiConversationHistoryDataPlane'
import { defaultSettings } from './defaultSettings'

const mocked = vi.hoisted(() => ({
  connectRuntimePort: vi.fn(),
  getRuntime: vi.fn(),
  sendRuntimeMessage: vi.fn(),
}))

vi.mock(
  '@/contexts/saved-tabs/infrastructure/composition/persistenceBootstrapRuntime',
  () => ({ getPersistenceBootstrapRuntime: mocked.getRuntime }),
)
vi.mock(
  '@/contexts/saved-tabs/infrastructure/browser/BroadcastChannelPersistenceChangeAdapter',
  () => ({
    createBroadcastChannelPersistenceChangeAdapter: () => ({
      publish: async () => {},
    }),
  }),
)
vi.mock('@/lib/browser/runtime', () => ({
  connectRuntimePort: mocked.connectRuntimePort,
  sendRuntimeMessage: mocked.sendRuntimeMessage,
}))
vi.mock('@/features/i18n/context/I18nProvider', async () => {
  const { getMessages } = await import('@/features/i18n/messages')
  const messages: Readonly<Record<string, string>> = getMessages('en')
  const t = (key: string, fallback?: string, values?: Record<string, string>) =>
    (messages[key] ?? fallback ?? key).replaceAll(
      /\{\{(\w+)\}\}/g,
      (_match, token: string) => values?.[token] ?? '',
    )
  return { useI18n: () => ({ language: 'en', t }) }
})

const createPrompt = (id: string, name: string) => ({
  createdAt: 0,
  id,
  name,
  template: `${name} template`,
  updatedAt: 0,
})

const originalMessages = [
  { content: 'First question', id: 'message-1', role: 'user' },
  { content: 'First answer', id: 'message-2', role: 'assistant' },
  { content: 'Second question', id: 'message-3', role: 'user' },
  { content: 'Second answer', id: 'message-4', role: 'assistant' },
]
const originalConversation = {
  createdAt: 10,
  id: 'conversation-original',
  messages: originalMessages,
  title: 'First question',
  updatedAt: 20,
}

const createChromeFake = (stored: Record<string, unknown>) => ({
  runtime: {
    getPlatformInfo: (callback: (info: { os: string }) => void) => {
      callback({ os: 'mac' })
    },
  },
  storage: {
    local: {
      get: async () => structuredClone(stored),
      set: async (values: Record<string, unknown>) => {
        Object.assign(stored, structuredClone(values))
      },
    },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  },
})

const views = [
  { name: 'AI chat page', renderView: () => render(<AiChatRoute />) },
  {
    name: 'saved tabs chat widget',
    renderView: () => render(<LazySavedTabsChatWidget defaultOpen />),
  },
]

const switchPrompt = async () => {
  // Radix UI Select does not work with userEvent in jsdom
  // eslint-disable-next-line testing-library/prefer-user-event
  fireEvent.click(await screen.findByRole('combobox', { name: 'Default' }))
  // eslint-disable-next-line testing-library/prefer-user-event
  fireEvent.click(await screen.findByRole('option', { name: 'Research' }))
  await screen.findByRole('combobox', { name: 'Research' })
}

const editActivePrompt = async () => {
  const user = userEvent.setup()
  await user.click(
    await screen.findByRole('button', { name: 'Open system prompt settings' }),
  )
  await user.type(
    await screen.findByLabelText('System prompt body'),
    ' with more detail',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

const promptChanges = [
  { change: switchPrompt, changeName: 'switching the prompt' },
  { change: editActivePrompt, changeName: 'editing the active prompt' },
]

const ask = async (question: string) => {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Ask AI'), question)
  await user.click(screen.getByRole('button', { name: 'Submit' }))
}

describe('changing the system prompt during a conversation', () => {
  let connectionManager: IndexedDbConnectionManager
  let stored: Record<string, unknown>

  const readHistory = async () => {
    // A fresh data plane is what the page gets after a reload.
    resetAiConversationHistoryDataPlaneForTesting()
    return getAiConversationHistoryDataPlane().read()
  }

  beforeEach(() => {
    vi.clearAllMocks()
    stored = {
      userSettings: {
        ...defaultSettings,
        activeAiSystemPromptId: 'default',
        aiSystemPrompts: [
          createPrompt('default', 'Default'),
          createPrompt('research', 'Research'),
        ],
        ollamaModel: 'llama3.2',
      },
    }
    vi.stubGlobal('chrome', createChromeFake(stored))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        disconnect() {}
        observe() {}
        unobserve() {}
      },
    )
    // Keeps the history sidebar closed so its previews do not repeat messages.
    vi.stubGlobal('innerWidth', 800)
    Element.prototype.scrollIntoView = vi.fn()
    connectionManager = new IndexedDbConnectionManager({
      databaseName: 'prompt-change-conversation',
      indexedDb: new IDBFactory(),
    })
    mocked.getRuntime.mockReturnValue({
      connectionManager,
      operationGate: {
        runIndexedDbRead: async <Result,>(operation: () => Promise<Result>) =>
          operation(),
        runIndexedDbWrite: async <Result,>(operation: () => Promise<Result>) =>
          operation(),
      },
    })
    mocked.connectRuntimePort.mockResolvedValue(null)
    mocked.sendRuntimeMessage.mockResolvedValue({
      answer: 'New answer',
      status: 'ok',
    })
    resetAiConversationHistoryDataPlaneForTesting()
  })

  afterEach(() => {
    cleanup()
    connectionManager.close()
    resetAiConversationHistoryDataPlaneForTesting()
    vi.unstubAllGlobals()
  })

  const seedOriginalConversation = async () =>
    getAiConversationHistoryDataPlane().change({
      activeConversationId: originalConversation.id,
      put: [{ conversation: originalConversation }],
    })

  describe.each(views)('$name', ({ renderView }) => {
    it.each(promptChanges)(
      'keeps the original conversation and saves the next question separately after $changeName',
      async ({ change }) => {
        await seedOriginalConversation()
        renderView()
        await screen.findByText('Second answer')

        await change()
        await waitFor(() =>
          expect(screen.getByTestId('ai-chat-intro')).toBeTruthy(),
        )
        await expect(readHistory()).resolves.toEqual({
          activeConversationId: originalConversation.id,
          conversations: [originalConversation],
        })

        await ask('New question')
        await screen.findByText('New answer')

        await waitFor(async () => {
          const history = await readHistory()
          expect(history.conversations).toHaveLength(2)
          expect(history.conversations).toContainEqual(originalConversation)
          const added = history.conversations.find(
            (conversation) =>
              (conversation as { id: string }).id !== originalConversation.id,
          )
          expect(added).toMatchObject({
            id: history.activeConversationId,
            messages: [
              { content: 'New question', role: 'user' },
              { content: 'New answer', role: 'assistant' },
            ],
            title: 'New question',
          })
        })
      },
    )
  })

  it('does not leave an empty conversation behind when the prompt changes before the first question', async () => {
    render(<AiChatRoute />)
    await screen.findByTestId('ai-chat-intro')

    await switchPrompt()
    await ask('New question')
    await screen.findByText('New answer')

    await waitFor(async () => {
      const { conversations } = await readHistory()
      expect(conversations).toHaveLength(1)
      expect(conversations[0]).toMatchObject({
        messages: [{ content: 'New question' }, { content: 'New answer' }],
      })
    })
  })

  it('keeps every question when the prompt changes while an answer is pending', async () => {
    await seedOriginalConversation()
    let resolveAnswer: ((answer: unknown) => void) | undefined
    mocked.sendRuntimeMessage.mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          resolveAnswer = resolve
        }),
    )
    render(<AiChatRoute />)
    await screen.findByText('Second answer')
    await ask('Pending question')
    await waitFor(() => expect(resolveAnswer).toBeDefined())

    await switchPrompt()
    await screen.findByTestId('ai-chat-intro')
    assert.isDefined(resolveAnswer)
    const finish = resolveAnswer
    await act(async () => finish({ answer: 'Late answer', status: 'ok' }))
    await ask('New question')
    await screen.findByText('New answer')

    await waitFor(async () => {
      const { conversations } = await readHistory()
      expect(conversations).toHaveLength(2)
      expect(conversations).toContainEqual(
        expect.objectContaining({
          id: originalConversation.id,
          messages: [
            ...originalMessages,
            expect.objectContaining({ content: 'Pending question' }),
            expect.objectContaining({
              content:
                'The previous response was interrupted. Send your message again if needed.',
              isStreaming: false,
              role: 'assistant',
            }),
          ],
        }),
      )
      expect(JSON.stringify(conversations)).not.toContain('Late answer')
    })
  })
})
