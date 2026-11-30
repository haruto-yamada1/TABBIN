import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SemanticSearchResultDto } from '@/contexts/saved-tabs/application/dto/SemanticSearchDto'
import type { SemanticIndexState } from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'
import type { SemanticSearchService } from '@/contexts/saved-tabs/application/services/SemanticSearchService'
import { SemanticSearchError } from '@/contexts/saved-tabs/application/services/SemanticSearchService'

import { useSemanticSearch } from './useSemanticSearch'

afterEach(cleanup)

const index: SemanticIndexState = {
  settings: { enabled: true, model: 'embeddinggemma:300m' },
  generation: 'built',
  identity: 'local-model',
  dimensions: 768,
  phase: 'ready',
  indexed: 1,
  total: 1,
  bytes: 3072,
}
const emptyIndex: SemanticIndexState = {
  ...index,
  generation: 'empty',
  identity: null,
  dimensions: null,
  phase: 'idle',
  indexed: 0,
  total: 0,
  bytes: 0,
}
const disabledIndex: SemanticIndexState = {
  ...emptyIndex,
  settings: { ...emptyIndex.settings, enabled: false },
}
const article: SemanticSearchResultDto = {
  id: 'local-first',
  title: 'Local-first notebook',
  url: 'https://example.test/notebook',
}
const scopes = [{ id: 'reading', label: 'Reading' }]

type SearchInput = Parameters<typeof useSemanticSearch>[1]
type LoadResult = Awaited<ReturnType<SemanticSearchService['load']>>
type SearchResult = Awaited<ReturnType<SemanticSearchService['search']>>

const context: SearchInput = {
  viewMode: 'domain',
  query: 'writing without a connection',
  includeParents: true,
  sourceKey: {},
}

const createService = (state = index) => {
  let listener: (() => void) | undefined
  const unsubscribe = vi.fn(() => {
    listener = undefined
  })
  return {
    notify: () => {
      listener?.()
    },
    unsubscribe,
    service: {
      subscribe: vi.fn<SemanticSearchService['subscribe']>((callback) => {
        listener = callback
        return unsubscribe
      }),
      load: vi
        .fn<SemanticSearchService['load']>()
        .mockResolvedValue({ state, options: scopes }),
      readState: vi
        .fn<SemanticSearchService['readState']>()
        .mockResolvedValue(state),
      configure: vi
        .fn<SemanticSearchService['configure']>()
        .mockImplementation(async (settings) => ({ ...emptyIndex, settings })),
      build: vi.fn<SemanticSearchService['build']>().mockResolvedValue(index),
      stop: vi
        .fn<SemanticSearchService['stop']>()
        .mockResolvedValue({ ...index, phase: 'stopped' }),
      clear: vi
        .fn<SemanticSearchService['clear']>()
        .mockResolvedValue(emptyIndex),
      search: vi
        .fn<SemanticSearchService['search']>()
        .mockResolvedValue([article]),
    } satisfies SemanticSearchService,
  }
}

const renderSearch = (
  service: SemanticSearchService | undefined,
  initialProps = context,
) => renderHook((input) => useSemanticSearch(service, input), { initialProps })

