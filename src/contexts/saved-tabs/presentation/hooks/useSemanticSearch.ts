import { useEffect, useMemo, useRef, useState } from 'react'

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
  const [ranked, setRanked] = useState<Ranked>()
  const buildController = useRef<AbortController>(null)
  const searchController = useRef<AbortController>(null)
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
  const results =
    failure === null ? findCurrentResults(mode, state, ranked, context) : null

  useEffect(() => {
    if (!service) {
      return undefined
    }
    let current = true
    let stateRequest = 0
    let scopeRequest = 0
    const handleFailure = (request: number, error: unknown) => {
      if (current && request === stateRequest) {
        setFailure(reason(error))
      }
    }
    const refresh = () => {
      const request = ++stateRequest
      const scopes = ++scopeRequest
      void service
        .load(viewMode, includeParents)
        .then(({ state: latest, options }) => {
          if (current && request === stateRequest) {
            setState(latest)
          }
          if (current && scopes === scopeRequest) {
            setScopeOptions(options)
          }
        })
        .catch((error: unknown) => {
          handleFailure(request, error)
        })
    }
    refresh()
    window.addEventListener('focus', refresh)
    const unsubscribe = service.subscribe(() => {
      const request = ++stateRequest
      void service
        .readState()
        .then((latest) => {
          if (current && request === stateRequest) {
            setState(latest)
          }
        })
        .catch((error: unknown) => {
          handleFailure(request, error)
        })
    })
    return () => {
      current = false
      window.removeEventListener('focus', refresh)
      unsubscribe()
    }
  }, [service, viewMode, includeParents, sourceKey, state?.settings.enabled])

  useEffect(
    () => () => {
      searchController.current?.abort()
    },
    [context, mode],
  )
  useEffect(
    () => () => {
      buildController.current?.abort()
    },
    [service],
  )

  const onConfigure = (enabled: boolean, model: SemanticEmbeddingModel) => {
    buildController.current?.abort()
    searchController.current?.abort()
    setRanked(undefined)
    setFailure(null)
    setPending('configure')
    if (!enabled) {
      setMode('ordinary')
    }
    void service
      ?.configure({ enabled, model })
      .then(setState)
      .catch((error: unknown) => {
        setFailure(reason(error))
      })
      .finally(() => {
        setPending(null)
      })
  }

  const onBuild = () => {
    if (!service || buildController.current) {
      return
    }
    const controller = new AbortController()
    buildController.current = controller
    setBuilding(true)
    setFailure(null)
    setRanked(undefined)
    void service
      .build(controller.signal, setState)
      .then(setState)
      .catch(async (error: unknown) => {
        if (!controller.signal.aborted) {
          setFailure(reason(error))
        }
        try {
          setState(await service.readState())
        } catch {
          setFailure('storage')
        }
      })
      .finally(() => {
        buildController.current = null
        setBuilding(false)
      })
  }

  const onStop = () => {
    buildController.current?.abort()
    void service
      ?.stop()
      .then(setState)
      .catch((error: unknown) => {
        setFailure(reason(error))
      })
  }

  const onClear = () => {
    buildController.current?.abort()
    searchController.current?.abort()
    setRanked(undefined)
    setFailure(null)
    setPending('clear')
    void service
      ?.clear()
      .then(setState)
      .catch((error: unknown) => {
        setFailure(reason(error))
      })
      .finally(() => {
        setPending(null)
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
    searchController.current?.abort()
    const controller = new AbortController()
    searchController.current = controller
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
        if (controller.signal.aborted) {
          return
        }
        if (data) {
          setRanked({ data, context, generation: state.generation })
        } else {
          setState(await service.readState())
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setFailure(reason(error))
          void service
            .readState()
            .then(setState)
            .catch(() => {
              setFailure('storage')
            })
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
    error: failure,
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
