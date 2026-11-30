import { createServer } from 'node:http'

import type { BrowserContext } from '@playwright/test'
import { z } from 'zod'

import {
  createCustomCollectionFixture,
  createDomainCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

import {
  createBaseSeed,
  defaultUserSettings,
  expect,
  getExtensionUrl,
  readPersistenceV2SavedTabsSnapshot,
  seedSavedTabsFixture,
  test,
} from './helpers/extension'

const ollamaOrigin = 'http://127.0.0.1:11434'
const embeddingModel = 'embeddinggemma:300m'
const modelDigest =
  '85462619ee721b466c5927d109d4cb765861907d5417b9109caebc4e614679f1'
const modelReference = `sha256:${modelDigest}`
const modelDimensions = 768
const articleTitle = 'Local-first notebook'
const researchCategory = 'Reading'
const ambiguousQuery = 'Keep writing while offline'
const privateNote = 'fixture-membership-note'
const domainEntryPoint = 'app.html#/saved-tabs?mode=domain'

const getArticleUrl = (origin: string) =>
  `${origin}/notes?mode=fixture-query-param#fixture-fragment`

const createSavedTabsSeed = (
  language: 'ja' | 'en',
  articleOrigin = 'https://semantic-search.example.test',
) => {
  const savedAt = Date.parse('2026-11-29T00:00:00Z')
  const articleDomain = new URL(articleOrigin).hostname
  const research = 'research'
  const travel = 'travel'
  return {
    storage: createBaseSeed({
      userSettings: {
        ...defaultUserSettings,
        language,
        ollamaBaseUrl: ollamaOrigin,
        removeTabAfterOpen: false,
      },
    }),
    persistence: {
      urls: [
        {
          ...createUrlFixture(
            'notes',
            getArticleUrl(articleOrigin),
            articleTitle,
            savedAt,
          ),
          isFavorite: true,
        },
        createUrlFixture(
          'draft',
          `${articleOrigin}/drafts`,
          'Unsorted drafts',
          savedAt,
        ),
        {
          ...createUrlFixture(
            'sky',
            `${articleOrigin}/sky`,
            'Dark sky map',
            savedAt,
          ),
          isFavorite: true,
        },
      ],
      categories: [
        {
          id: research,
          collectionId: 'domain',
          createdAt: savedAt,
          keywords: [],
          name: researchCategory,
          sortOrder: 0,
          updatedAt: savedAt,
        },
        {
          id: travel,
          collectionId: 'domain',
          createdAt: savedAt,
          keywords: [],
          name: 'Trips',
          sortOrder: 1,
          updatedAt: savedAt,
        },
      ],
      groups: [],
      collections: [
        createDomainCollectionFixture('domain', articleDomain, savedAt),
        createCustomCollectionFixture('project', 'Shared reading', savedAt),
      ],
      memberships: [
        {
          ...createMembershipFixture('domain', 'notes', savedAt),
          categoryId: research,
          notes: privateNote,
        },
        {
          ...createMembershipFixture('domain', 'draft', savedAt, 1),
          categoryId: research,
        },
        {
          ...createMembershipFixture('domain', 'sky', savedAt, 2),
          categoryId: travel,
        },
        createMembershipFixture('project', 'notes', savedAt),
      ],
    },
  }
}

const identityRequest = z.object({ model: z.literal(modelReference) })
const embedRequest = identityRequest.extend({
  input: z.array(z.string()).nonempty(),
  truncate: z.literal(false),
})

const mockLocalOllama = async (context: BrowserContext) => {
  const calls: string[] = []
  const embedded: string[] = []
  let available = true
  await context.route(`${ollamaOrigin}/api/**`, async (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    calls.push(`${request.method()} ${request.url()}`)
    if (!available) {
      await route.abort('connectionrefused')
      return
    }
    if (pathname === '/api/tags') {
      expect(request.method()).toBe('GET')
      await route.fulfill({
        json: {
          models: [
            { name: embeddingModel, digest: modelDigest, size: 621_777_537 },
          ],
        },
      })
      return
    }
    expect(request.method()).toBe('POST')
    const body: unknown = request.postDataJSON()
    if (pathname === '/api/show') {
      identityRequest.parse(body)
      await route.fulfill({
        json: {
          capabilities: ['embedding'],
          model_info: { 'gemma3.embedding_length': modelDimensions },
        },
      })
      return
    }
    expect(pathname).toBe('/api/embed')
    const { input } = embedRequest.parse(body)
    embedded.push(...input)
    await route.fulfill({
      json: {
        model: modelReference,
        embeddings: input.map((text) => {
          const aboutNotebook =
            text.includes(articleTitle) || text.includes(ambiguousQuery)
          return Array.from({ length: modelDimensions }, (_, index) =>
            Number(index === (aboutNotebook ? 0 : 1)),
          )
        }),
      },
    })
  })

  const disconnect = () => {
    available = false
  }
  return { calls, embedded, disconnect }
}

const navigationTest = test.extend<{ articleOrigin: string }>({
  articleOrigin: async ({ extensionContext }, runFixture) => {
    void extensionContext
    const server = createServer((_request, response) => {
      response.setHeader('Content-Type', 'text/html')
      response.end('<!doctype html><title>Opened semantic result</title>')
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    try {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error(
          'Semantic search navigation fixture did not bind a port',
        )
      }
      await runFixture(`http://127.0.0.1:${address.port}`)
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
        server.closeAllConnections()
      })
    }
  },
})

