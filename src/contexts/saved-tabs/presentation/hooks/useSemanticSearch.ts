import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import type {
  SemanticSearchResultDto,
  SemanticSearchScopeOptionDto,
} from '@/contexts/saved-tabs/application/dto/SemanticSearchDto'
import type { SemanticEmbeddingModel } from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'
import type { SemanticIndexState } from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'
import type { SemanticSearchService } from '@/contexts/saved-tabs/application/services/SemanticSearchService'
import { SemanticSearchError } from '@/contexts/saved-tabs/application/services/SemanticSearchService'

type SearchMode = 'ordinary' | 'semantic'
type Pending = 'configure' | 'search' | 'clear' | null
type Failure = 'unavailable' | 'storage' | 'changed' | null

type SearchContext = {
  readonly viewMode: 'domain' | 'custom'
  readonly query: string
  readonly includeParents: boolean
  readonly sourceKey: object
}

const reason = (error: unknown): Failure =>
  error instanceof SemanticSearchError ? error.reason : 'storage'

type Ranked = Readonly<{
  context: object
  generation: string
  data: readonly SemanticSearchResultDto[]
}>

const findCurrentResults = (
  mode: SearchMode,
  state: SemanticIndexState | undefined,
  ranked: Ranked | undefined,
  context: object,
) => {
  if (
    mode !== 'semantic' ||
    state?.phase !== 'ready' ||
    !state.settings.enabled ||
    !ranked ||
    ranked.context !== context ||
    state.generation !== ranked.generation
  ) {
    return null
  }
  return ranked.data
}

