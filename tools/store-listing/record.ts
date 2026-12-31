/* eslint-disable no-await-in-loop -- 録画と撮影は同じ画面を使うため、1 件ずつ順に進める */
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

import { getExtensionUrl, triggerToolbarAction } from '#academy-extension'
import { expect } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { createEmptyPersistenceFixture } from '@/test/fixtures/persistenceBrowserFixtures'

import { createStoreListingTabs, STORE_LISTING_LOCALES } from './fixture'
import type { StoreListingLocale } from './fixture'
import { withListingBrowser } from './session'

const WIDTH = 1280
const HEIGHT = 720

const labels = {
  ja: {
    open: '保存したタブを開く',
    query: '京都',
    result: '京都の宿を比較する',
    save: '保存して閉じる',
    search: '検索',
  },
  en: {
    open: 'Open saved tabs',
    query: 'Kyoto',
    result: 'Kyoto hotels compared',
    save: 'Save & close',
    search: 'Search',
  },
} as const satisfies Record<StoreListingLocale, Record<string, string>>

/**
 * 画面全体の録画を始め、停止用の関数を返す。
 * タブが閉じる様子を見せるため、ページ内の録画ではなくウィンドウごと撮る。
 *
 * @param output 書き出す MP4 の絶対パス
 * @returns 録画を閉じて書き出しの完了を待つ関数
 * @example
 * const stop = startScreenRecording('/tmp/demo.mp4')
 * await stop()
 */
const startScreenRecording = (output: string) => {
  const display = process.env.DISPLAY
  if (!display) {
    throw new Error('Run this script with xvfb-run.')
  }
  const recorder = spawn(
    process.env.FFMPEG_PATH ?? 'ffmpeg',
    // prettier-ignore
    [
      '-v', 'error', '-y',
      '-f', 'x11grab', '-draw_mouse', '0', '-framerate', '30',
      '-video_size', `${WIDTH}x${HEIGHT}`, '-i', display,
      '-c:v', 'libx264', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', output,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const exited = new Promise<number | null>((resolve, reject) => {
    recorder.once('error', reject)
    recorder.once('close', resolve)
  })
  return async (): Promise<void> => {
    recorder.stdin.end('q')
    const code = await exited
    if (code !== 0) {
      throw new Error(`ffmpeg exited with ${String(code)}`)
    }
  }
}

/** 架空の URL を外部へ問い合わせず、題名だけの簡単なページで応答する。 */
const serveListingTabs = async (
  context: BrowserContext,
  locale: StoreListingLocale,
): Promise<void> => {
  const titles = new Map(
    createStoreListingTabs(locale).map(({ title, url }) => [url, title]),
  )
  await context.route('https://*.example/**', async (route) => {
    const title = titles.get(route.request().url())
    if (title === undefined) {
      await route.abort()
      return
    }
    // 翻訳の提案は TABBIN の機能ではないため、notranslate で画面に出さない。
    await route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="${locale}"><meta name="google" content="notranslate"><title>${title}</title><body style="font:32px sans-serif;margin:64px"><h1>${title}</h1></body></html>`,
    })
  })
}

const openListingTabs = async (
  context: BrowserContext,
  locale: StoreListingLocale,
): Promise<Page> => {
  let current = await context.newPage()
  const [first, ...rest] = createStoreListingTabs(locale)
  if (!first) {
    throw new Error('The listing fixture has no tabs.')
  }
  await current.goto(first.url)
  for (const { url } of rest) {
    current = await context.newPage()
    await current.goto(url)
  }
  return current
}

/**
 * 「たくさんのタブ → 保存 → ドメイン別 → 検索 → 開く」を約 30 秒で録画する。
 * 操作の間の待ち時間は、見る人が画面を読むための長さ。
 *
 * @param locale 録画する表示言語
 * @example
 * await recordLocale('ja') // docs/store-listing/video/demo.ja.mp4
 */
const recordLocale = async (locale: StoreListingLocale): Promise<void> => {
  const outputDir = path.resolve('docs', 'store-listing', 'video')
  await mkdir(outputDir, { recursive: true })
  await withListingBrowser(
    {
      locale,
      launch: {
        headless: false,
        viewport: null,
        args: [
          `--window-size=${WIDTH},${HEIGHT}`,
          '--window-position=0,0',
          // 架空ドメインの名前解決やブラウザ自身の通信を外へ出さない。
          '--no-proxy-server',
          '--host-resolver-rules=MAP * ~NOTFOUND',
        ],
      },
      persistence: createEmptyPersistenceFixture(),
      settings: { clickBehavior: 'saveWindowTabs' },
    },
    async ({ context, extensionId }) => {
      const text = labels[locale]
      await serveListingTabs(context, locale)
      const initialPages = context.pages()
      const lastTab = await openListingTabs(context, locale)
      // 起動時の空白タブなどを除き、保存対象のタブだけを画面に残す。
      await Promise.all(initialPages.map(async (page) => page.close()))
      await lastTab.bringToFront()

      const stop = startScreenRecording(
        path.join(outputDir, `demo.${locale}.mp4`),
      )
      try {
        await wait(5000)

        const previewOpened = context.waitForEvent('page')
        await triggerToolbarAction(context, lastTab, extensionId)
        const preview = await previewOpened
        const save = preview.getByRole('button', {
          name: text.save,
          exact: true,
        })
        await expect(save).toBeEnabled()
        await wait(5000)
        await save.click()
        await expect.poll(() => lastTab.isClosed()).toBe(true)
        await wait(3000)

        await preview
          .getByRole('link', { name: text.open, exact: true })
          .click()
        const isSavedTabs = (page: Page) =>
          page.url().startsWith(getExtensionUrl(extensionId, 'app.html'))
        await expect.poll(() => context.pages().some(isSavedTabs)).toBe(true)
        const savedTabs = context.pages().find(isSavedTabs)
        if (!savedTabs) {
          throw new Error('The saved tabs page did not open.')
        }
        const result = savedTabs.getByRole('link', { name: text.result })
        await expect(result).toBeVisible()
        await wait(6000)

        await savedTabs
          .getByRole('textbox', { name: text.search, exact: true })
          .pressSequentially(text.query, { delay: 250 })
        await wait(4000)

        const opened = context.waitForEvent('page')
        await result.click()
        const openedTab = await opened
        // 拡張機能が開いた直後の通信は Playwright の応答より先に走る。
        // 背景にある間に読み直し、架空ページの表示後に切り替えて見せる。
        await openedTab.reload()
        await expect(openedTab).toHaveTitle(text.result)
        await wait(1500)
        await openedTab.bringToFront()
        await wait(4000)
      } finally {
        // 途中で失敗しても録画プロセスを残さない。
        await stop()
      }
    },
  )
}

const [requested] = process.argv.slice(2)
const locales = STORE_LISTING_LOCALES.filter(
  (locale) => requested === undefined || locale === requested,
)
if (locales.length === 0) {
  throw new Error(`Locale must be one of: ${STORE_LISTING_LOCALES.join(', ')}`)
}
for (const locale of locales) {
  await recordLocale(locale)
}
