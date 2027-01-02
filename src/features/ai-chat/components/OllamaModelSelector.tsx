import { useCallback, useMemo, useState } from 'react'

import {
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
} from '@/components/ai-elements/prompt-input'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { OllamaErrorNotice } from '@/features/ai-chat/components/OllamaErrorNotice'
import type { OllamaErrorPlatform } from '@/features/ai-chat/components/OllamaErrorNotice'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { cn } from '@/lib/utils'
import type { OllamaErrorDetails } from '@/types/background'

type OllamaModelOption = {
  label: string
  name: string
}

type OllamaModelSelectorProps = {
  behavior?: {
    fetchOnOpen?: boolean
    hideFetchButton?: boolean
  }
  errorMessage?: string
  helperText?: string
  layout?: 'compact' | 'default'
  ollamaError?: OllamaErrorDetails
  status: {
    isLoading: boolean
    isSaving?: boolean
  }
  /** `undefined` until the installed model list has been requested; `[]` if that failed. */
  models: OllamaModelOption[] | undefined
  onFetchModels: () => void
  onSelectModel: (modelName: string) => Promise<boolean> | boolean
  platform?: OllamaErrorPlatform
  selectedModel?: string
}

const EMPTY_MODEL_VALUE = '__empty__'
const NO_MODELS: OllamaModelOption[] = []

const getTriggerDisabled = ({
  fetchOnOpen,
  isLoading,
  isSaving,
  selectableModels,
}: {
  fetchOnOpen: boolean
  isLoading: boolean
  isSaving: boolean
  selectableModels: OllamaModelOption[]
}): boolean =>
  isSaving || (!fetchOnOpen && (isLoading || selectableModels.length === 0))

const resolveModelDisplay = (
  models: OllamaModelOption[] | undefined,
  selectedModel: string | undefined,
) => {
  // Without a fetched list, the saved model cannot be judged as missing.
  // No option carries its name yet, so the trigger has to render it itself.
  if (models === undefined) {
    return {
      displayedModel: selectedModel,
      selectableModels: NO_MODELS,
      unlistedModelName: selectedModel,
    }
  }

  return {
    displayedModel: models.some((model) => model.name === selectedModel)
      ? selectedModel
      : undefined,
    selectableModels: models,
    unlistedModelName: undefined,
  }
}

const FetchModelsButton = ({
  behavior,
  layout,
  onFetchModels,
  status,
  t,
}: {
  behavior: {
    hideFetchButton: boolean
  }
  layout: 'compact' | 'default'
  onFetchModels: () => void
  status: {
    isLoading: boolean
    isSaving: boolean
  }
  t: (key: string) => string
}) => {
  if (behavior.hideFetchButton) {
    return null
  }

  return (
    <Button
      type='button'
      variant='outline'
      onClick={onFetchModels}
      disabled={status.isLoading || status.isSaving}
      className={cn(
        'w-full cursor-pointer',
        layout === 'default' && 'sm:w-auto',
      )}
    >
      {status.isLoading ? <Spinner /> : t('aiChat.ollama.loadModels')}
    </Button>
  )
}

const ModelOptions = ({
  isLoading,
  selectableModels,
  t,
}: {
  isLoading: boolean
  selectableModels: OllamaModelOption[]
  t: (key: string) => string
}) => {
  if (selectableModels.length > 0) {
    return selectableModels.map((model) => (
      <PromptInputSelectItem key={model.name} value={model.name}>
        {model.label}
      </PromptInputSelectItem>
    ))
  }

  return (
    <PromptInputSelectItem disabled value={EMPTY_MODEL_VALUE}>
      {isLoading ? <Spinner /> : t('aiChat.ollama.noModelsFound')}
    </PromptInputSelectItem>
  )
}

const SelectorMessage = ({
  errorMessage,
  helperText,
  ollamaError,
  platform,
}: {
  errorMessage?: string
  helperText?: string
  ollamaError?: OllamaErrorDetails
  platform: OllamaErrorPlatform
}) => {
  if (ollamaError) {
    return (
      <OllamaErrorNotice
        className='text-sm text-destructive'
        error={ollamaError}
        platform={platform}
      />
    )
  }

  if (errorMessage) {
    return (
      <p className='text-sm wrap-break-word whitespace-pre-line text-destructive'>
        {errorMessage}
      </p>
    )
  }

  if (!helperText) {
    return null
  }

  return (
    <p className='text-sm wrap-break-word whitespace-pre-line text-muted-foreground'>
      {helperText}
    </p>
  )
}

const useModelSelectorOpen = ({
  fetchOnOpen,
  hasError,
  onFetchModels,
}: {
  fetchOnOpen: boolean
  hasError: boolean
  onFetchModels: () => void
}) => {
  const [openState, setOpenState] = useState({ hasError, isOpen: false })
  if (hasError !== openState.hasError) {
    setOpenState({ hasError, isOpen: hasError ? false : openState.isOpen })
  }
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      setOpenState({ hasError, isOpen })
      if (isOpen && fetchOnOpen) {
        onFetchModels()
      }
    },
    [fetchOnOpen, hasError, onFetchModels],
  )
  return { handleOpenChange, isOpen: openState.isOpen }
}

