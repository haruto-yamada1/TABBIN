import { useCallback, useId, useMemo } from 'react'
import type { ChangeEvent } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import type { SemanticEmbeddingModel } from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'
import { semanticEmbeddingModels } from '@/contexts/saved-tabs/application/ports/EmbeddingProviderPort'
import type { SemanticIndexState } from '@/contexts/saved-tabs/application/ports/SemanticIndexRepositoryPort'
import { useI18n } from '@/features/i18n/context/I18nProvider'

type SemanticSearchMode = 'ordinary' | 'semantic'

type SemanticSearchResult = Readonly<{
  id: string
  title: string
  url: string
}>

type SemanticSearchPanelProps = Readonly<{
  state: SemanticIndexState
  mode: SemanticSearchMode
  query: string
  pending: 'configure' | 'search' | 'clear' | null
  error: 'unavailable' | 'storage' | 'changed' | null
  results: readonly SemanticSearchResult[] | null
  scopeOptions: readonly { readonly id: string; readonly label: string }[]
  scopeId: string
  favoritesOnly: boolean
  onConfigure: (enabled: boolean, model: SemanticEmbeddingModel) => void
  onModeChange: (mode: SemanticSearchMode) => void
  onBuild: () => void
  onStop: () => void
  onClear: () => void
  onSearch: () => void
  onOpen: (id: string) => void
  onScopeChange: (id: string) => void
  onFavoritesChange: (checked: boolean) => void
}>

const selectClassName =
  'h-8 w-full max-w-full rounded-md border border-input bg-background px-2 text-sm text-foreground shadow-xs focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

const SemanticIndexControls = ({
  state,
  pending,
  onConfigure,
  onBuild,
  onStop,
  onClear,
}: Pick<
  SemanticSearchPanelProps,
  'state' | 'pending' | 'onConfigure' | 'onBuild' | 'onStop' | 'onClear'
>) => {
  const { t, language } = useI18n()
  const modelId = useId()
  const statusId = useId()
  const building = state.phase === 'building'
  const busy = pending !== null
  const canDelete = building || state.identity !== null
  const numberFormat = useMemo(
    () => new Intl.NumberFormat(language),
    [language],
  )
  const byteFormat = useMemo(
    () =>
      new Intl.NumberFormat(language, {
        style: 'unit',
        unit: 'byte',
        unitDisplay: 'long',
      }),
    [language],
  )
  const size = byteFormat.format(state.bytes)

  const handleModelChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      const model = semanticEmbeddingModels.find(
        (candidate) => candidate === event.currentTarget.value,
      )
      if (model) {
        onConfigure(true, model)
      }
    },
    [onConfigure],
  )

  return (
    <div className='grid min-w-0 gap-2'>
      <div className='flex flex-wrap items-end gap-2'>
        <div className='grid min-w-0 gap-1.5'>
          <Label htmlFor={modelId}>{t('savedTabs.semanticSearch.model')}</Label>
          <NativeSelect
            id={modelId}
            className={selectClassName}
            disabled={busy || building}
            value={state.settings.model}
            onChange={handleModelChange}
          >
            {semanticEmbeddingModels.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={busy || building}
          onClick={onBuild}
        >
          {t(
            state.phase === 'ready'
              ? 'savedTabs.semanticSearch.update'
              : 'savedTabs.semanticSearch.build',
          )}
        </Button>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={!building || pending === 'clear'}
          onClick={onStop}
        >
          {t('savedTabs.semanticSearch.stop')}
        </Button>
        <Button
          type='button'
          variant='outline'
          size='sm'
          disabled={busy || !canDelete}
          onClick={onClear}
        >
          {t('savedTabs.semanticSearch.delete')}
        </Button>
      </div>
      <output id={statusId} className='text-sm text-muted-foreground'>
        {t(`savedTabs.semanticSearch.indexPhase.${state.phase}`, undefined, {
          indexed: numberFormat.format(state.indexed),
          total: numberFormat.format(state.total),
        })}{' '}
        {t('savedTabs.semanticSearch.size', undefined, { size })}
      </output>
      {building && (
        <progress
          className='h-2 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary'
          aria-label={t('savedTabs.semanticSearch.progress')}
          aria-describedby={statusId}
          max={Math.max(1, state.total)}
          value={state.total > 0 ? state.indexed : undefined}
        />
      )}
      <details className='text-sm text-muted-foreground'>
        <summary className='w-fit cursor-pointer font-medium text-foreground'>
          {t('savedTabs.semanticSearch.setup')}
        </summary>
        <p className='mt-1'>{t('savedTabs.semanticSearch.setupHelp')}</p>
        <code className='mt-1 inline-block max-w-full rounded bg-muted px-2 py-1 [overflow-wrap:anywhere] text-foreground'>
          ollama pull {state.settings.model}
        </code>
      </details>
    </div>
  )
}