navigationTest(
  'semantic search opts in, restores a ranked result and falls back to standard search',
  async (
    { articleOrigin, extensionContext, extensionId, page, serviceWorker },
    testInfo,
  ) => {
    await seedSavedTabsFixture(
      serviceWorker,
      createSavedTabsSeed('en', articleOrigin),
    )
    const articleDomain = new URL(articleOrigin).hostname
    const before = await readPersistenceV2SavedTabsSnapshot(serviceWorker)
    const ollama = await mockLocalOllama(extensionContext)
    await page.addInitScript(() => {
      const open = indexedDB.open.bind(indexedDB)
      indexedDB.open = (name, version) => {
        if (name === 'tabbin-semantic-search') {
          performance.mark('tabbin-semantic-index-open')
        }
        return open(name, version)
      }
    })
    const indexOpens = async () =>
      page.evaluate(
        () => performance.getEntriesByName('tabbin-semantic-index-open').length,
      )

    await page.setViewportSize({ width: 500, height: 880 })
    await page.goto(getExtensionUrl(extensionId, domainEntryPoint))

    const disclosure = page.getByRole('button', {
      name: 'Semantic search settings',
    })
    const enable = page.getByRole('switch', { name: 'Enable semantic search' })
    const search = page.getByRole('textbox', { name: 'Search', exact: true })
    const savedLink = page.getByRole('link', {
      name: articleTitle,
      exact: true,
    })
    const standardMode = page.getByRole('button', { name: 'Standard search' })
    const semanticMode = page.getByRole('button', {
      name: 'Semantic search',
      exact: true,
    })
    const run = page.getByRole('button', { name: 'Run semantic search' })
    const results = page.getByRole('list', { name: 'Semantic results' })

    await search.fill(articleTitle)
    await expect(savedLink).toBeVisible()
    expect(await indexOpens()).toBe(0)
    await expect(enable).toHaveCount(0)
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    expect(ollama.calls).toEqual([])
    await disclosure.click()
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    await expect(enable).not.toBeChecked()
    await enable.press('Space')
    await expect(enable).toBeChecked()
    await expect(standardMode).toHaveAttribute('aria-pressed', 'true')
    expect(ollama.calls).toEqual([])
    await page.getByRole('button', { name: 'Build index' }).click()
    await expect(page.getByText(/Indexed 3 of 3.*Index uses/)).toBeVisible()
    expect(ollama.embedded).toHaveLength(3)
    const transmittedDocuments = ollama.embedded.join('\n')
    expect(transmittedDocuments).toContain(`${articleOrigin}/notes`)
    expect(transmittedDocuments).not.toContain('fixture-query-param')
    expect(transmittedDocuments).not.toContain('fixture-fragment')
    expect(transmittedDocuments).not.toContain(privateNote)

    await page.reload()
    await expect(savedLink).toBeVisible()
    expect(await indexOpens()).toBe(0)
    await disclosure.click()
    await expect(enable).toBeChecked()
    await expect(standardMode).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText(/Indexed 3 of 3.*Index uses/)).toBeVisible()
    await semanticMode.press('Enter')
    await search.fill(ambiguousQuery)
    await expect(savedLink).toHaveCount(0)
    expect(ollama.embedded).toHaveLength(3)
    await run.press('Enter')
    const result = results.getByRole('button', { name: /Local-first notebook/ })
    await expect(results.getByRole('listitem').first()).toContainText(
      articleTitle,
    )
    await expect(results.getByRole('listitem')).toHaveCount(3)
    expect(ollama.embedded.at(-1)).toContain(ambiguousQuery)

    await page
      .getByRole('combobox', { name: 'Category' })
      .selectOption({ label: `${articleDomain} / ${researchCategory}` })
    await expect(results).toHaveCount(0)
    await run.press('Enter')
    await expect(results.getByRole('listitem')).toHaveCount(2)
    await page.getByRole('checkbox', { name: 'Favorites only' }).check()
    await run.press('Enter')
    await expect(results.getByRole('listitem')).toHaveCount(1)
    await expect(result).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath('semantic-search.png'),
      fullPage: true,
    })

    const openedPromise = extensionContext.waitForEvent('page')
    await result.press('Enter')
    const opened = await openedPromise
    await expect(opened).toHaveURL(getArticleUrl(articleOrigin))
    await expect(opened).toHaveTitle('Opened semantic result')
    await opened.close()

    await page.getByRole('combobox', { name: 'Switch view mode' }).click()
    await page.getByRole('option', { name: 'Custom mode', exact: true }).click()
    await semanticMode.click()
    await expect(search).toHaveValue(ambiguousQuery)
    await run.press('Enter')
    await expect(results.getByRole('listitem')).toHaveCount(1)
    await expect(result).toBeVisible()

    ollama.disconnect()
    await search.fill(articleTitle)
    await run.press('Enter')
    await expect(page.getByRole('alert')).toContainText(
      'Ollama or the selected model is unavailable.',
    )
    await expect(results).toHaveCount(0)
    await expect(savedLink).toBeVisible()
    expect(new Set(ollama.calls)).toEqual(
      new Set([
        `GET ${ollamaOrigin}/api/tags`,
        `POST ${ollamaOrigin}/api/show`,
        `POST ${ollamaOrigin}/api/embed`,
      ]),
    )

    await disclosure.click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(savedLink).toBeVisible()
    await disclosure.click()
    await expect(enable).toBeChecked()
    await page.getByRole('button', { name: 'Delete index' }).click()
    await expect(page.getByText(/Index uses 0 bytes/)).toBeVisible()
    await page.reload()
    await expect(savedLink).toBeVisible()
    expect(await indexOpens()).toBe(0)
    await disclosure.click()
    await expect(enable).toBeChecked()
    await expect(page.getByText(/Index uses 0 bytes/)).toBeVisible()
    await expect(savedLink).toBeVisible()
    expect(await readPersistenceV2SavedTabsSnapshot(serviceWorker)).toEqual(
      before,
    )
  },
)

