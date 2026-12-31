import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { X } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { signalUrlDrag } from '@/contexts/saved-tabs/application/use-cases/RunSavedTabsActionUseCase'
import { useSavedTabsUseCases } from '@/contexts/saved-tabs/presentation/controllers/SavedTabsUseCasesContext'
import { useUrlReorderAvailable } from '@/contexts/saved-tabs/presentation/controllers/UrlReorderAvailabilityContext'
import { useOpenSavedTab } from '@/contexts/saved-tabs/presentation/controllers/useOpenSavedTab'
import type { SortableUrlItemProps } from '@/contexts/saved-tabs/presentation/types/SavedTabsComponentProps'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { toSafeSavedUrlHref } from '@/lib/url-filter'
import { TimeRemaining } from '@/utils/datetime'

import { useSavedTabSelectionItem } from './selection/SavedTabsSelectionProvider'
import { DeleteUrlConfirmDialog } from './shared/DeleteUrlConfirmDialog'
import { isManagedLinkActivation } from './shared/linkActivation'
import { SavedTabDragHandleIcon } from './shared/SavedTabDragHandleIcon'
import { SavedTime } from './shared/SavedTime'
import { SavedUrlFavoriteButton } from './shared/SavedUrlFavoriteButton'

const ButtonContent = ({
  title,
  savedAt,
  autoDeletePeriod,
  settings,
}: {
  title: string
  savedAt?: number | undefined
  autoDeletePeriod?: string | undefined
  settings: { showSavedTime: boolean; showRelativeSavedTime: boolean }
}) => (
  <span
    className='flex w-full min-w-0 flex-col overflow-hidden'
    data-testid='url-text-column'
  >
    <span
      className='block truncate text-left'
      data-testid='url-title-label'
      data-tour='academy-saved-url'
    >
      {title}
    </span>
    {savedAt !== undefined && (
      <span className='flex min-w-0 items-center gap-2 overflow-hidden text-xs'>
        {settings.showSavedTime && (
          <SavedTime
            savedAt={savedAt}
            relative={settings.showRelativeSavedTime}
          />
        )}
        {autoDeletePeriod && autoDeletePeriod !== 'never' && (
          <TimeRemaining
            savedAt={savedAt}
            autoDeletePeriod={autoDeletePeriod}
          />
        )}
      </span>
    )}
  </span>
)

// グローバルのドロップ状態を追跡（ウィンドウ内でのドロップか外部へのドロップかを判定するため）
let isGlobalInternalDrop = false
if (typeof window !== 'undefined') {
  window.addEventListener('drop', () => {
    isGlobalInternalDrop = true
  })
}

type SortableUrlDeleteButtonProps = {
  deleteLabel: string
  deleteTitle: string
  disabled: boolean
  selectionMode: boolean
  onClick: (event: React.MouseEvent) => void
}

// ホバー / フォーカス時に現れる URL 削除ボタン (issue #1144 で
// aria-label に対象タイトルを含める)。SortableUrlItem の行数削減も兼ねる。
const SortableUrlDeleteButton = ({
  deleteLabel,
  deleteTitle,
  disabled,
  selectionMode,
  onClick,
}: SortableUrlDeleteButtonProps) => (
  <Button
    variant='ghost'
    size='icon'
    onClick={onClick}
    disabled={disabled}
    className={`pointer-events-none invisible absolute top-0 right-0 bottom-0 my-auto shrink-0 cursor-pointer opacity-0 transition-opacity ${
      selectionMode
        ? ''
        : 'group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:visible focus-visible:opacity-100'
    }`}
    title={deleteTitle}
    aria-label={deleteLabel}
  >
    <X size={14} />
  </Button>
)

