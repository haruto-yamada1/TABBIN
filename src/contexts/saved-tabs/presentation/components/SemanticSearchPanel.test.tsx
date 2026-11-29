// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SemanticIndexState } from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'
import { I18nContext } from '@/features/i18n/context/I18nContext'
import type { I18nContextValue } from '@/features/i18n/context/I18nContext'
import { getMessage } from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'

import { SemanticSearchPanel } from './SemanticSearchPanel'

afterEach(cleanup)

const idleIndex: SemanticIndexState = {
  settings: { enabled: false, model: 'embeddinggemma:300m' },
  generation: '0',
  identity: null,
  dimensions: null,
  phase: 'idle',
  indexed: 0,
  total: 0,
  bytes: 0,
}

const readyIndex: SemanticIndexState = {
  ...idleIndex,
  settings: { ...idleIndex.settings, enabled: true },
  identity: 'local-model',
  dimensions: 768,
  phase: 'ready',
  indexed: 8,
  total: 8,
  bytes: 24_576,
}

const localize = (language: AppLanguage): I18nContextValue => ({
  language,
  languageSetting: language,
  setLanguageSetting: async () => {},
  t: (key, fallback, values) => getMessage(language, key, fallback, values),
})

const i18n = { en: localize('en'), ja: localize('ja') }

const renderPanel = (
  overrides: Partial<ComponentProps<typeof SemanticSearchPanel>> = {},
  language: AppLanguage = 'en',
) => {
  const props = {
    state: idleIndex,
    mode: 'ordinary',
    query: '',
    pending: null,
    error: null,
    results: null,
    scopeOptions: [{ id: 'reading', label: 'Reading' }],
    scopeId: '',
    favoritesOnly: false,
    onConfigure: vi.fn(),
    onModeChange: vi.fn(),
    onBuild: vi.fn(),
    onStop: vi.fn(),
    onClear: vi.fn(),
    onSearch: vi.fn(),
    onOpen: vi.fn(),
    onScopeChange: vi.fn(),
    onFavoritesChange: vi.fn(),
    ...overrides,
  } satisfies ComponentProps<typeof SemanticSearchPanel>
  render(
    <I18nContext.Provider value={i18n[language]}>
      <SemanticSearchPanel {...props} />
    </I18nContext.Provider>,
  )
  return props
}

describe('saved tabs semantic search panel', () => {
  it('starts opted out and discloses what gets sent before enabling', async () => {
    const user = userEvent.setup()
    const props = renderPanel()
    const toggle = screen.getByRole('switch', {
      name: 'Enable semantic search',
    })
    expect(toggle).not.toBeChecked()
    const privacy = getMessage('en', 'savedTabs.semanticSearch.privacy')
    expect(privacy).toMatch(
      /titles, URL paths and domains.*Ollama on this device/,
    )
    expect(toggle).toHaveAccessibleDescription(privacy)
    expect(screen.queryByRole('button', { name: 'Build index' })).toBeNull()
    await user.tab()
    expect(toggle).toHaveFocus()
    await user.keyboard(' ')
    expect(props.onConfigure).toHaveBeenCalledWith(true, 'embeddinggemma:300m')
    expect(props.onBuild).not.toHaveBeenCalled()
    expect(props.onSearch).not.toHaveBeenCalled()
  })

  it('allows explicitly choosing the model, building and changing search mode', async () => {
    const user = userEvent.setup()
    const props = renderPanel({
      state: { ...idleIndex, settings: readyIndex.settings },
    })
    const standard = screen.getByRole('button', { name: 'Standard search' })
    expect(standard).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.queryByRole('button', { name: 'Run semantic search' }),
    ).toBeNull()
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Embedding model' }),
      'qwen3-embedding:0.6b',
    )
    expect(props.onConfigure).toHaveBeenCalledWith(true, 'qwen3-embedding:0.6b')
    await user.click(screen.getByRole('button', { name: 'Build index' }))
    expect(props.onBuild).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Semantic search' }))
    expect(props.onModeChange).toHaveBeenCalledWith('semantic')
  })

  it('searches only on explicit activation and forwards the filters', async () => {
    const user = userEvent.setup()
    const props = renderPanel({
      state: readyIndex,
      mode: 'semantic',
      query: '以前見た記事',
      scopeId: 'reading',
      favoritesOnly: true,
    })
    expect(props.onSearch).not.toHaveBeenCalled()
    const scope = screen.getByRole('combobox', { name: 'Category' })
    expect(scope).toHaveValue('reading')
    await user.selectOptions(scope, '')
    expect(props.onScopeChange).toHaveBeenCalledWith('')
    const favorites = screen.getByRole('checkbox', { name: 'Favorites only' })
    expect(favorites).toBeChecked()
    await user.click(favorites)
    expect(props.onFavoritesChange).toHaveBeenCalledWith(false)
    expect(props.onSearch).not.toHaveBeenCalled()
    const search = screen.getByRole('button', { name: 'Run semantic search' })
    search.focus()
    await user.keyboard('{Enter}')
    expect(props.onSearch).toHaveBeenCalledOnce()
  })

  it('shows build progress and actual size and can stop or delete the index', async () => {
    const user = userEvent.setup()
    const props = renderPanel({
      state: { ...readyIndex, phase: 'building', indexed: 3, bytes: 9_216 },
    })
    const progress = screen.getByRole('progressbar', { name: 'Index progress' })
    expect(progress).toHaveAttribute('max', '8')
    expect(progress).toHaveAttribute('value', '3')
    expect(screen.getByRole('status')).toHaveTextContent('Indexing 3 of 8')
    expect(screen.getByRole('status')).toHaveTextContent('9,216 bytes')
    await user.click(screen.getByRole('button', { name: 'Stop indexing' }))
    expect(props.onStop).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Delete index' }))
    expect(props.onClear).toHaveBeenCalledOnce()
  })

  it('explains unavailable Ollama and offers the selected model setup', async () => {
    const user = userEvent.setup()
    renderPanel({
      state: readyIndex,
      mode: 'semantic',
      query: 'saved tabs',
      error: 'unavailable',
    })
    expect(screen.getByRole('alert').textContent).toMatch(
      /Ollama.*unavailable.*Standard search/,
    )
    await user.click(screen.getByText('Ollama setup'))
    expect(screen.getByText('ollama pull embeddinggemma:300m')).toBeVisible()
    expect(screen.queryByRole('list', { name: 'Semantic results' })).toBeNull()
  })

  it('exposes ranked results and opens the selected ID with the keyboard', async () => {
    const user = userEvent.setup()
    const props = renderPanel({
      state: readyIndex,
      mode: 'semantic',
      query: 'saved tabs',
      results: [
        { id: 'first', title: 'Saved article', url: 'https://first.example/a' },
        { id: 'second', title: '', url: 'https://second.example/b' },
      ],
    })
    const list = screen.getByRole('list', { name: 'Semantic results' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Saved article')
    const second = within(list).getByRole('button', {
      name: 'https://second.example/b',
    })
    second.focus()
    await user.keyboard('{Enter}')
    expect(props.onOpen).toHaveBeenCalledExactlyOnceWith('second')
  })

  it('renders Japanese status and the pending-search instruction', () => {
    renderPanel(
      {
        state: readyIndex,
        mode: 'semantic',
        query: '保存した記事',
        pending: 'search',
      },
      'ja',
    )
    expect(
      screen.getByRole('button', { name: '意味検索を実行' }),
    ).toBeDisabled()
    expect(screen.getByText('Ollama で検索しています…')).toBeVisible()
    expect(screen.getByText(/インデックス.*24,576.*バイト/)).toBeVisible()
  })
})