test('semantic search controls fit a narrow Japanese dark view and retain visible keyboard focus in forced colors', async ({
  extensionId,
  page,
  serviceWorker,
}, testInfo) => {
  await seedSavedTabsFixture(serviceWorker, createSavedTabsSeed('ja'))
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(getExtensionUrl(extensionId, domainEntryPoint))
  await expect(page.locator('html')).toHaveClass(/\bdark\b/)
  await page.getByRole('button', { name: '意味検索の設定' }).press('Enter')
  await page
    .getByRole('switch', { name: '意味検索を有効にする' })
    .press('Space')
  const standardMode = page.getByRole('button', { name: '通常検索' })
  const semanticMode = page.getByRole('button', {
    name: '意味検索',
    exact: true,
  })
  await expect(standardMode).toHaveAttribute('aria-pressed', 'true')
  await page.emulateMedia({ forcedColors: 'active' })
  await standardMode.focus()
  await page.keyboard.press('Tab')
  await expect(semanticMode).toBeFocused()
  expect(
    await semanticMode.evaluate(
      (button) => getComputedStyle(button).outlineStyle,
    ),
  ).toBe('solid')
  await page.keyboard.press('Enter')
  await expect(semanticMode).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('combobox', { name: 'カテゴリ' })).toBeVisible()
  await page.getByText('Ollama の設定手順', { exact: true }).click()
  await expect(page.getByText(/動作確認済みの Ollama 0.40.15/)).toBeVisible()
  await page.getByText('Ollama の設定手順', { exact: true }).click()
  const panel = page.getByRole('region', { name: '意味検索' })
  expect(
    await panel.evaluate(
      (element) =>
        element.scrollWidth <= element.clientWidth &&
        element.getBoundingClientRect().right <=
          document.documentElement.clientWidth,
    ),
  ).toBe(true)
  await page.emulateMedia({ forcedColors: 'none' })
  await page.setViewportSize({ width: 360, height: 920 })
  await page.screenshot({
    animations: 'disabled',
    path: testInfo.outputPath('semantic-search-ja-dark.png'),
    fullPage: true,
  })
})