// URL項目用のソータブルコンポーネント - 型定義を修正
export const SortableUrlItem = ({
  url,
  title,
  id,
  urlRecordId,
  groupId,
  isFavorite = false,
  savedAt,
  autoDeletePeriod,
  handleDeleteUrl,
  handleOpenTab,
  categoryContext,
  settings,
}: SortableUrlItemProps) => {
  const { t } = useI18n()
  const isOpen = useOpenSavedTab(url)
  const openStateDescriptionId = useId()
  const selection = useSavedTabSelectionItem({ groupId, url, title })
  const reorderAvailable = useUrlReorderAvailable()
  const canReorderUrls = reorderAvailable && !selection.isSelectionMode
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
  } = useSortable({
    disabled: !canReorderUrls,
    data: {
      isFavorite,
      name: title,
      categoryContext, // カテゴリコンテキストをデータに追加
    },
    id,
  })

  const isDraggingRef = useRef(false)
  const dragSnapshotRef = useRef<{
    readonly dragId: string
    readonly groupId: string
    readonly url: string
    readonly urlRecordId?: string
  } | null>(null)
  const windowBlurredDuringDragRef = useRef(false)
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  // 外部ウィンドウへの D&D 通知に使う `MessagingPort` (issue #531)。
  // `SavedTabsPage` 配下では `SavedTabsUseCasesProvider` が
  // `useCases.deps.messagingPort` を提供するため、`useSavedTabsUseCases()`
  // から取り出してそのまま使う。Provider 外 (Storybook / 一部テスト) では
  // `null` になるので、その場合は通知を no-op とする。
  const savedTabsUseCases = useSavedTabsUseCases()
  const messagingPort = savedTabsUseCases?.deps.messagingPort
  const isPractice = savedTabsUseCases?.interactionMode === 'practice'

  const handleWindowBlur = useCallback(() => {
    if (isDraggingRef.current) {
      windowBlurredDuringDragRef.current = true
    }
  }, [])

  // ドラッグが開始されたとき
  const handleDragStart = useCallback(
    (e: React.DragEvent<HTMLElement>, url: string) => {
      isDraggingRef.current = true
      windowBlurredDuringDragRef.current = false
      isGlobalInternalDrop = false
      // URLをテキストとして設定
      e.dataTransfer.setData('text/plain', url)
      // URI-listとしても設定（多くのブラウザやアプリがこのフォーマットを認識）
      e.dataTransfer.setData('text/uri-list', url)

      // 外部ブラウザへのドラッグ判定のため、ウィンドウのblurを監視
      window.addEventListener('blur', handleWindowBlur)

      // ドラッグ開始をバックグラウンドに通知
      if (messagingPort) {
        const drag = {
          dragId: crypto.randomUUID(),
          groupId,
          url,
          ...(urlRecordId !== undefined ? { urlRecordId } : {}),
        }
        dragSnapshotRef.current = drag
        void signalUrlDrag(messagingPort, 'start', drag)
      }
    },
    [handleWindowBlur, messagingPort, groupId, urlRecordId],
  )

  // 外部ウィンドウへのドロップ処理
  const handleExternalDrop = useCallback(() => {
    const drag = dragSnapshotRef.current
    if (!messagingPort || !drag) {
      return
    }
    // Reuse the identity captured at drag start, even if this row was refreshed.
    void signalUrlDrag(messagingPort, 'drop', drag)
  }, [messagingPort])

  const handleDragEnd = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      // リスナーをクリーンアップ
      window.removeEventListener('blur', handleWindowBlur)

      const shouldHandleAsExternalDrop =
        !isGlobalInternalDrop &&
        isDraggingRef.current &&
        (e.dataTransfer.dropEffect === 'copy' ||
          (windowBlurredDuringDragRef.current &&
            e.dataTransfer.dropEffect === 'link'))

      if (shouldHandleAsExternalDrop) {
        handleExternalDrop()
      }

      isDraggingRef.current = false
      dragSnapshotRef.current = null
      windowBlurredDuringDragRef.current = false
    },
    [handleWindowBlur, handleExternalDrop],
  )

  // コンポーネントのアンマウント時にクリーンアップ
  useEffect(
    () => () => {
      window.removeEventListener('blur', handleWindowBlur)
      isDraggingRef.current = false
      dragSnapshotRef.current = null
      windowBlurredDuringDragRef.current = false
    },
    [handleWindowBlur],
  )

  const handleDeleteButtonClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      e.preventDefault()
      if (settings.confirmDeleteEach) {
        setIsDeleteConfirmOpen(true)
      } else {
        handleDeleteUrl(groupId, url)
      }
    },
    [settings.confirmDeleteEach, handleDeleteUrl, groupId, url],
  )

  const handleItemDragStart = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      handleDragStart(e, url)
    },
    [handleDragStart, url],
  )

  const handleOpenTabClick = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      if (selection.handleSelectionClick(event)) {
        return
      }
      if (!isPractice && !isManagedLinkActivation(event)) {
        return
      }

      event.preventDefault()
      handleOpenTab(url)
    },
    [selection, isPractice, handleOpenTab, url],
  )

  const safeHref = toSafeSavedUrlHref(url)
  const buttonContent = (
    <ButtonContent
      title={title}
      savedAt={savedAt}
      autoDeletePeriod={isFavorite || isPractice ? undefined : autoDeletePeriod}
      settings={settings}
    />
  )

  const handleDeleteConfirm = useCallback(() => {
    handleDeleteUrl(groupId, url)
  }, [handleDeleteUrl, groupId, url])

  const style = useMemo(
    () => ({
      transform: CSS.Transform.toString(transform),
      transition,
    }),
    [transform, transition],
  )

  let urlActivation = (
    <span className='ml-1 flex w-full min-w-0 items-center justify-start gap-1 overflow-hidden px-1 py-2 pr-9 text-foreground sm:ml-7'>
      {buttonContent}
    </span>
  )
  if (safeHref) {
    urlActivation = isPractice ? (
      <Button
        type='button'
        variant='ghost'
        size='sm'
        onClick={handleOpenTabClick}
        className='ml-1 flex w-full min-w-0 cursor-pointer items-center justify-start gap-1 overflow-hidden bg-transparent px-1 py-2 pr-9 text-foreground hover:text-foreground sm:ml-7'
      >
        {buttonContent}
      </Button>
    ) : (
      <Button
        asChild
        variant='ghost'
        size='sm'
        draggable={!selection.isSelectionMode}
        onDragStart={handleItemDragStart}
        onDragEnd={handleDragEnd}
        className='ml-1 flex w-full min-w-0 cursor-pointer items-center justify-start gap-1 overflow-hidden bg-transparent px-1 py-2 pr-9 text-foreground hover:text-foreground sm:ml-7'
      >
        <a
          href={safeHref}
          target='_blank'
          rel='noopener noreferrer'
          onClick={handleOpenTabClick}
          onAuxClick={handleOpenTabClick}
        >
          {buttonContent}
        </a>
      </Button>
    )
  }

  return (
    <>
      <li
        ref={setNodeRef}
        style={style}
        className={`group relative flex min-w-0 items-center overflow-hidden pb-1 last:border-0 last:pb-0 ${selection.isSelected ? 'bg-accent' : ''}`}
        data-category-context={categoryContext}
        data-testid='sortable-url-item'
      >
        {selection.checkbox ? (
          <div className='z-10 flex w-8 shrink-0 items-center justify-center sm:w-10'>
            {selection.checkbox}
          </div>
        ) : (
          <div
            className='z-10 flex w-8 shrink-0 cursor-grab items-center justify-center text-muted-foreground hover:cursor-grab active:cursor-grabbing sm:w-10'
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-description={isOpen ? t('savedTabs.url.openNow') : undefined}
            aria-describedby={
              isOpen
                ? `${attributes['aria-describedby']} ${openStateDescriptionId}`.trim()
                : attributes['aria-describedby']
            }
            aria-label={t('savedTabs.url.dragHandleAria', undefined, {
              name: title,
            })}
          >
            <SavedTabDragHandleIcon
              isOpen={isOpen}
              descriptionId={openStateDescriptionId}
            />
          </div>
        )}
        <SavedUrlFavoriteButton
          url={url}
          title={title}
          isFavorite={isFavorite}
          disabled={selection.isSelectionMode}
          className='ml-1 w-8 sm:ml-2 sm:w-10'
        />
        <div className='relative flex min-w-0 flex-1 overflow-hidden'>
          {urlActivation}
          <SortableUrlDeleteButton
            deleteLabel={t('savedTabs.url.deleteAriaWithName', undefined, {
              name: title.trim() || url,
            })}
            deleteTitle={t('savedTabs.url.deleteAria')}
            disabled={selection.isSelectionMode}
            selectionMode={selection.isSelectionMode}
            onClick={handleDeleteButtonClick}
          />
        </div>
      </li>

      <DeleteUrlConfirmDialog
        isOpen={isDeleteConfirmOpen}
        onOpenChange={setIsDeleteConfirmOpen}
        onConfirm={handleDeleteConfirm}
      />
    </>
  )
}
