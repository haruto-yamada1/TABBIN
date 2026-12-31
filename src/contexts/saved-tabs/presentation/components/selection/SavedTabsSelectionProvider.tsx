import { Copy, ExternalLink, ListChecks, SquareX, Trash } from 'lucide-react'
import type { MouseEvent, ReactNode } from 'react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { selectionToolbarRef } from '@/contexts/saved-tabs/presentation/components/savedTabsPresentationLayout.helpers'
import { ActionConfirmDialog } from '@/contexts/saved-tabs/presentation/components/shared/ActionConfirmDialog'
import { buildMarkdownLinkList } from '@/contexts/saved-tabs/presentation/lib/markdown-link-list'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { matchesKeyboardShortcut } from '@/lib/keyboardShortcuts'

import type {
  SavedTabSelectionItem,
  SavedTabSelectionStore,
} from './savedTabSelectionStore'
import {
  createSavedTabSelectionStore,
  savedTabSelectionKey,
} from './savedTabSelectionStore'

export type { SavedTabSelectionItem } from './savedTabSelectionStore'

type SavedTabsSelectionProviderProps = {
  children: ReactNode
  scopeKey: string
  confirmDeleteAll: boolean
  /**
   * 選択できるタブが 1 件以上あるか。0 件のときは「タブを選択」を出さない。
   * 選択モード中は、対象が 0 件になっても終了操作を残すため表示を維持する。
   */
  hasSelectableTabs: boolean
  onOpen: (items: SavedTabSelectionItem[]) => Promise<void>
  onDelete: (items: SavedTabSelectionItem[]) => Promise<void>
  /** 選択中アイテムの Markdown コピー (issue #930)。未指定ならボタンを出さない。 */
  onCopyMarkdown?: (items: SavedTabSelectionItem[]) => Promise<void>
}

type SelectionSnapshot = ReturnType<SavedTabSelectionStore['getSnapshot']>
type SelectionCallbacks = Omit<
  SavedTabsSelectionProviderProps,
  'children' | 'scopeKey' | 'hasSelectableTabs'
>
const SelectionContext = createContext<SavedTabSelectionStore | null>(null)
const emptySubscribe = () => () => {}
const ACTIVE = 1
const BUSY = 2
const CONFIRMING = 4
const SELECTED = 8

const SelectionConfirmation = ({
  confirmation,
  store,
  callbacks,
}: {
  confirmation: SelectionSnapshot['confirmation']
  store: SavedTabSelectionStore
  callbacks: SelectionCallbacks
}) => {
  const { t } = useI18n()
  const deleting = confirmation?.operation === 'delete'
  const count = confirmation?.items.length ?? 0
  const titleKey = deleting
    ? 'savedTabs.selection.deleteConfirmTitle'
    : 'savedTabs.selection.openConfirmTitle'
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        store.cancelConfirmation()
      }
    },
    [store],
  )
  const handleConfirm = useCallback(() => {
    store.confirm(callbacks)
  }, [callbacks, store])
  return (
    <ActionConfirmDialog
      open={Boolean(confirmation)}
      onOpenChange={handleOpenChange}
      onConfirm={handleConfirm}
      title={t(`${titleKey}.${count === 1 ? 'one' : 'other'}`, undefined, {
        count: String(count),
      })}
      description={t(
        deleting
          ? 'savedTabs.selection.deleteConfirmDescription'
          : 'savedTabs.selection.openConfirmDescription',
      )}
      cancelLabel={t('common.cancel')}
      confirmLabel={t(
        deleting ? 'savedTabs.selection.delete' : 'savedTabs.selection.open',
      )}
      variant={deleting ? 'destructive' : 'default'}
    />
  )
}

const SelectionError = ({
  message,
}: {
  message: SelectionSnapshot['message']
}) => {
  const { t } = useI18n()
  if (!message) {
    return null
  }
  return (
    <p role='alert' className='mb-3 text-sm text-destructive'>
      {t(`savedTabs.selection.${message.kind}`)}
    </p>
  )
}

