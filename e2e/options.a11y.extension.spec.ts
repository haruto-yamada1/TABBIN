import type { Page } from '@playwright/test'

import {
  DARK_VIVID_COLORS,
  HIGH_CONTRAST_COLORS,
} from '@/constants/colorPresets'
import { createExamplePersistenceFixture } from '@/test/fixtures/persistenceBrowserFixtures'

import { assertNoAxeViolations } from './helpers/axe'
import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  readStorage,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'

const now = Date.now()

type StoredUserSettings = {
  userSettings?: {
    colors?: Record<string, string>
  }
}

const readStoredColors = async (
  serviceWorker: Parameters<typeof readStorage>[0],
) => {
  const stored = await readStorage<StoredUserSettings>(serviceWorker, [
    'userSettings',
  ])
  return stored.userSettings?.colors
}

const readStoredTheme = async (
  serviceWorker: Parameters<typeof readStorage>[0],
) => {
  const stored = await readStorage<Record<string, unknown>>(serviceWorker, [
    'tab-manager-theme',
  ])
  return stored['tab-manager-theme']
}

const waitForColorTransitions = async (page: Page) => {
  await expect
    .poll(async () =>
      page.evaluate(() =>
        document
          .getAnimations()
          .every(
            (animation) =>
              !(animation instanceof CSSTransition) ||
              animation.playState !== 'running',
          ),
      ),
    )
    .toBe(true)
}

/**
 * options 画面の axe accessibility smoke test。
 *
 * 検査内容:
 * - 設定画面が表示された状態で
 *   WCAG 2.0/2.1 A・AA の violation が 0 件であることを確認する。
 *
 * 補足:
 * - カラーピッカーなどのカスタムコントロールは
 *   今後の拡張で個別にキーボード操作を確認する。
 */
