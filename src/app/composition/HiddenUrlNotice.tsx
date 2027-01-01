import { useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import type { HiddenSavedUrl } from '@/contexts/saved-tabs/application/ports/BackgroundSavedTabsDataPlanePort'
import { useI18n } from '@/features/i18n/context/I18nProvider'

const MAX_LISTED_URLS = 50

type HiddenUrlRecovery = {
  readonly listHiddenUrls: () => Promise<readonly HiddenSavedUrl[]>
  readonly relistHiddenUrls: (ids: readonly string[]) => Promise<number>
}

const loadProductionRecovery = async (): Promise<HiddenUrlRecovery> =>
  import('./hiddenUrlRecovery')

type NoticeState =
  | { readonly kind: 'closed' }
  | {
      readonly kind: 'found'
      readonly status: 'idle' | 'pending' | 'error'
      readonly urls: readonly HiddenSavedUrl[]
    }
  | { readonly kind: 'relisted'; readonly count: number }

/**
 * 保存されているのに一覧に出ない URL を知らせ、利用者の操作で一覧へ戻す (#1361)。
 * 保存データは読める状態なので、閉じればそのまま使い続けられる。
 */
export const HiddenUrlNotice = ({
  loadRecovery = loadProductionRecovery,
}: {
  readonly loadRecovery?: () => Promise<HiddenUrlRecovery>
}) => {
  const { t } = useI18n()
  const [notice, setNotice] = useState<NoticeState>({ kind: 'closed' })

  useEffect(() => {
    let isActive = true
    void loadRecovery()
      .then(async ({ listHiddenUrls }) => listHiddenUrls())
      .then((urls) => {
        if (isActive && urls.length > 0) {
          setNotice({ kind: 'found', status: 'idle', urls })
        }
      })
      .catch(() => {
        // 保存データを読めない場合は、復旧画面が別に知らせる。
      })
    return () => {
      isActive = false
    }
  }, [loadRecovery])

  const close = useCallback((): void => {
    setNotice({ kind: 'closed' })
  }, [])

  const relist = useCallback((): void => {
    if (notice.kind !== 'found') {
      return
    }
    const { urls } = notice
    setNotice({ kind: 'found', status: 'pending', urls })
    void loadRecovery()
      .then(async ({ relistHiddenUrls }) =>
        relistHiddenUrls(urls.map(({ id }) => id)),
      )
      .then((count) => {
        // 別の画面が先に戻していれば、ここで戻したものはない。
        setNotice(count > 0 ? { count, kind: 'relisted' } : { kind: 'closed' })
      })
      .catch(() => {
        setNotice({ kind: 'found', status: 'error', urls })
      })
  }, [loadRecovery, notice])

  if (notice.kind === 'closed') {
    return null
  }

  return (
    <section
      aria-label={t('hiddenUrlNotice.label')}
      className='fixed inset-x-4 top-4 z-100 mx-auto flex max-w-3xl flex-col gap-3 rounded-lg border border-border bg-background p-4 text-foreground shadow-lg'
    >
      {notice.kind === 'found' ? (
        <>
          <output className='block'>
            <span className='block text-base font-semibold'>
              {t('hiddenUrlNotice.title', undefined, {
                count: String(notice.urls.length),
              })}
            </span>
            <span className='block text-sm text-foreground/80'>
              {t('hiddenUrlNotice.description')}
            </span>
          </output>
          <details className='rounded-md border border-border/60 p-2 text-sm'>
            <summary className='cursor-pointer'>
              {t('hiddenUrlNotice.showUrls')}
            </summary>
            <ul className='mt-2 max-h-48 space-y-2 overflow-y-auto [overflow-wrap:anywhere]'>
              {notice.urls
                .slice(0, MAX_LISTED_URLS)
                .map(({ id, title, url }) => (
                  <li key={id}>
                    <span className='block'>{title || url}</span>
                    {title ? (
                      <span className='block text-xs text-muted-foreground'>
                        {url}
                      </span>
                    ) : null}
                  </li>
                ))}
            </ul>
            {notice.urls.length > MAX_LISTED_URLS ? (
              <p className='mt-2 text-muted-foreground'>
                {t('hiddenUrlNotice.moreUrls', undefined, {
                  count: String(notice.urls.length - MAX_LISTED_URLS),
                })}
              </p>
            ) : null}
          </details>
          {notice.status === 'error' ? (
            <p className='text-sm text-destructive' role='alert'>
              {t('hiddenUrlNotice.failed')}
            </p>
          ) : null}
          <div className='flex flex-wrap justify-end gap-2'>
            <Button
              disabled={notice.status === 'pending'}
              onClick={close}
              type='button'
              variant='outline'
            >
              {t('hiddenUrlNotice.later')}
            </Button>
            <Button
              disabled={notice.status === 'pending'}
              onClick={relist}
              type='button'
            >
              {t('hiddenUrlNotice.relist')}
            </Button>
          </div>
        </>
      ) : (
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <output className='text-sm'>
            {t('hiddenUrlNotice.relisted', undefined, {
              count: String(notice.count),
            })}
          </output>
          <Button onClick={close} type='button' variant='outline'>
            {t('common.close')}
          </Button>
        </div>
      )}
    </section>
  )
}