const SelectionToolbar = ({
  store,
  hasSelectableTabs,
  ...callbacks
}: SelectionCallbacks & {
  store: SavedTabSelectionStore
  hasSelectableTabs: boolean
}) => {
  const { t } = useI18n()
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const instructionsId = useId()
  const startButtonRef = useRef<HTMLButtonElement>(null)
  const wasActive = useRef(false)
  useLayoutEffect(() => {
    if (wasActive.current && !state.active) {
      startButtonRef.current?.focus()
    }
    wasActive.current = state.active
  }, [state.active])
  const handleOpen = useCallback(() => {
    store.request('open', callbacks)
  }, [callbacks, store])
  const handleDelete = useCallback(() => {
    store.request('delete', callbacks)
  }, [callbacks, store])
  const handleCopy = useCallback(() => {
    store.request('copy', callbacks)
  }, [callbacks, store])
  const handleSelectAll = store.selectAll
  const handleClear = store.clear
  const handleExit = store.exit
  const handleEnter = store.enter
  const locked = state.busy !== null || state.confirmation !== null
  const empty = state.selected.size === 0
  const selectAllLabel = t('savedTabs.selection.selectAll')
  const clearLabel = t('savedTabs.selection.clear')
  const copyLabel = t(
    state.busy === 'copy'
      ? 'savedTabs.selection.copying'
      : 'savedTabs.selection.copyMarkdown',
  )
  const openLabel = t(
    state.busy === 'open'
      ? 'savedTabs.selection.opening'
      : 'savedTabs.selection.open',
  )
  const deleteLabel = t(
    state.busy === 'delete'
      ? 'savedTabs.selection.deleting'
      : 'savedTabs.selection.delete',
  )
  if (!hasSelectableTabs && !state.active) {
    return null
  }
  return (
    <>
      <fieldset
        ref={state.active ? selectionToolbarRef : undefined}
        className={`mb-2 flex min-w-0 flex-wrap items-center gap-1.5 max-sm:gap-1 max-sm:[&>button]:px-2 ${state.active ? 'sticky top-0 z-[60] bg-background py-2' : ''}`}
        aria-label={t('savedTabs.selection.toolbar')}
        aria-describedby={state.active ? instructionsId : undefined}
        aria-busy={state.busy !== null}
        disabled={locked}
      >
        {state.active ? (
          <>
            <output
              aria-live='polite'
              aria-atomic='true'
              className='mr-1 text-sm font-medium'
            >
              {t(
                state.selected.size === 1
                  ? 'savedTabs.selection.count.one'
                  : 'savedTabs.selection.count.other',
                undefined,
                { count: String(state.selected.size) },
              )}
            </output>
            <Button
              size='sm'
              variant='outline'
              onClick={handleSelectAll}
              title={selectAllLabel}
            >
              <ListChecks size={14} aria-hidden='true' className='sm:hidden' />
              <span className='max-sm:sr-only'>{selectAllLabel}</span>
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={empty}
              onClick={handleClear}
              title={clearLabel}
            >
              <SquareX size={14} aria-hidden='true' className='sm:hidden' />
              <span className='max-sm:sr-only'>{clearLabel}</span>
            </Button>
            {callbacks.onCopyMarkdown !== undefined && (
              <Button
                size='sm'
                variant='outline'
                disabled={empty}
                onClick={handleCopy}
                title={copyLabel}
              >
                <Copy size={14} aria-hidden='true' className='sm:hidden' />
                <span className='max-sm:sr-only'>{copyLabel}</span>
              </Button>
            )}
            <Button
              size='sm'
              disabled={empty}
              onClick={handleOpen}
              title={openLabel}
            >
              <ExternalLink
                size={14}
                aria-hidden='true'
                className='sm:hidden'
              />
              <span className='max-sm:sr-only'>{openLabel}</span>
            </Button>
            <Button
              size='sm'
              variant='destructive'
              disabled={empty}
              onClick={handleDelete}
              title={deleteLabel}
            >
              <Trash size={14} aria-hidden='true' className='sm:hidden' />
              <span className='max-sm:sr-only'>{deleteLabel}</span>
            </Button>
            <Button size='sm' variant='ghost' onClick={handleExit}>
              {t('savedTabs.selection.done')}
            </Button>
          </>
        ) : (
          <Button
            ref={startButtonRef}
            size='sm'
            variant='outline'
            onClick={handleEnter}
          >
            {t('savedTabs.selection.start')}
          </Button>
        )}
      </fieldset>
      {state.active && (
        <p
          id={instructionsId}
          className='mb-2 text-sm leading-snug text-muted-foreground'
        >
          {t('savedTabs.selection.instructions')}
        </p>
      )}
      <SelectionError message={state.message} />
      <SelectionConfirmation
        confirmation={state.confirmation}
        store={store}
        callbacks={callbacks}
      />
    </>
  )
}

