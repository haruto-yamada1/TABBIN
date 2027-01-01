import type { Page } from '@playwright/test'

import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  readPersistenceV2Store,
  seedStorage,
  test,
  waitForPersistenceV2Ready,
} from './helpers/extension'

type StoredMessage = {
  conversationId: string
  value: { content: string }
}

const createPrompt = (id: string, name: string) => ({
  createdAt: 0,
  id,
  name,
  template: `${name} template`,
  updatedAt: 0,
})

const surfaces = [
  {
    hash: '#/ai-chat',
    name: 'AIチャットページ',
    openChat: async () => {},
    openHistory: async () => {},
  },
  {
    hash: '#/saved-tabs',
    name: '保存タブ画面のチャット',
    openChat: async (page: Page) =>
      page.getByRole('button', { name: 'Open AI chat' }).click(),
    openHistory: async (page: Page) =>
      page.getByRole('button', { name: 'Recent conversations' }).click(),
  },
] as const

for (const { hash, name, openChat, openHistory } of surfaces) {
  test(`${name}でプロンプトを変えて質問しても、再読み込み後に元の会話が残る`, async ({
    extensionId,
    page,
    serviceWorker,
  }, testInfo) => {
    await seedStorage(
      serviceWorker,
      createBaseSeed({
        userSettings: {
          ...defaultUserSettings,
          activeAiSystemPromptId: 'default',
          aiSystemPrompts: [
            createPrompt('default', 'Default'),
            createPrompt('research', 'Research'),
          ],
          ollamaModel: 'e2e-model',
        },
      }),
    )
    await waitForPersistenceV2Ready(serviceWorker)
    // Mock only the Ollama HTTP boundary.
    await serviceWorker.evaluate(() => {
      const originalFetch = globalThis.fetch
      let answers = 0
      globalThis.fetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input)
        if (!url.endsWith('/api/chat')) {
          return originalFetch(input, init)
        }
        answers += 1
        return Response.json({
          created_at: '2026-10-07T00:00:00Z',
          done: true,
          done_reason: 'stop',
          eval_count: 3,
          message: { content: `Answer ${answers}`, role: 'assistant' },
          model: 'e2e-model',
          prompt_eval_count: 2,
        })
      }
    })

    const ask = async (question: string, answer: string) => {
      await page.getByLabel('Ask AI').fill(question)
      await page.getByRole('button', { name: 'Submit', exact: true }).click()
      await expect(
        page.getByText(answer, { exact: true }).first(),
      ).toBeVisible()
    }
    const readConversations = async () => {
      const messages = await readPersistenceV2Store<StoredMessage>(
        serviceWorker,
        'messages',
      )
      const contents = new Map<string, string[]>()
      for (const { conversationId, value } of messages) {
        contents.set(conversationId, [
          ...(contents.get(conversationId) ?? []),
          value.content,
        ])
      }
      return [...contents.values()]
        .map((values) => values.toSorted().join(' / '))
        .toSorted()
    }

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(getExtensionUrl(extensionId, `app.html${hash}`))
    await openChat(page)
    await ask('First question', 'Answer 1')
    await ask('Second question', 'Answer 2')

    await page.getByRole('combobox', { name: 'Default' }).click()
    await page.getByRole('option', { name: 'Research' }).click()
    await expect(page.getByTestId('ai-chat-intro')).toBeVisible()
    await ask('Question after switching', 'Answer 3')

    await page
      .getByRole('button', { name: 'Open system prompt settings' })
      .click()
    await page.getByLabel('System prompt body').fill('Edited template')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByTestId('ai-chat-intro')).toBeVisible()
    await ask('Question after editing', 'Answer 4')

    await expect
      .poll(readConversations)
      .toEqual([
        'Answer 1 / Answer 2 / First question / Second question',
        'Answer 3 / Question after switching',
        'Answer 4 / Question after editing',
      ])

    await page.reload()
    await openChat(page)
    await openHistory(page)
    const originalConversation = page
      .getByTestId(/^conversation-title-/)
      .filter({ hasText: 'First question' })
    await expect(originalConversation).toBeVisible()
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('history.png'),
    })
    await originalConversation.click()
    await expect(
      page.getByText('Answer 1', { exact: true }).first(),
    ).toBeVisible()
    await expect(
      page.getByText('Second question', { exact: true }).first(),
    ).toBeVisible()
  })
}
