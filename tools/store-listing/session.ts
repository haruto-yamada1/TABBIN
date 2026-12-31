import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  createBaseSeed,
  defaultUserSettings,
  seedSavedTabsFixture,
} from '#academy-extension'
import { chromium, expect } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import type { createStoreListingFixture, StoreListingLocale } from './fixture'

type LaunchOptions = NonNullable<
  Parameters<typeof chromium.launchPersistentContext>[1]
>

type ListingSessionOptions = {
  readonly locale: StoreListingLocale
  readonly launch: LaunchOptions
  readonly persistence: ReturnType<typeof createStoreListingFixture>
  readonly settings?: Readonly<Record<string, unknown>>
}

type ListingSession = {
  readonly context: BrowserContext
  readonly extensionId: string
}

/**
 * 使い捨てプロファイルでビルド済みの拡張機能を開き、撮影処理へ渡す。
 * 普段のブラウザのデータは読み書きせず、終了時にプロファイルを消す。
 *
 * @param options 表示言語、起動設定、最初に入れておく架空の保存データ
 * @param run 起動後に行う撮影処理
 * @example
 * await withListingBrowser(
 *   { locale: 'ja', launch: {}, persistence: createStoreListingFixture('ja') },
 *   async ({ context }) => { await context.newPage() },
 * )
 */
export const withListingBrowser = async (
  { launch, locale, persistence, settings }: ListingSessionOptions,
  run: (session: ListingSession) => Promise<void>,
): Promise<void> => {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'tabbin-store-listing-'))
  const extensionPath = path.resolve('.output', 'chrome-mv3')
  try {
    const context = await chromium.launchPersistentContext(profile, {
      // Playwright 同梱版を使えない環境だけ、実行ファイルを明示できる。
      ...(process.env.CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }
        : { channel: 'chromium' }),
      colorScheme: 'light',
      reducedMotion: 'reduce',
      ...launch,
      args: [
        '--enable-unsafe-extension-debugging',
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        ...(launch.args ?? []),
      ],
    })
    try {
      const serviceWorker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker'))
      // 初回起動の設定処理が終わる前に書き込むと、撮影用データが上書きされる。
      await expect
        .poll(async () =>
          serviceWorker.evaluate(async () => {
            const values = await chrome.storage.local.get('changelogShown')
            return values.changelogShown
          }),
        )
        .toBe(true)
      await seedSavedTabsFixture(serviceWorker, {
        storage: createBaseSeed({
          'tab-manager-theme': 'light',
          userSettings: {
            ...defaultUserSettings,
            language: locale,
            ...settings,
          },
        }),
        persistence,
      })
      await run({
        context,
        extensionId: new URL(serviceWorker.url()).host,
      })
    } finally {
      await context.close()
    }
  } finally {
    await rm(profile, { force: true, recursive: true })
  }
}
