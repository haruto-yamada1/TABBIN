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

type StoredMessage = { conversationId: string; value: { content: string } }

test('2つのタブで AI チャットを使っても会話が消えず、削除した会話も復活しない', async ({
  extensionContext,
  extensionId,
  page: tabA,
  serviceWorker,
}, testInfo) => {
  await seedStorage(
    serviceWorker,
    createBaseSeed({
      userSettings: { ...defaultUserSettings, ollamaModel: 'e2e-model' },
    }),
  )
  await waitForPersistenceV2Ready(serviceWorker)
  // Mock only the Ollama HTTP boundary. "Slow" questions wait for a release.
  await serviceWorker.evaluate(() => {
    const originalFetch = globalThis.fetch
    const released = new Promise<void>((resolve) => {
      Object.assign(globalThis, { releaseSlowAnswer: resolve })
    })
    globalThis.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.endsWith('/api/chat')) {
        return originalFetch(input, init)
      }
      const request = new Request(input, init)
      const { messages } = (await request.json()) as {
        messages: { content: string }[]
      }
      const question = messages.at(-1)?.content ?? ''
      if (question.startsWith('Slow')) {
        await released
      }
      return Response.json({
        created_at: '2026-10-07T00:00:00Z',
        done: true,
        done_reason: 'stop',
        eval_count: 3,
        message: { content: `Answer to ${question}`, role: 'assistant' },
        model: 'e2e-model',
        prompt_eval_count: 2,
      })
    }
  })

  const openChat = async (page: Page) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(getExtensionUrl(extensionId, 'app.html#/ai-chat'))
    await expect(page.getByLabel('Ask AI')).toBeVisible()
  }
  const submit = async (page: Page, question: string) => {
    await page.getByLabel('Ask AI').fill(question)
    await page.getByRole('button', { name: 'Submit', exact: true }).click()
  }
  const expectAnswer = async (page: Page, question: string) =>
    expect(
      page
        .getByTestId('chat-widget-shell')
        .getByText(`Answer to ${question}`, { exact: true }),
    ).toBeVisible()
  const titles = (page: Page) => page.getByTestId(/^conversation-title-/)
  const readConversations = async () => {
    const messages = await readPersistenceV2Store<StoredMessage>(
      serviceWorker,
      'messages',
    )
    const contents = Map.groupBy(
      messages,
      ({ conversationId }) => conversationId,
    )
    return [...contents.values()]
      .map((values) =>
        values
          .map(({ value }) => value.content)
          .toSorted()
          .join(' / '),
      )
      .toSorted()
  }

  const tabB = await extensionContext.newPage()
  await openChat(tabA)
  await openChat(tabB)

  await submit(tabB, 'Question in B')
  await expectAnswer(tabB, 'Question in B')
  await submit(tabA, 'Slow question in A')

  // Writing in B must not stop the answer that A is waiting for.
  await tabB.getByRole('button', { name: 'New conversation' }).click()
  await submit(tabB, 'Second question in B')
  await expectAnswer(tabB, 'Second question in B')
  await expect(titles(tabA)).toHaveCount(3)
  await serviceWorker.evaluate(() => {
    ;(
      globalThis as typeof globalThis & { releaseSlowAnswer: () => void }
    ).releaseSlowAnswer()
  })
  await expectAnswer(tabA, 'Slow question in A')
  await expect
    .poll(readConversations)
    .toEqual([
      'Answer to Question in B / Question in B',
      'Answer to Second question in B / Second question in B',
      'Answer to Slow question in A / Slow question in A',
    ])
  await tabA.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('tab-a-all-conversations.png'),
  })

  await tabB
    .getByRole('button', { name: 'Delete Question in B', exact: true })
    .click()
  await tabB
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(titles(tabA)).toHaveCount(2)
  await submit(tabA, 'Follow-up in A')
  await expectAnswer(tabA, 'Follow-up in A')
  await expect
    .poll(readConversations)
    .toEqual([
      'Answer to Follow-up in A / Answer to Slow question in A / Follow-up in A / Slow question in A',
      'Answer to Second question in B / Second question in B',
    ])

  await tabA.reload()
  await expect(titles(tabA)).toHaveText([
    'Slow question in A',
    'Second question in B',
  ])
  await expectAnswer(tabA, 'Follow-up in A')
  await tabA.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('tab-a-after-delete.png'),
  })
})
