import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import type { GetSavedTabsPageDataQuery } from '@/contexts/saved-tabs/application/queries/GetSavedTabsPageDataQuery'
import type { SemanticSearchService } from '@/contexts/saved-tabs/application/services/SemanticSearchService'
import { I18nContext } from '@/features/i18n/context/I18nContext'
import type { I18nContextValue } from '@/features/i18n/context/I18nContext'
import { getMessage } from '@/features/i18n/lib/language'

import { SavedTabsSearchView } from './SavedTabsSearchView'

vi.mock('@/contexts/saved-tabs/presentation/components/Header', () => ({
  Header: ({ searchActions }: { searchActions?: React.ReactNode }) => (
    <div>
      <input aria-label='Ordinary search' />
      {searchActions}
    </div>
  ),
}))

const i18n: I18nContextValue = {
  language: 'en',
  languageSetting: 'en',
  setLanguageSetting: async () => {},
  t: (key, fallback, values) => getMessage('en', key, fallback, values),
}

afterEach(cleanup)

describe('SavedTabsSearchView', () => {
  it('loads only on disclosure and keeps standard search available after an initial read failure', async () => {
    const service = {
      load: vi
        .fn<SemanticSearchService['load']>()
        .mockRejectedValueOnce(new Error('Cannot open the index'))
        .mockResolvedValue({
          state: {
            settings: { enabled: false, model: 'embeddinggemma:300m' },
            generation: 'initial',
            identity: null,
            dimensions: null,
            phase: 'idle',
            indexed: 0,
            total: 0,
            bytes: 0,
          },
          options: [],
        }),
      subscribe: vi.fn(() => unsubscribe),
      readState: vi.fn<SemanticSearchService['readState']>(),
      configure: vi.fn<SemanticSearchService['configure']>(),
      stop: vi.fn<SemanticSearchService['stop']>(),
      clear: vi.fn<SemanticSearchService['clear']>(),
      build: vi.fn<SemanticSearchService['build']>(),
      search: vi.fn<SemanticSearchService['search']>(),
    } satisfies SemanticSearchService
    const unsubscribe = vi.fn()
    const user = userEvent.setup()
    render(
      <I18nContext.Provider value={i18n}>
        <TooltipProvider delayDuration={0}>
          <SavedTabsSearchView
            semanticSearch={service}
            includeParentCategories
            sourceCategories={sourceCategories}
            onOpenSavedTab={onOpenSavedTab}
            tabGroups={tabGroups}
            currentMode='domain'
            onModeChange={onModeChange}
            searchQuery=''
            onSearchChange={onSearchChange}
            getSavedTabsPageDataQuery={getPage}
          >
            <p>Ordinary results</p>
          </SavedTabsSearchView>
        </TooltipProvider>
      </I18nContext.Provider>,
    )
    const search = screen.getByRole('textbox', { name: 'Ordinary search' })
    const standard = screen.getByText('Ordinary results')
    expect(service.load).not.toHaveBeenCalled()
    expect(service.subscribe).not.toHaveBeenCalled()
    expect(standard).toBeVisible()
    const disclosure = screen.getByRole('button', {
      name: 'Semantic search settings',
    })
    expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    await user.click(disclosure)
    expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load the semantic search index.',
    )
    expect(screen.getByText('Ordinary results')).toBe(standard)
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(
      await screen.findByRole('switch', { name: 'Enable semantic search' }),
    ).not.toBeChecked()
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(disclosure)
    expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    expect(unsubscribe).toHaveBeenCalled()
    expect(screen.getByText('Ordinary results')).toBe(standard)
    expect(screen.getByRole('textbox', { name: 'Ordinary search' })).toBe(
      search,
    )
  })

  it('shows the semantic search settings description on hover', async () => {
    const user = userEvent.setup()
    const service = {
      load: vi.fn<SemanticSearchService['load']>(),
      subscribe: vi.fn(() => unsubscribe),
      readState: vi.fn<SemanticSearchService['readState']>(),
      configure: vi.fn<SemanticSearchService['configure']>(),
      stop: vi.fn<SemanticSearchService['stop']>(),
      clear: vi.fn<SemanticSearchService['clear']>(),
      build: vi.fn<SemanticSearchService['build']>(),
      search: vi.fn<SemanticSearchService['search']>(),
    } satisfies SemanticSearchService
    const unsubscribe = vi.fn()
    render(
      <I18nContext.Provider value={i18n}>
        <TooltipProvider delayDuration={0}>
          <SavedTabsSearchView
            semanticSearch={service}
            includeParentCategories
            sourceCategories={sourceCategories}
            onOpenSavedTab={onOpenSavedTab}
            tabGroups={tabGroups}
            currentMode='domain'
            onModeChange={onModeChange}
            searchQuery=''
            onSearchChange={onSearchChange}
            getSavedTabsPageDataQuery={getPage}
          >
            <p>Ordinary results</p>
          </SavedTabsSearchView>
        </TooltipProvider>
      </I18nContext.Provider>,
    )

    const disclosure = screen.getByRole('button', {
      name: 'Semantic search settings',
    })
    await user.hover(disclosure)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Semantic search settings',
    )
  })
})

const sourceCategories = {}
const tabGroups: ComponentProps<typeof SavedTabsSearchView>['tabGroups'] = []
const onOpenSavedTab = vi.fn<() => Promise<void>>()
const onModeChange = vi.fn<() => void>()
const onSearchChange = vi.fn<() => void>()
const getPage = vi.fn<GetSavedTabsPageDataQuery>()
