/* eslint-disable no-await-in-loop -- 録画と撮影は同じ画面を使うため、1 件ずつ順に進める */
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { getExtensionUrl } from '#academy-extension'
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

import { createStoreListingFixture, STORE_LISTING_LOCALES } from './fixture'
import type { StoreListingLocale } from './fixture'
import { withListingBrowser } from './session'

/**
 * ストアが受け付ける 1280x800 px を、CSS 上は 1024x640 で撮る。
 * ストアでは縮小表示されるため、画面を拡大して文字を読みやすくする。
 */
const VIEWPORT = { width: 1024, height: 640 }
const DEVICE_SCALE_FACTOR = 1.25

type Scene = {
  readonly file: string
  readonly route: string
  readonly ready: Readonly<Record<StoreListingLocale, string>>
  readonly prepare?: (page: Page, locale: StoreListingLocale) => Promise<void>
}

const scenes: readonly Scene[] = [
  {
    file: '01-domain.png',
    route: 'app.html#/saved-tabs?mode=domain',
    ready: { ja: '会員登録の仕様書', en: 'Sign-up flow spec' },
  },
  {
    file: '02-search.png',
    route: 'app.html#/saved-tabs?mode=domain',
    ready: { ja: '京都の宿を比較する', en: 'Kyoto hotels compared' },
    prepare: async (page, locale) => {
      await page
        .getByRole('textbox', {
          name: locale === 'ja' ? '検索' : 'Search',
          exact: true,
        })
        .fill(locale === 'ja' ? '京都' : 'Kyoto')
      // 一致しないタブが消えるまで待ち、絞り込み後の画面だけを残す。
      await expect(
        page.getByText(
          locale === 'ja' ? '会員登録の仕様書' : 'Sign-up flow spec',
        ),
      ).toBeHidden()
    },
  },
  {
    file: '03-projects.png',
    route: 'app.html#/saved-tabs?mode=custom',
    ready: { ja: '新機能の公開準備', en: 'Feature launch' },
  },
  {
    file: '04-options.png',
    route: 'app.html#/options',
    ready: {
      ja: '拡張機能ボタンをクリックした時の挙動',
      en: 'Click action',
    },
  },
]

/**
 * 1 言語分の掲載画像を、実際の拡張機能の画面から撮る。
 *
 * @param locale 撮影する表示言語
 * @example
 * await captureLocale('ja') // docs/store-listing/images/ja/*.png
 */
const captureLocale = async (locale: StoreListingLocale): Promise<void> => {
  const outputDir = path.resolve('docs', 'store-listing', 'images', locale)
  await mkdir(outputDir, { recursive: true })
  await withListingBrowser(
    {
      locale,
      launch: { viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR },
      persistence: createStoreListingFixture(locale),
    },
    async ({ context, extensionId }) => {
      for (const { file, prepare, ready, route } of scenes) {
        // 前の画面の検索語などを持ち越さないよう、画面ごとにページを開き直す。
        const page = await context.newPage()
        await page.goto(getExtensionUrl(extensionId, route))
        await expect(page.getByText(ready[locale]).first()).toBeVisible()
        await prepare?.(page, locale)
        await page.evaluate(async () => {
          await document.fonts.ready
        })
        await page.screenshot({
          path: path.join(outputDir, file),
          animations: 'disabled',
          caret: 'hide',
        })
        await page.close()
      }
    },
  )
}

for (const locale of STORE_LISTING_LOCALES) {
  await captureLocale(locale)
}