describe('useSemanticSearch', () => {
  it('recovers from an initial read failure once the index reloads on focus', async () => {
    const { service } = createService()
    service.load.mockRejectedValueOnce(new Error('Initial read failed'))
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.error).toBe('storage'))
    expect(result.current.state).toBeUndefined()
    expect(result.current.results).toBeNull()
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(result.current.state).toEqual(index)
    expect(result.current.error).toBeNull()
  })

  it('keeps a full-load error until scope options reload successfully', async () => {
    const { service, notify } = createService()
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    service.load.mockRejectedValueOnce(
      new Error('Cannot read category options'),
    )

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(result.current.loadError).toBe('storage')

    await act(async () => {
      notify()
    })
    expect(result.current.loadError).toBe('storage')

    await act(async () => {
      result.current.onRetry()
    })
    expect(result.current.loadError).toBeNull()
    expect(result.current.scopeOptions).toEqual(scopes)
  })

  it('preserves an unrelated search error across a failed and successful reload', async () => {
    const { service } = createService()
    service.search.mockRejectedValueOnce(new SemanticSearchError('unavailable'))
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    act(() => {
      result.current.onModeChange('semantic')
    })
    await act(async () => {
      result.current.onSearch()
    })
    expect(result.current.error).toBe('unavailable')
    service.load.mockRejectedValueOnce(new Error('Temporary read failure'))
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(result.current.error).toBe('unavailable')
    expect(result.current.results).toBeNull()
  })

  it.each(['resolve', 'reject'] as const)(
    'ignores an older search recovery that completes with %s after a successful retry',
    async (settle) => {
      const { service } = createService()
      const recovery = Promise.withResolvers<SemanticIndexState>()
      service.search.mockRejectedValueOnce(
        new SemanticSearchError('unavailable'),
      )
      service.readState.mockReturnValueOnce(recovery.promise)
      const { result } = renderSearch(service)
      await waitFor(() => expect(result.current.state).toEqual(index))
      act(() => {
        result.current.onModeChange('semantic')
      })
      await act(async () => {
        result.current.onSearch()
      })
      expect(result.current.pending).toBeNull()
      expect(result.current.error).toBe('unavailable')
      await act(async () => {
        result.current.onSearch()
      })
      expect(result.current.results).toEqual([article])
      await act(async () => {
        if (settle === 'resolve') {
          recovery.resolve(emptyIndex)
        } else {
          recovery.reject(new Error('Old recovery failed'))
        }
      })
      expect(result.current.state).toEqual(index)
      expect(result.current.error).toBeNull()
      expect(result.current.results).toEqual([article])
    },
  )

  it('does not apply a search state read after a model change', async () => {
    const { service } = createService()
    const recovery = Promise.withResolvers<SemanticIndexState>()
    service.search.mockResolvedValueOnce(null)
    service.readState.mockReturnValueOnce(recovery.promise)
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    act(() => {
      result.current.onModeChange('semantic')
    })
    await act(async () => {
      result.current.onSearch()
    })
    expect(service.readState).toHaveBeenCalledOnce()
    await act(async () => {
      result.current.onConfigure(true, 'qwen3-embedding:0.6b')
    })
    await act(async () => {
      recovery.resolve(index)
    })
    expect(result.current.state).toEqual({
      ...emptyIndex,
      settings: { enabled: true, model: 'qwen3-embedding:0.6b' },
    })
  })

  it('does not apply a stale search read failure after the query context has changed', async () => {
    const { service } = createService()
    const recovery = Promise.withResolvers<SemanticIndexState>()
    service.search.mockRejectedValueOnce(new SemanticSearchError('unavailable'))
    service.readState.mockReturnValueOnce(recovery.promise)
    const { result, rerender } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    act(() => {
      result.current.onModeChange('semantic')
    })
    await act(async () => {
      result.current.onSearch()
    })
    rerender({ ...context, query: 'a different question', sourceKey: {} })
    await act(async () => {
      recovery.reject(new Error('Old recovery failed'))
    })
    expect(result.current.error).not.toBe('storage')
    expect(result.current.results).toBeNull()
  })

  it('leaves ordinary search available when no semantic service is installed', () => {
    const { result } = renderSearch(undefined)
    expect(result.current).toMatchObject({
      state: undefined,
      mode: 'ordinary',
      results: null,
      error: null,
      pending: null,
    })
    act(() => {
      result.current.onBuild()
      result.current.onSearch()
    })
    expect(result.current.results).toBeNull()
  })

  it('loads persisted readiness on mount and refreshes it on window focus without searching', async () => {
    const { service, unsubscribe } = createService()
    const { result, unmount } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    expect(result.current.mode).toBe('ordinary')
    const stopped = { ...index, phase: 'stopped' } as const
    service.load.mockResolvedValue({ state: stopped, options: scopes })
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(result.current.state).toEqual(stopped)
    expect(service.load).toHaveBeenLastCalledWith('domain', true)
    expect(service.search).not.toHaveBeenCalled()
    unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('persists explicit opt-in and model choice, then returns to ordinary mode on opt-out', async () => {
    const { service } = createService(disabledIndex)
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(disabledIndex))
    const enabling = Promise.withResolvers<SemanticIndexState>()
    const enabled = {
      ...emptyIndex,
      settings: { enabled: true, model: 'qwen3-embedding:0.6b' },
    } as const
    service.configure.mockReturnValueOnce(enabling.promise)
    act(() => {
      result.current.onConfigure(true, enabled.settings.model)
    })
    expect(result.current.pending).toBe('configure')
    expect(service.configure).toHaveBeenCalledWith(enabled.settings)
    service.load.mockResolvedValue({ state: enabled, options: scopes })
    await act(async () => {
      enabling.resolve(enabled)
    })
    expect(result.current.state).toEqual(enabled)
    expect(result.current.pending).toBeNull()
    expect(result.current.mode).toBe('ordinary')
    expect(service.build).not.toHaveBeenCalled()
    expect(service.search).not.toHaveBeenCalled()
    act(() => {
      result.current.onModeChange('semantic')
    })
    service.load.mockResolvedValue({ state: disabledIndex, options: [] })
    await act(async () => {
      result.current.onConfigure(false, enabled.settings.model)
    })
    expect(service.configure).toHaveBeenLastCalledWith({
      enabled: false,
      model: enabled.settings.model,
    })
    expect(result.current.mode).toBe('ordinary')
    expect(result.current.results).toBeNull()
  })

  it('shows index progress, ignores a repeat build, and aborts the pending build when stopped', async () => {
    const { service } = createService(emptyIndex)
    const building = Promise.withResolvers<SemanticIndexState>()
    const progress: SemanticIndexState = { ...index, phase: 'building' }
    const stopped: SemanticIndexState = { ...progress, phase: 'stopped' }
    service.build.mockImplementation(async (_signal, report) => {
      report(progress)
      return building.promise
    })
    service.readState.mockResolvedValue(stopped)
    service.stop.mockResolvedValue(stopped)
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(emptyIndex))
    act(() => {
      result.current.onBuild()
      result.current.onBuild()
    })
    expect(service.build).toHaveBeenCalledOnce()
    expect(result.current.state).toEqual(progress)
    const signal = service.build.mock.calls[0]?.[0]
    expect(signal?.aborted).toBe(false)
    await act(async () => {
      result.current.onStop()
      building.reject(new DOMException('Stopped', 'AbortError'))
    })
    expect(signal?.aborted).toBe(true)
    expect(service.stop).toHaveBeenCalledOnce()
    expect(result.current.state).toEqual(stopped)
    expect(result.current.error).toBeNull()
  })

  it('keeps ranked results tied to the submitted query, view and filters', async () => {
    const { service } = createService()
    const { result, rerender } = renderSearch(service)
    await waitFor(() => expect(result.current.scopeOptions).toEqual(scopes))
    act(() => {
      result.current.onModeChange('semantic')
      result.current.onScopeChange('reading')
      result.current.onFavoritesChange(true)
    })
    const priorSearch = Promise.withResolvers<SearchResult>()
    service.search.mockReturnValueOnce(priorSearch.promise)
    act(() => {
      result.current.onSearch()
    })
    expect(service.search).toHaveBeenCalledWith(
      context.query,
      {
        mode: 'domain',
        scopeId: 'reading',
        favoritesOnly: true,
        includeParentCategories: true,
      },
      expect.any(AbortSignal),
    )
    expect(result.current.pending).toBe('search')
    const signal = service.search.mock.calls[0]?.[2]
    rerender({ ...context, viewMode: 'custom', query: 'the notebook page' })
    await act(async () => {
      priorSearch.resolve([article])
    })
    expect(signal?.aborted).toBe(true)
    expect(result.current.results).toBeNull()
    expect(result.current.scopeId).toBe('')
    expect(result.current.pending).toBeNull()
    await act(async () => {
      result.current.onSearch()
    })
    expect(service.search).toHaveBeenLastCalledWith(
      'the notebook page',
      {
        mode: 'custom',
        scopeId: '',
        favoritesOnly: true,
        includeParentCategories: true,
      },
      expect.any(AbortSignal),
    )
    expect(result.current.results).toEqual([article])
    act(() => {
      result.current.onModeChange('ordinary')
    })
    expect(result.current.results).toBeNull()
  })

  it('exposes an Ollama failure for ordinary fallback and distinguishes an empty retry result', async () => {
    const { service } = createService()
    service.search
      .mockRejectedValueOnce(new SemanticSearchError('unavailable'))
      .mockResolvedValueOnce([])
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    act(() => {
      result.current.onModeChange('semantic')
    })
    await act(async () => {
      result.current.onSearch()
    })
    expect(result.current.error).toBe('unavailable')
    expect(result.current.results).toBeNull()
    expect(result.current.pending).toBeNull()
    await act(async () => {
      result.current.onSearch()
    })
    expect(result.current.results).toEqual([])
    expect(result.current.error).toBeNull()
  })

  it('aborts a query on deletion without clearing the pending deletion state', async () => {
    const { service } = createService()
    const searching = Promise.withResolvers<SearchResult>()
    const deletion = Promise.withResolvers<SemanticIndexState>()
    service.search.mockReturnValueOnce(searching.promise)
    service.clear.mockReturnValueOnce(deletion.promise)
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    act(() => {
      result.current.onModeChange('semantic')
    })
    act(() => {
      result.current.onSearch()
      result.current.onClear()
    })
    const signal = service.search.mock.calls[0]?.[2]
    expect(signal?.aborted).toBe(true)
    expect(result.current.pending).toBe('clear')
    await act(async () => {
      searching.resolve([article])
    })
    expect(result.current.pending).toBe('clear')
    expect(result.current.results).toBeNull()
    await act(async () => {
      deletion.resolve(emptyIndex)
    })
    expect(result.current.state).toEqual(emptyIndex)
    expect(result.current.pending).toBeNull()
  })

  it('preserves the newer cross-window notice when a slow focus refresh completes', async () => {
    const { service, notify } = createService()
    const { result } = renderSearch(service)
    await waitFor(() => expect(result.current.state).toEqual(index))
    act(() => {
      result.current.onModeChange('semantic')
    })
    await act(async () => {
      result.current.onSearch()
    })
    expect(result.current.results).toEqual([article])
    const refreshing = Promise.withResolvers<LoadResult>()
    service.load.mockReturnValueOnce(refreshing.promise)
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    service.readState.mockResolvedValueOnce(emptyIndex)
    await act(async () => {
      notify()
    })
    expect(result.current.state).toEqual(emptyIndex)
    expect(result.current.results).toBeNull()
    await act(async () => {
      refreshing.resolve({ state: index, options: scopes })
    })
    expect(result.current.state).toEqual(emptyIndex)
    expect(result.current.results).toBeNull()
  })
})
