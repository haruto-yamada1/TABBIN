import { useCallback, useEffect, useRef, useState } from 'react'
import { browser } from 'wxt/browser'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { capturePreviewResponseSchema } from '@/types/capture-preview'
import type {
  CapturePreview,
  CapturePreviewMessage,
  CapturePreviewResponse,
  CapturePreviewRow,
} from '@/types/capture-preview'

type PreviewState = CapturePreviewResponse | { status: 'loading' | 'saving' }

const requestPreview = async (
  command: CapturePreviewMessage['command'],
): Promise<CapturePreviewResponse> => {
  const request: CapturePreviewMessage = { action: 'capturePreview', command }
  try {
    const response: unknown = await browser.runtime.sendMessage(request)
    const parsed = capturePreviewResponseSchema.safeParse(response)
    return parsed.success ? parsed.data : { status: 'error' }
  } catch {
    return { status: 'error' }
  }
}

const dismissPreview = async (): Promise<void> => {
  const tab = await browser.tabs.getCurrent()
  if (tab?.id !== undefined) {
    await browser.tabs.remove(tab.id)
  }
}

const PreviewRow = ({ row }: { row: CapturePreviewRow }) => {
  const { t } = useI18n()
  return (
    <>
      <div className='min-w-0 grow basis-40 wrap-anywhere'>
        <p className='font-medium'>
          {row.title || t('capturePreview.untitled')}
        </p>
        {row.hostname && (
          <p className='text-xs text-muted-foreground'>{row.hostname}</p>
        )}
      </div>
      <span className='rounded-md bg-muted px-2 py-1 text-xs text-foreground'>
        {t(`capturePreview.state.${row.state}`)}
      </span>
    </>
  )
}