export const useSemanticSearch = (
  service: SemanticSearchService | undefined,
  { viewMode, query, includeParents, sourceKey }: SearchContext,
) => {
  const [state, setState] = useState<SemanticIndexState>()
  const [mode, setMode] = useState<SearchMode>('ordinary')
  const [scope, setScope] = useState<{ mode: typeof viewMode; id: string }>()
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [scopeOptions, setScopeOptions] = useState<
    readonly SemanticSearchScopeOptionDto[]
  >([])
  const [building, setBuilding] = useState(false)
  const [pending, setPending] = useState<Pending>(null)
  const [failure, setFailure] = useState<Failure>(null)
  const [refreshError, setRefreshError] = useState<Failure>(null)
  const [readError, setReadError] = useState<Failure>(null)
  const [ranked, setRanked] = useState<Ranked>()
  const buildController = useRef<AbortController>(null)
  const searchController = useRef<AbortController>(null)
  const refreshIndex = useRef<() => void>(null)
  const sessionVersion = useRef(0)
  const searchVersion = useRef(0)
  const stateVersion = useRef(0)
  const scopeId =
    scope?.mode === viewMode && scopeOptions.some(({ id }) => id === scope.id)
      ? scope.id
      : ''
  const context = useMemo(
    () => ({
      query,
      viewMode,
      sourceKey,
      scopeId,
      favoritesOnly,
      includeParents,
    }),
    [query, viewMode, sourceKey, scopeId, favoritesOnly, includeParents],
  )
  const loadError = refreshError ?? readError
  const error = failure ?? loadError
  const results =
    error === null ? findCurrentResults(mode, state, ranked, context) : null

  const publishState = useCallback((latest: SemanticIndexState) => {
    stateVersion.current += 1
    setState(latest)
  }, [])
  const captureSession = () => {
    const captured = sessionVersion.current
    return () => captured === sessionVersion.current
  }
  const invalidateSearch = useCallback(() => {
    searchVersion.current += 1
    searchController.current?.abort()
  }, [])
  const retireSession = useCallback(() => {
    sessionVersion.current += 1
    invalidateSearch()
    searchController.current = null
    buildController.current?.abort()
    buildController.current = null
  }, [invalidateSearch])
  const onDismiss = useCallback(() => {
    retireSession()
    setState(undefined)
    setMode('ordinary')
    setScope(undefined)
    setScopeOptions([])
    setFavoritesOnly(false)
    setBuilding(false)
    setPending(null)
    setFailure(null)
    setRefreshError(null)
    setReadError(null)
    setRanked(undefined)
  }, [retireSession])
  const onRetry = useCallback(() => {
    refreshIndex.current?.()
  }, [])

  useEffect(() => {
    if (!service) {
      return undefined
    }
    let current = true
    const session = sessionVersion.current
    let scopeRequest = 0
    const isActive = () => current && session === sessionVersion.current
    const isCurrentRead = (request: number) =>
      isActive() && request === stateVersion.current
    const handleFailure = (request: number, error: unknown) => {
      if (isCurrentRead(request)) {
        setReadError(reason(error))
      }
    }
    const handleSuccess = (request: number, latest: SemanticIndexState) => {
      if (isCurrentRead(request)) {
        publishState(latest)
        setReadError(null)
      }
    }
    const refresh = () => {
      const request = ++stateVersion.current
      const scopes = ++scopeRequest
      void service
        .load(viewMode, includeParents)
        .then(({ state: latest, options }) => {
          handleSuccess(request, latest)
          if (isActive() && scopes === scopeRequest) {
            setScopeOptions(options)
            setRefreshError(null)
          }
        })
        .catch((error: unknown) => {
          if (isActive() && scopes === scopeRequest) {
            setRefreshError(reason(error))
          }
        })
    }
    refreshIndex.current = refresh
    refresh()
    window.addEventListener('focus', refresh)
    const unsubscribe = service.subscribe(() => {
      const request = ++stateVersion.current
      void service
        .readState()
        .then((latest) => {
          handleSuccess(request, latest)
        })
        .catch((error: unknown) => {
          handleFailure(request, error)
        })
    })
    return () => {
      current = false
      refreshIndex.current = null
      window.removeEventListener('focus', refresh)
      unsubscribe()
    }
  }, [
    service,
    viewMode,
    includeParents,
    sourceKey,
    state?.settings.enabled,
    publishState,
  ])

  useLayoutEffect(() => invalidateSearch, [context, mode, invalidateSearch])
  useLayoutEffect(() => retireSession, [service, retireSession])

  const onConfigure = (enabled: boolean, model: SemanticEmbeddingModel) => {
    if (!service) {
      return
    }
    const isActive = captureSession()
    stateVersion.current += 1
    buildController.current?.abort()
    invalidateSearch()
    setRanked(undefined)
    setFailure(null)
    setPending('configure')
    if (!enabled) {
      setMode('ordinary')
    }
    void service
      .configure({ enabled, model })
      .then((latest) => {
        if (isActive()) {
          publishState(latest)
        }
      })
      .catch((error: unknown) => {
        if (isActive()) {
          setFailure(reason(error))
        }
      })
      .finally(() => {
        if (isActive()) {
          setPending(null)
        }
      })
  }

  const onBuild = () => {
    if (!service || buildController.current) {
      return
    }
    const controller = new AbortController()
    buildController.current = controller
    stateVersion.current += 1
    invalidateSearch()
    setBuilding(true)
    setFailure(null)
    setRanked(undefined)
    const isActive = () =>
      buildController.current === controller && !controller.signal.aborted
    const report = (latest: SemanticIndexState) => {
      if (isActive()) {
        publishState(latest)
      }
    }
    void service
      .build(controller.signal, report)
      .then(report)
      .catch(async (error: unknown) => {
        if (!isActive()) {
          return
        }
        setFailure(reason(error))
        try {
          report(await service.readState())
        } catch {
          if (isActive()) {
            setFailure('storage')
          }
        }
      })
      .finally(() => {
        if (buildController.current === controller) {
          buildController.current = null
          setBuilding(false)
        }
      })
  }

  const onStop = () => {
    if (!service) {
      return
    }
    const isActive = captureSession()
    stateVersion.current += 1
    invalidateSearch()
    buildController.current?.abort()
    void service
      .stop()
      .then((latest) => {
        if (isActive()) {
          publishState(latest)
        }
      })
      .catch((error: unknown) => {
        if (isActive()) {
          setFailure(reason(error))
        }
      })
  }

  const onClear = () => {
    if (!service) {
      return
    }
    const isActive = captureSession()
    stateVersion.current += 1
    buildController.current?.abort()
    invalidateSearch()
    setRanked(undefined)
    setFailure(null)
    setPending('clear')
    void service
      .clear()
      .then((latest) => {
        if (isActive()) {
          publishState(latest)
        }
      })
      .catch((error: unknown) => {
        if (isActive()) {
          setFailure(reason(error))
        }
      })
      .finally(() => {
        if (isActive()) {
          setPending(null)
        }
      })
  }

  const onSearch = () => {
    if (
      !service ||
      state?.phase !== 'ready' ||
      !query.trim() ||
      mode !== 'semantic'
    ) {
      return
    }
    invalidateSearch()
    const request = searchVersion.current
    const controller = new AbortController()
    searchController.current = controller
    const isCurrentSearch = () =>
      request === searchVersion.current && !controller.signal.aborted
    const recover = async () => {
      const readVersion = stateVersion.current
      const isCurrentRead = () =>
        isCurrentSearch() && readVersion === stateVersion.current
      try {
        const latest = await service.readState()
        if (isCurrentRead()) {
          publishState(latest)
        }
      } catch {
        if (isCurrentRead()) {
          setFailure('storage')
        }
      }
    }
    setRanked(undefined)
    setFailure(null)
    setPending('search')
    void service
      .search(
        query,
        {
          mode: viewMode,
          scopeId,
          favoritesOnly,
          includeParentCategories: includeParents,
        },
        controller.signal,
      )
      .then(async (data) => {
        if (!isCurrentSearch()) {
          return
        }
        if (data) {
          setRanked({ data, context, generation: state.generation })
        } else {
          await recover()
        }
      })
      .catch((error: unknown) => {
        if (isCurrentSearch()) {
          setFailure(reason(error))
          void recover()
        }
      })
      .finally(() => {
        if (searchController.current === controller) {
          searchController.current = null
          setPending((active) => (active === 'search' ? null : active))
        }
      })
  }

  return {
    state: building && state ? { ...state, phase: 'building' as const } : state,
    mode: state?.settings.enabled === true ? mode : 'ordinary',
    results,
    query,
    pending,
    error,
    loadError,
    onDismiss,
    onRetry,
    scopeId,
    favoritesOnly,
    scopeOptions,
    onConfigure,
    onBuild,
    onStop,
    onClear,
    onSearch,
    onModeChange: setMode,
    onScopeChange: (id: string) => {
      setScope({ id, mode: viewMode })
    },
    onFavoritesChange: setFavoritesOnly,
  }
}