test.describe('options accessibility', () => {
  test('設定画面で axe violation がない', async ({
    extensionId,
    page,
    serviceWorker,
  }) => {
    await seedSavedTabsFixture(serviceWorker, {
      persistence: createExamplePersistenceFixture(now),
      storage: createBaseSeed({
        userSettings: {
          ...defaultUserSettings,
          clickBehavior: 'saveCurrentTab',
        },
      }),
    })

    await page.goto(getExtensionUrl(extensionId, 'app.html#/options'))

    // ページ内容が描画完了したことを確認してから検査する
    await expect(page.getByRole('button', { name: /export/i })).toBeVisible()

    await assertNoAxeViolations(page, 'options')
  })

  for (const initialTheme of ['light', 'dark'] as const) {
    test(`配色プリセットを${initialTheme}テーマから適用し保存と復帰ができる`, async ({
      extensionId,
      page,
      serviceWorker,
    }) => {
      await seedSavedTabsFixture(serviceWorker, {
        persistence: createExamplePersistenceFixture(now),
        storage: createBaseSeed({
          'tab-manager-theme': initialTheme,
          userSettings: { ...defaultUserSettings },
        }),
      })

      await page.goto(getExtensionUrl(extensionId, 'app.html#/options'))
      await expect(page.getByRole('button', { name: /export/i })).toBeVisible()
      await expect
        .poll(async () =>
          page.evaluate(
            (theme) => document.documentElement.classList.contains(theme),
            initialTheme,
          ),
        )
        .toBe(true)
      await waitForColorTransitions(page)
      await assertNoAxeViolations(page, `options-${initialTheme}`)

      const standardButton = page.getByRole('button', { name: 'Standard' })
      const vividButton = page.getByRole('button', { name: 'Dark vivid' })
      const highContrastButton = page.getByRole('button', {
        name: 'High contrast',
      })
      const details = page
        .locator('details')
        .filter({ hasText: 'Advanced settings' })

      await expect(standardButton).toHaveAttribute('aria-pressed', 'true')
      await expect(details).not.toHaveAttribute('open', /.*/)
      await expect(page.getByTestId('color-picker-background')).toBeHidden()

      await vividButton.click()
      await expect(vividButton).toHaveAttribute('aria-pressed', 'true')
      await expect(standardButton).toHaveAttribute('aria-pressed', 'false')
      await expect(highContrastButton).toHaveAttribute('aria-pressed', 'false')
      await expect
        .poll(async () => readStoredColors(serviceWorker))
        .toEqual(DARK_VIVID_COLORS)
      await expect.poll(async () => readStoredTheme(serviceWorker)).toBe('user')
      await expect
        .poll(async () =>
          page.evaluate(() =>
            document.documentElement.style.getPropertyValue('--background'),
          ),
        )
        .toBe(DARK_VIVID_COLORS.background)
      await waitForColorTransitions(page)
      await assertNoAxeViolations(page, `options-${initialTheme}-dark-vivid`)

      await highContrastButton.click()
      await expect(highContrastButton).toHaveAttribute('aria-pressed', 'true')
      await expect(vividButton).toHaveAttribute('aria-pressed', 'false')
      await expect
        .poll(async () => readStoredColors(serviceWorker))
        .toEqual(HIGH_CONTRAST_COLORS)
      await expect.poll(async () => readStoredTheme(serviceWorker)).toBe('user')
      await expect
        .poll(async () =>
          page.evaluate(() =>
            document.documentElement.style.getPropertyValue('--primary'),
          ),
        )
        .toBe(HIGH_CONTRAST_COLORS.primary)
      await waitForColorTransitions(page)
      await assertNoAxeViolations(page, `options-${initialTheme}-high-contrast`)

      await page.reload()
      await expect(page.getByRole('button', { name: /export/i })).toBeVisible()
      await expect(highContrastButton).toHaveAttribute('aria-pressed', 'true')
      await expect(details).not.toHaveAttribute('open', /.*/)
      await expect
        .poll(async () =>
          page.evaluate(() =>
            document.documentElement.style.getPropertyValue('--primary'),
          ),
        )
        .toBe(HIGH_CONTRAST_COLORS.primary)
      await expect
        .poll(async () => readStoredColors(serviceWorker))
        .toEqual(HIGH_CONTRAST_COLORS)

      await details.locator('summary').click()
      await expect(details).toHaveAttribute('open', '')
      await expect(page.getByTestId('color-picker-background')).toBeVisible()
      await expect(
        page.getByLabel('Background color picker', { exact: true }),
      ).toBeVisible()

      const backgroundHex = page.getByRole('textbox', {
        name: 'Background hex color code',
        exact: true,
      })
      await expect(backgroundHex).toBeVisible()
      await waitForColorTransitions(page)
      await assertNoAxeViolations(page, `options-${initialTheme}-details`)
      await backgroundHex.fill('#101010')
      await expect
        .poll(async () => readStoredColors(serviceWorker))
        .toMatchObject({ background: '#101010' })
      await expect
        .poll(async () =>
          page.evaluate(() =>
            document.documentElement.style.getPropertyValue('--background'),
          ),
        )
        .toBe('#101010')
      await expect(standardButton).toHaveAttribute('aria-pressed', 'false')
      await expect(vividButton).toHaveAttribute('aria-pressed', 'false')
      await expect(highContrastButton).toHaveAttribute('aria-pressed', 'false')

      await standardButton.click()
      await expect(standardButton).toHaveAttribute('aria-pressed', 'true')
      await expect.poll(async () => readStoredColors(serviceWorker)).toEqual({})
      await expect
        .poll(async () => readStoredTheme(serviceWorker))
        .toBe('system')
      await expect
        .poll(async () =>
          page.evaluate(() =>
            document.documentElement.style.getPropertyValue('--background'),
          ),
        )
        .toBe('')
      await waitForColorTransitions(page)
      await assertNoAxeViolations(page, `options-${initialTheme}-standard`)

      await page.reload()
      await expect(page.getByRole('button', { name: /export/i })).toBeVisible()
      await expect(standardButton).toHaveAttribute('aria-pressed', 'true')
      await expect(details).not.toHaveAttribute('open', /.*/)
    })
  }
})