export const SavedTabsSelectionProvider = ({
  children,
  scopeKey,
  ...callbacks
}: SavedTabsSelectionProviderProps) => {
  // The external store owns its updates; its identity is stable for this mount.
  // eslint-disable-next-line react/hook-use-state
  const [store] = useState(createSavedTabSelectionStore)
  useLayoutEffect(() => {
    store.reset(true)
  }, [scopeKey, store])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!matchesKeyboardShortcut(event, 'exitSelection')) {
        return
      }
      const state = store.getSnapshot()
      if (!state.active || state.busy || state.confirmation) {
        return
      }
      event.preventDefault()
      store.exit()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [store])
  return (
    <SelectionContext value={store}>
      <SelectionToolbar store={store} {...callbacks} />
      {children}
    </SelectionContext>
  )
}

const SelectionCheckbox = ({
  item: { groupId, url, title },
  store,
  checked,
  disabled,
}: {
  item: SavedTabSelectionItem
  store: SavedTabSelectionStore
  checked: boolean
  disabled: boolean
}) => {
  const { t } = useI18n()
  const cleanupRef = useRef<(() => void) | null>(null)
  const setNode = useCallback(
    (node: HTMLButtonElement | null) => {
      cleanupRef.current?.()
      cleanupRef.current = node
        ? store.register({ groupId, url, title }, node)
        : null
    },
    [groupId, url, title, store],
  )
  const handleClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation()
      store.toggle(
        savedTabSelectionKey({ groupId, url, title }),
        event.shiftKey,
      )
    },
    [groupId, url, title, store],
  )
  return (
    <Checkbox
      ref={setNode}
      checked={checked}
      disabled={disabled}
      aria-label={t('savedTabs.selection.item', undefined, { title })}
      className='mx-2 shrink-0'
      onClick={handleClick}
    />
  )
}

/**
 * 選択中アイテムを Markdown リストとしてクリップボードへコピーする
 * ハンドラ (issue #930)。成功時は toast で件数を知らせる。失敗時は
 * throw し、選択ストア側のエラー表示 (copyError) に委ねる。
 */
export const useSavedTabsMarkdownCopyHandler = () => {
  const { t } = useI18n()
  return useCallback(
    async (items: readonly SavedTabSelectionItem[]): Promise<void> => {
      await navigator.clipboard.writeText(buildMarkdownLinkList(items))
      toast.success(
        t(
          items.length === 1
            ? 'savedTabs.selection.copySuccess.one'
            : 'savedTabs.selection.copySuccess.other',
          undefined,
          { count: String(items.length) },
        ),
      )
    },
    [t],
  )
}

export const useSavedTabSelectionItem = (item: SavedTabSelectionItem) => {
  const store = useContext(SelectionContext)
  const key = savedTabSelectionKey(item)
  // A change to a different row does not schedule a React render for this row.
  const flags = useSyncExternalStore(store?.subscribe ?? emptySubscribe, () => {
    if (!store) {
      return 0
    }
    const state = store.getSnapshot()
    return (
      (state.active ? ACTIVE : 0) |
      (state.busy ? BUSY : 0) |
      (state.confirmation ? CONFIRMING : 0) |
      (state.selected.has(key) ? SELECTED : 0)
    )
  })
  const active = Boolean(flags & ACTIVE)
  const disabled = Boolean(flags & (BUSY | CONFIRMING))
  const isSelected = Boolean(flags & SELECTED)
  const handleSelectionClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!store?.getSnapshot().active) {
        return false
      }
      event.preventDefault()
      event.stopPropagation()
      if (event.button === 0) {
        store.toggle(key, event.shiftKey)
      }
      return true
    },
    [key, store],
  )
  return {
    checkbox:
      active && store ? (
        <SelectionCheckbox
          item={item}
          store={store}
          checked={Boolean(flags & SELECTED)}
          disabled={disabled}
        />
      ) : null,
    handleSelectionClick,
    isSelected,
    isSelectionMode: active,
    isSelectionBusy: disabled,
  }
}