type ModelSelectProps = Parameters<typeof ModelOptions>[0] & {
  selectedModel: string | undefined
  unlistedModelName: string | undefined
  isOpen: boolean
  handleOpenChange: (open: boolean) => void
  handleValueChange: (value: string) => void
  isTriggerDisabled: boolean
  hideFetchButton: boolean
  isCompactLayout: boolean
}

const ModelSelect = ({
  selectedModel,
  unlistedModelName,
  isOpen,
  handleOpenChange,
  handleValueChange,
  isTriggerDisabled,
  hideFetchButton,
  isCompactLayout,
  isLoading,
  selectableModels,
  t,
}: ModelSelectProps) => (
  <PromptInputSelect
    open={isOpen}
    onOpenChange={handleOpenChange}
    onValueChange={handleValueChange}
    value={selectedModel ?? ''}
  >
    <PromptInputSelectTrigger
      aria-label={selectedModel || t('aiChat.ollama.selectModel')} // eslint-disable-line typescript/prefer-nullish-coalescing -- empty model name should fall through
      disabled={isTriggerDisabled}
      className={cn(
        'w-full border border-input bg-background px-3 py-2 text-sm shadow-sm',
        !hideFetchButton && !isCompactLayout && 'sm:w-[220px]',
      )}
    >
      <PromptInputSelectValue placeholder={t('aiChat.ollama.selectModel')}>
        {unlistedModelName}
      </PromptInputSelectValue>
    </PromptInputSelectTrigger>
    <PromptInputSelectContent>
      <ModelOptions
        isLoading={isLoading}
        selectableModels={selectableModels}
        t={t}
      />
    </PromptInputSelectContent>
  </PromptInputSelect>
)

const OllamaModelSelector = ({
  behavior,
  errorMessage,
  helperText,
  layout = 'default',
  ollamaError,
  status,
  models,
  onFetchModels,
  onSelectModel,
  platform = 'unknown',
  selectedModel,
}: OllamaModelSelectorProps) => {
  const { t } = useI18n()
  const fetchOnOpen = behavior?.fetchOnOpen ?? false
  const hideFetchButton = behavior?.hideFetchButton ?? false
  const fetchBehavior = useMemo(() => ({ hideFetchButton }), [hideFetchButton])
  const isCompactLayout = layout === 'compact'
  const { isLoading } = status
  const isSaving = status.isSaving ?? false
  const fetchStatus = useMemo(
    () => ({ isLoading, isSaving }),
    [isLoading, isSaving],
  )
  const { displayedModel, selectableModels, unlistedModelName } =
    resolveModelDisplay(models, selectedModel)
  const hasError = Boolean(errorMessage || ollamaError) // eslint-disable-line typescript/prefer-nullish-coalescing -- empty error message should fall through
  const { handleOpenChange, isOpen } = useModelSelectorOpen({
    fetchOnOpen,
    hasError,
    onFetchModels,
  })
  const isTriggerDisabled = getTriggerDisabled({
    fetchOnOpen,
    isLoading,
    isSaving,
    selectableModels,
  })

  const handleValueChange = useCallback(
    (nextValue: string) => {
      // Radix reports '' when the composer form resets after sending a message.
      // No option carries it, so saving it would only erase the saved model.
      if (!nextValue || nextValue === EMPTY_MODEL_VALUE) {
        return
      }

      void onSelectModel(nextValue)
    },
    [onSelectModel],
  )

  return (
    <div className='space-y-3'>
      <div
        className={cn(
          'flex gap-2',
          isCompactLayout ? 'flex-col' : 'flex-col sm:flex-row',
        )}
      >
        <FetchModelsButton
          behavior={fetchBehavior}
          layout={layout}
          onFetchModels={onFetchModels}
          status={fetchStatus}
          t={t}
        />

        <ModelSelect
          selectedModel={displayedModel}
          unlistedModelName={unlistedModelName}
          isOpen={isOpen}
          handleOpenChange={handleOpenChange}
          handleValueChange={handleValueChange}
          isTriggerDisabled={isTriggerDisabled}
          hideFetchButton={hideFetchButton}
          isCompactLayout={isCompactLayout}
          isLoading={isLoading}
          selectableModels={selectableModels}
          t={t}
        />
      </div>

      <SelectorMessage
        platform={platform}
        {...(errorMessage !== undefined ? { errorMessage } : {})}
        {...(helperText !== undefined ? { helperText } : {})}
        {...(ollamaError !== undefined ? { ollamaError } : {})}
      />
    </div>
  )
}

export type { OllamaModelOption }
export { OllamaModelSelector }