const SemanticQueryControls = ({
  ready,
  query,
  pending,
  scopeOptions,
  scopeId,
  favoritesOnly,
  onScopeChange,
  onFavoritesChange,
  onSearch,
}: Pick<
  SemanticSearchPanelProps,
  | 'query'
  | 'pending'
  | 'scopeOptions'
  | 'scopeId'
  | 'favoritesOnly'
  | 'onScopeChange'
  | 'onFavoritesChange'
  | 'onSearch'
> & { readonly ready: boolean }) => {
  const { t } = useI18n()
  const categoryId = useId()
  const favoritesId = useId()
  const descriptionId = useId()
  const handleScopeChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => {
      onScopeChange(event.currentTarget.value)
    },
    [onScopeChange],
  )
  const handleFavoritesChange = useCallback(
    (checked: boolean | 'indeterminate') => {
      onFavoritesChange(checked === true)
    },
    [onFavoritesChange],
  )

  return (
    <div className='grid min-w-0 gap-2'>
      <p id={descriptionId} className='text-sm text-muted-foreground'>
        {t('savedTabs.semanticSearch.queryHelp')}
      </p>
      <div className='flex flex-wrap items-end gap-3'>
        <div className='grid min-w-0 gap-1.5'>
          <Label htmlFor={categoryId}>
            {t('savedTabs.semanticSearch.scope')}
          </Label>
          <NativeSelect
            id={categoryId}
            className={selectClassName}
            value={scopeId}
            onChange={handleScopeChange}
          >
            <option value=''>{t('savedTabs.semanticSearch.allScopes')}</option>
            {scopeOptions.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className='flex min-h-8 items-center gap-2'>
          <Checkbox
            id={favoritesId}
            checked={favoritesOnly}
            onCheckedChange={handleFavoritesChange}
          />
          <Label htmlFor={favoritesId}>
            {t('savedTabs.semanticSearch.favorites')}
          </Label>
        </div>
        <Button
          type='button'
          size='sm'
          onClick={onSearch}
          disabled={!ready || !query.trim() || pending !== null}
          aria-describedby={descriptionId}
        >
          {t('savedTabs.semanticSearch.run')}
        </Button>
      </div>
      <output className='text-sm text-muted-foreground'>
        {pending === 'search' ? t('savedTabs.semanticSearch.searching') : null}
      </output>
    </div>
  )
}

const SemanticResultRow = ({
  result: { id, title, url },
  onOpen,
}: {
  readonly result: SemanticSearchResult
  readonly onOpen: SemanticSearchPanelProps['onOpen']
}) => {
  const handleOpen = useCallback(() => {
    onOpen(id)
  }, [id, onOpen])
  const displayTitle = title.trim()

  return (
    <Button
      type='button'
      variant='ghost'
      className='h-auto w-full min-w-0 flex-col items-start gap-1 px-2 text-left [overflow-wrap:anywhere] whitespace-normal text-foreground'
      onClick={handleOpen}
    >
      <span>{displayTitle || url}</span>
      {displayTitle && (
        <span className='text-xs font-normal text-muted-foreground'>{url}</span>
      )}
    </Button>
  )
}