const PreviewList = ({ rows }: { rows: CapturePreviewRow[] }) => {
  const { t } = useI18n()
  const windows = new Map<number | null, CapturePreviewRow[]>()
  for (const row of rows) {
    const tabs = windows.get(row.windowId)
    if (tabs) {
      tabs.push(row)
    } else {
      windows.set(row.windowId, [row])
    }
  }
  return (
    <section
      aria-label={t('capturePreview.tabList')}
      className='min-h-0 overflow-y-auto rounded-lg border focus-visible:ring-2 focus-visible:ring-ring'
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A scroll container must be reachable by keyboard in both target browsers.
      tabIndex={0}
    >
      {[...windows].map(([windowId, tabs], index) => (
        <section key={windowId ?? 'unknown'} className='not-first:border-t'>
          <h2 className='bg-muted/60 px-3 py-2 text-sm font-medium'>
            {windowId === null
              ? t('capturePreview.unknownWindow')
              : t('capturePreview.window', undefined, {
                  number: String(index + 1),
                })}
          </h2>
          <ul className='divide-y'>
            {tabs.map((row) => (
              <li
                key={row.key}
                className='flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm'
              >
                <PreviewRow row={row} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  )
}

const PreviewDetails = ({ preview }: { preview: CapturePreview }) => {
  const { t } = useI18n()
  return (
    <>
      <dl className='grid grid-cols-2 gap-2 text-sm'>
        {(
          [
            ['included', 'capturePreview.included'],
            ['excluded', 'capturePreview.excluded'],
          ] as const
        ).map(([count, key]) => (
          <div
            key={count}
            className='flex items-baseline justify-between gap-2 rounded-md bg-muted px-2.5 py-2 sm:px-3'
          >
            <dt className='min-w-0 text-xs text-foreground'>{t(key)}</dt>
            <dd className='text-xl font-semibold tabular-nums'>
              {preview[count]}
            </dd>
          </div>
        ))}
        <div className='col-span-2 flex items-baseline gap-1.5 px-1 text-xs text-muted-foreground'>
          <dt>{t('capturePreview.close')}</dt>
          <dd className='font-medium text-foreground tabular-nums'>
            {preview.close}
          </dd>
        </div>
      </dl>
      {preview.included === 0 && (
        <p className='text-sm'>{t('capturePreview.empty')}</p>
      )}
      {preview.rows.length > 0 && <PreviewList rows={preview.rows} />}
    </>
  )
}

const PreviewStatus = ({
  state,
}: {
  state: Exclude<PreviewState, { status: 'ready' }>
}) => {
  const { t } = useI18n()
  if (state.status === 'done') {
    const { saved, failed, skipped, closed } = state.result
    return (
      <output className='rounded-lg bg-muted p-3 text-sm'>
        {t('capturePreview.result', undefined, {
          saved: String(saved),
          failed: String(failed),
          skipped: String(skipped),
          closed: String(closed),
        })}
      </output>
    )
  }
  if (state.status === 'loading' || state.status === 'saving') {
    return (
      <output className='text-sm'>
        {t(
          state.status === 'saving'
            ? 'capturePreview.saving'
            : 'common.loading',
        )}
      </output>
    )
  }
  return (
    <p role='alert' className='text-sm'>
      {t(
        state.status === 'error'
          ? 'capturePreview.error'
          : 'capturePreview.unavailable',
      )}
    </p>
  )
}

type Decision = Exclude<CapturePreviewMessage['command'], 'read' | 'cancel'>

const usePreviewWorkflow = () => {
  const [state, setState] = useState<PreviewState>({ status: 'loading' })
  const inFlight = useRef(false)
  const reviewing = state.status === 'loading' || state.status === 'ready'
  const saving = state.status === 'saving'
  useEffect(() => {
    let active = true
    void requestPreview('read').then((response) => {
      if (active && !inFlight.current) {
        setState(response)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const save = useCallback(async (decision: Decision) => {
    if (!inFlight.current) {
      inFlight.current = true
      setState({ status: 'saving' })
      setState(await requestPreview(decision))
      inFlight.current = false
    }
  }, [])

  const dismiss = useCallback(async () => {
    if (inFlight.current) {
      return
    }
    inFlight.current = true
    if (reviewing) {
      await requestPreview('cancel')
    }
    try {
      await dismissPreview()
    } catch {
      setState({ status: 'error' })
    } finally {
      inFlight.current = false
    }
  }, [reviewing])

  return { state, reviewing, saving, save, dismiss }
}

const PreviewActions = ({
  preview,
  dismiss,
  save,
  buttonRef,
  saved,
  reviewing,
}: {
  preview: CapturePreview | undefined
  dismiss: () => Promise<void>
  save: (decision: Decision) => Promise<void>
  buttonRef: React.RefObject<HTMLButtonElement | null>
  saved: boolean
  reviewing: boolean
}) => {
  const { t } = useI18n()
  const onDismiss = useCallback(() => {
    void dismiss()
  }, [dismiss])
  const onSaveOnly = useCallback(() => {
    void save('saveOnly')
  }, [save])
  const onSaveAndClose = useCallback(() => {
    void save('saveAndClose')
  }, [save])

  return (
    <footer className='flex flex-wrap justify-end gap-2'>
      <Button
        ref={buttonRef}
        type='button'
        variant='outline'
        onClick={onDismiss}
      >
        {t(reviewing ? 'common.cancel' : 'common.close')}
      </Button>
      {preview && (
        <>
          <Button
            type='button'
            variant='secondary'
            disabled={preview.included === 0}
            onClick={onSaveOnly}
          >
            {t('capturePreview.saveOnly')}
          </Button>
          <Button
            type='button'
            disabled={preview.close === 0}
            onClick={onSaveAndClose}
          >
            {t('capturePreview.saveAndClose')}
          </Button>
        </>
      )}
      {saved && (
        <Button asChild>
          <a href={browser.runtime.getURL('/saved-tabs.html')}>
            {t('background.contextMenu.openSavedTabs')}
          </a>
        </Button>
      )}
    </footer>
  )
}

const preventOutsideInteraction = (event: Event) => {
  event.preventDefault()
}

export const CapturePreviewDialog = () => {
  const { t } = useI18n()
  const { state, reviewing, saving, save, dismiss } = usePreviewWorkflow()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const title = t('capturePreview.title')
  const preview = state.status === 'ready' ? state.preview : undefined

  useEffect(() => {
    document.title = `${title} | TABBIN`
  }, [title])

  useEffect(() => {
    if (saving) {
      titleRef.current?.focus()
    } else if (!reviewing) {
      buttonRef.current?.focus()
    }
  }, [reviewing, saving])

  const onOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        void dismiss()
      }
    },
    [dismiss],
  )
  const focusCancel = useCallback((event: Event) => {
    event.preventDefault()
    buttonRef.current?.focus()
  }, [])
  const description =
    preview?.scope === 'saveAllWindowsTabs'
      ? t('capturePreview.allWindowsDescription')
      : t('capturePreview.windowDescription')

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className='flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-2xl flex-col gap-4 rounded-xl p-4 sm:p-6 [&>[data-slot=dialog-close]]:hidden'
        onInteractOutside={preventOutsideInteraction}
        onOpenAutoFocus={focusCancel}
      >
        <header className='space-y-1.5'>
          <DialogTitle ref={titleRef} tabIndex={-1}>
            {state.status === 'done' ? t('capturePreview.complete') : title}
          </DialogTitle>
          <DialogDescription className={preview ? undefined : 'sr-only'}>
            {preview ? description : title}
          </DialogDescription>
        </header>
        {state.status === 'ready' ? (
          <PreviewDetails preview={state.preview} />
        ) : (
          <PreviewStatus state={state} />
        )}
        {!saving && (
          <PreviewActions
            buttonRef={buttonRef}
            dismiss={dismiss}
            preview={preview}
            reviewing={reviewing}
            save={save}
            saved={state.status === 'done' && state.result.saved > 0}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
