import { expect, test } from '@playwright/test'

import { withFakeOllama } from './helpers/fake-ollama'
import { withUndebuggedExtension } from './helpers/undebugged-extension'
import type { UndebuggedExtension } from './helpers/undebugged-extension'

// Chrome stops an extension service worker after 30 seconds without activity.
const SLOW_FIRST_TOKEN_MS = 40_000
const NEVER_WITHIN_TEST_MS = 600_000

/** More than a minute of generation, so an uncancelled answer cannot finish. */
const LONG_ANSWER = {
  tokenIntervalMs: 100,
  tokens: Array.from({ length: 900 }, () => 'token '),
}

const startNewConversation = async (extension: UndebuggedExtension) => {
  expect(
    await extension.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>(
        'button[aria-label="New conversation"]',
      )
      button?.click()
      return button !== null
    }),
  ).toBe(true)
}

const readPageText = async (extension: UndebuggedExtension) =>
  extension.evaluate(() => document.body.textContent)

const SETUP_TIMEOUT = { timeout: 20_000 }

const sendQuestion = async (extension: UndebuggedExtension) => {
  // Configure the model on another screen so the chat starts with it.
  await extension.openPage('app.html#/options')
  await expect
    .poll(
      async () =>
        extension.evaluate(async () => {
          // onInstalled writes its defaults first; seeding earlier could lose.
          const values =
            await globalThis.chrome?.storage?.local.get('changelogShown')
          return values?.changelogShown
        }),
      SETUP_TIMEOUT,
    )
    .toBe(true)
  await extension.evaluate(async () => {
    await chrome.storage.local.set({
      userSettings: {
        language: 'en',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        ollamaModel: 'e2e-model',
      },
    })
  })
  await extension.openPage('app.html#/ai-chat')
  await expect
    .poll(
      async () =>
        extension.evaluate(() => {
          const input = document.querySelector<HTMLTextAreaElement>(
            'textarea[aria-label="Ask AI"]:enabled',
          )
          input?.focus()
          return input !== null && document.activeElement === input
        }),
      SETUP_TIMEOUT,
    )
    .toBe(true)
  await extension.insertText('Hello')
  await expect
    .poll(async () =>
      extension.evaluate(() => {
        const submit = document.querySelector<HTMLButtonElement>(
          '[data-testid="chat-form"] button[type="submit"]:enabled',
        )
        submit?.click()
        return submit !== null
      }),
    )
    .toBe(true)
}

test.describe('AI chat with a slow Ollama and no DevTools on the worker', () => {
  // Every test starts its own browser.
  test.describe.configure({ timeout: 60_000 })

  test('最初の応答まで30秒を超えても会話が完了する', async () => {
    test.setTimeout(SLOW_FIRST_TOKEN_MS + 60_000)
    await withFakeOllama(
      {
        firstTokenDelayMs: SLOW_FIRST_TOKEN_MS,
        tokens: ['Slow ', 'answer ', 'arrived.'],
      },
      async (ollama) => {
        await withUndebuggedExtension(async (extension) => {
          await sendQuestion(extension)
          await expect.poll(ollama.receivedChats).toBe(1)
          expect(await extension.readWorkerAttachments()).toEqual([false])

          await expect
            .poll(async () => readPageText(extension), {
              timeout: SLOW_FIRST_TOKEN_MS + 10_000,
            })
            .toContain('Slow answer arrived.')
          expect(ollama.receivedChats()).toBe(1)
          expect(ollama.cancelledChats()).toBe(0)
        })
      },
    )
  })

  // Chromium 161 keeps an extension's aborted request open until the response
  // headers arrive, so the earliest guaranteed stop is Ollama's first token.
  test('最初のトークンより前に新しい会話を始めると、回答を作り終える前に Ollama への要求が止まる', async () => {
    await withFakeOllama(
      { ...LONG_ANSWER, firstTokenDelayMs: 3_000 },
      async (ollama) => {
        await withUndebuggedExtension(async (extension) => {
          await sendQuestion(extension)
          await expect.poll(ollama.receivedChats).toBe(1)
          expect(ollama.sentTokens()).toBe(0)

          await startNewConversation(extension)

          await expect.poll(ollama.cancelledChats, { timeout: 10_000 }).toBe(1)
        })
      },
    )
  })

  test('回答の受信中に新しい会話を始めると Ollama への要求も止まる', async () => {
    await withFakeOllama(
      { ...LONG_ANSWER, firstTokenDelayMs: 0 },
      async (ollama) => {
        await withUndebuggedExtension(async (extension) => {
          await sendQuestion(extension)
          await expect.poll(ollama.sentTokens).toBeGreaterThan(0)
          expect(ollama.cancelledChats()).toBe(0)

          await startNewConversation(extension)

          await expect.poll(ollama.cancelledChats).toBe(1)
        })
      },
    )
  })

  test('service worker が止まると時間切れと分かる表示になる', async ({
    browserName,
  }, testInfo) => {
    void browserName
    await withFakeOllama(
      { firstTokenDelayMs: NEVER_WITHIN_TEST_MS, tokens: ['Too late.'] },
      async (ollama) => {
        await withUndebuggedExtension(async (extension) => {
          await sendQuestion(extension)
          await expect.poll(ollama.receivedChats).toBe(1)

          await extension.stopWorker()

          await expect
            .poll(async () => readPageText(extension))
            .toContain('The connection timed out while waiting for the AI')
          await testInfo.attach('ai-chat-timeout', {
            body: await extension.screenshot(),
            contentType: 'image/png',
          })
        })
      },
    )
  })
})
