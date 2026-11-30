import { assertNoAxeViolations } from './helpers/axe'
import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'

test.beforeEach(async ({ serviceWorker }) => {
  await seedSavedTabsFixture(serviceWorker, {
    storage: createBaseSeed(),
    persistence: {
      groups: [],
      categories: [],
      collections: [],
      urls: [],
      memberships: [],
    },
  })
})

test('Saved Tabs help follows the mode and shortcuts respect focused inputs and dialogs', async ({
  extensionId,
  page,
}, testInfo) => {
  await page.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs?mode=domain'),
  )
  const search = page.getByRole('textbox', { name: 'Search', exact: true })
  await expect(search).toBeVisible()

  const help = page.getByRole('button', {
    name: 'Keyboard shortcuts',
    exact: true,
  })
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await help.click()
  await expect(shortcuts.getByText('Scroll to next domain')).toBeVisible()
  await expect(shortcuts).toHaveCSS('opacity', '1')
  await assertNoAxeViolations(page, 'Saved Tabs keyboard shortcut help')
  await expect(shortcuts.getByText('Scroll to next project')).toHaveCount(0)
  await page.keyboard.press('Alt+Shift+M')
  await expect(page).toHaveURL(/mode=domain/)
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()

  await page.keyboard.press('Alt+Shift+F')
  await expect(search).toBeFocused()
  await page.keyboard.press('Alt+Shift+M')
  await expect(page).toHaveURL(/mode=domain/)

  await page.getByRole('combobox', { name: 'Switch view mode' }).focus()
  await page.keyboard.press('Alt+Shift+M')
  await expect(page).toHaveURL(/mode=custom/)
  await page.keyboard.press('Alt+Shift+K')
  await expect(shortcuts.getByText('Scroll to next project')).toBeVisible()
  await expect(shortcuts.getByText('Scroll to next domain')).toHaveCount(0)
  await expect(shortcuts.getByText('Add project')).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath('custom-shortcuts.png'),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()

  await page.keyboard.press('Alt+Shift+N')
  const newProject = page.getByRole('dialog', { name: 'Add a new project' })
  await expect(newProject.getByRole('textbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Add project', exact: true }),
  ).toBeFocused()
})

test('AI Chat and Options expose their own shortcuts', async ({
  extensionId,
  page,
}) => {
  await page.goto(getExtensionUrl(extensionId, 'app.html#/ai-chat'))
  const historySearch = page.getByRole('searchbox', {
    name: 'Search conversation history',
  })
  await expect(historySearch).toBeVisible()
  await page.keyboard.press('Alt+Shift+H')
  await expect(historySearch).toHaveCount(0)
  await page.keyboard.press('Alt+Shift+H')
  await expect(historySearch).toBeVisible()

  const help = page.getByRole('button', {
    name: 'Keyboard shortcuts',
    exact: true,
  })
  const shortcuts = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await help.click()
  await expect(
    shortcuts.getByText('New conversation', { exact: true }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Options', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Contents' })).toBeVisible()
  await page.keyboard.press('Alt+Shift+J')
  await expect(page.getByRole('navigation', { name: 'Contents' })).toBeFocused()
  await help.click()
  await expect(shortcuts.getByText('Jump to settings contents')).toBeVisible()
  await expect(
    shortcuts.getByText('New conversation', { exact: true }),
  ).toHaveCount(0)
})

test('help stays reachable with the sidebar hidden and updates for the review page in Japanese', async ({
  extensionId,
  page,
  serviceWorker,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 680 })
  await serviceWorker.evaluate(
    async (userSettings) => {
      await chrome.storage.local.set({ userSettings })
    },
    { ...defaultUserSettings, language: 'ja' },
  )
  await page.goto(
    getExtensionUrl(extensionId, 'app.html#/saved-tabs/?review=1'),
  )
  const search = page.getByRole('searchbox')
  await expect(search).toBeEnabled()
  await page.keyboard.press('Alt+Shift+F')
  await expect(search).toBeFocused()
  await page.getByRole('heading', { name: '保存タブの見直し' }).click()

  await page.keyboard.press('Control+B')
  await expect(
    page.getByRole('link', { name: 'オプション', exact: true }),
  ).not.toBeInViewport()
  await page
    .getByRole('button', { name: 'キーボードショートカット', exact: true })
    .click()
  const help = page.getByRole('dialog', {
    name: 'キーボードショートカット',
    exact: true,
  })
  await expect(help.getByText(/保存タブの見直し/)).toBeVisible()
  await expect(help.getByText('下のドメインへ移動')).toHaveCount(0)
  await expect(
    help.getByText('見直し候補を検索', { exact: true }),
  ).toBeVisible()
  await expect(help.getByText('F', { exact: true })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath('review-shortcuts-ja.png'),
    animations: 'disabled',
  })
})