const SemanticSearchResults = ({
  results,
  onOpen,
}: {
  readonly results: readonly SemanticSearchResult[]
  readonly onOpen: SemanticSearchPanelProps['onOpen']
}) => {
  const { t, language } = useI18n()
  const numberFormat = useMemo(
    () => new Intl.NumberFormat(language),
    [language],
  )
  const count = numberFormat.format(results.length)
  return (
    <div className='grid min-w-0 gap-2'>
      <output className='text-sm font-medium text-foreground'>
        {results.length === 0
          ? t('savedTabs.semanticSearch.noResults')
          : t('savedTabs.semanticSearch.resultCount', undefined, { count })}
      </output>
      {results.length > 0 && (
        <ol
          aria-label={t('savedTabs.semanticSearch.results')}
          className='min-w-0 list-decimal space-y-1 pl-6 text-sm text-muted-foreground'
        >
          {results.map((result) => (
            <li key={result.id} className='min-w-0'>
              <SemanticResultRow result={result} onOpen={onOpen} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export const SemanticSearchPanel = ({
  state,
  mode,
  query,
  pending,
  error,
  results,
  scopeOptions,
  scopeId,
  favoritesOnly,
  onConfigure,
  onModeChange,
  onBuild,
  onStop,
  onClear,
  onSearch,
  onOpen,
  onScopeChange,
  onFavoritesChange,
}: SemanticSearchPanelProps) => {
  const { t } = useI18n()
  const enableId = useId()
  const privacyId = useId()
  const { enabled, model } = state.settings
  const configuring = pending === 'configure'
  const semanticMode = mode === 'semantic'
  const handleConfigure = useCallback(
    (checked: boolean) => {
      onConfigure(checked, model)
    },
    [model, onConfigure],
  )
  const handleOrdinaryMode = useCallback(() => {
    onModeChange('ordinary')
  }, [onModeChange])
  const handleSemanticMode = useCallback(() => {
    onModeChange('semantic')
  }, [onModeChange])

  return (
    <section
      aria-label={t('savedTabs.semanticSearch.semantic')}
      className='mb-4 grid min-w-0 gap-2 rounded-lg border border-border bg-card p-3 text-card-foreground'
    >
      <div className='flex items-center gap-2'>
        <Switch
          id={enableId}
          checked={enabled}
          disabled={configuring || pending === 'clear'}
          aria-describedby={privacyId}
          onCheckedChange={handleConfigure}
        />
        <Label htmlFor={enableId}>{t('savedTabs.semanticSearch.enable')}</Label>
      </div>
      <p id={privacyId} className='text-sm text-muted-foreground'>
        {t('savedTabs.semanticSearch.privacy')}
      </p>
      {error && (
        <Alert variant='destructive'>
          <AlertDescription>
            {t(`savedTabs.semanticSearch.error.${error}`)}
          </AlertDescription>
        </Alert>
      )}
      {enabled && (
        <>
          <fieldset className='flex min-w-0 flex-wrap gap-1'>
            <legend className='sr-only'>
              {t('savedTabs.semanticSearch.mode')}
            </legend>
            <Button
              type='button'
              size='sm'
              variant={semanticMode ? 'outline' : 'default'}
              aria-pressed={!semanticMode}
              onClick={handleOrdinaryMode}
            >
              {t('savedTabs.semanticSearch.ordinary')}
            </Button>
            <Button
              type='button'
              size='sm'
              variant={semanticMode ? 'default' : 'outline'}
              aria-pressed={semanticMode}
              onClick={handleSemanticMode}
            >
              {t('savedTabs.semanticSearch.semantic')}
            </Button>
          </fieldset>
          <SemanticIndexControls
            state={state}
            pending={pending}
            onConfigure={onConfigure}
            onBuild={onBuild}
            onStop={onStop}
            onClear={onClear}
          />
          {semanticMode && (
            <SemanticQueryControls
              ready={state.phase === 'ready'}
              query={query}
              pending={pending}
              scopeOptions={scopeOptions}
              scopeId={scopeId}
              favoritesOnly={favoritesOnly}
              onScopeChange={onScopeChange}
              onFavoritesChange={onFavoritesChange}
              onSearch={onSearch}
            />
          )}
          {semanticMode && pending === null && error === null && results && (
            <SemanticSearchResults results={results} onOpen={onOpen} />
          )}
        </>
      )}
    </section>
  )
}
