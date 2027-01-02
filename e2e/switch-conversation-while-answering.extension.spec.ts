import type { Page } from '@playwright/test'

import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  seedStorage,
  test,
  waitForPersistenceV2Ready,
} from './helpers/extension'

const INTERRUPTED =
  'The previous response was interrupted. Send your message again if needed.'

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
  test(`${name}で回答中に別の会話や新しい会話へ移ると、元の会話に中断と表示され、遅れた回答は混ざらない`, async ({
    extensionId,
    page,
    serviceWorker,
  }, testInfo) => {
    await seedStorage(
      serviceWorker,
      createBaseSeed({
        userSettings: { ...defaultUserSettings, ollamaModel: 'e2e-model' },
      }),
    )
    await waitForPersistenceV2Ready(serviceWorker)
    // Mock only the Ollama HTTP boundary. Slow questions wait for the release.
    await serviceWorker.evaluate(() => {
      const originalFetch = globalThis.fetch
      const release = new Promise<void>((resolve) => {
        globalThis.addEventListener('e2e-release-answers', () => resolve())
      })
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init)
        if (!request.url.endsWith('/api/chat')) {
          return originalFetch(input, init)
        }
        const { messages } = (await request.json()) as {
          messages: { content: string }[]
        }
        const question = messages.at(-1)?.content ?? ''
        if (question.startsWith('Slow')) {
          await release
        }
        return Response.json({
          created_at: '2026-10-07T00:00:00Z',
          done: true,
          done_reason: 'stop',
          eval_count: 3,
          message: { content: `Reply to ${question}`, role: 'assistant' },
          model: 'e2e-model',
          prompt_eval_count: 2,
        })
      }
    })

    const send = async (question: string) => {
      await page.getByLabel('Ask AI').fill(question)
      await page.getByRole('button', { name: 'Submit', exact: true }).click()
    }
    const log = page.getByRole('log')
    const selectConversation = async (title: string) => {
      await openHistory(page)
      await page
        .getByTestId(/^conversation-title-/)
        .filter({ hasText: title })
        .click()
    }
    const startConversation = async () => {
      await page
        .getByRole('button', { name: 'New conversation', exact: true })
        .click()
      await expect(page.getByTestId('ai-chat-intro')).toBeVisible()
    }

    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(getExtensionUrl(extensionId, `app.html${hash}`))
    await openChat(page)
    await send('Quick one')
    await expect(log.getByText('Reply to Quick one')).toBeVisible()

    await startConversation()
    await send('Slow first')
    await expect(log.getByText('Slow first').first()).toBeVisible()
    await selectConversation('Quick one')
    await expect(log.getByText('Reply to Quick one')).toBeVisible()

    await selectConversation('Slow first')
    await expect(log.getByText('Slow first').first()).toBeVisible()
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('returned.png'),
    })
    await expect(log.getByText(INTERRUPTED)).toBeVisible()

    await send('Slow second')
    await expect(log.getByText('Slow second').first()).toBeVisible()
    await startConversation()
    await serviceWorker.evaluate(() => {
      globalThis.dispatchEvent(new Event('e2e-release-answers'))
    })
    await send('Quick two')
    await expect(log.getByText('Reply to Quick two')).toBeVisible()
    await expect(log.getByText('Reply to Slow')).toHaveCount(0)

    await selectConversation('Slow first')
    await expect(log.getByText(INTERRUPTED)).toHaveCount(2)
    await page.reload()
    await openChat(page)
    await expect(log.getByText(INTERRUPTED)).toHaveCount(2)
    await expect(log.getByText('Reply to')).toHaveCount(0)
  })
}
