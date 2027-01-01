import { AlertCircle } from 'lucide-react'
import { useCallback, useState } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { BackupExportOmission } from '@/contexts/backup/public-api'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { formatOmissionLimit } from './backupExportLimits'

const PAGE_SIZE = 20

/** 上限を超えるためバックアップに含まれない項目と、その理由を示す。 */
export const BackupExportOmissionNotice = ({
  omissions,
}: {
  readonly omissions: readonly BackupExportOmission[]
}) => {
  const { t } = useI18n()
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(omissions.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const showPrevious = useCallback(() => {
    setPage(currentPage - 1)
  }, [currentPage])
  const showNext = useCallback(() => {
    setPage(currentPage + 1)
  }, [currentPage])

  return (
    <Alert>
      <AlertCircle className='size-4' />
      <AlertTitle className='leading-snug'>
        {t('options.importExport.omittedTitle', undefined, {
          count: omissions.length.toLocaleString(),
        })}
      </AlertTitle>
      <AlertDescription className='space-y-2'>
        <p className='text-xs text-muted-foreground'>
          {t('options.importExport.omittedDescription')}
        </p>
        <ul
          aria-label={t('options.importExport.omittedList')}
          className='max-h-40 divide-y overflow-y-auto pr-1'
        >
          {omissions
            .slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
            .map(({ collectionIds, detail, id, label, reason }) => (
              <li
                key={JSON.stringify([reason, id, collectionIds])}
                className='py-1.5 text-xs'
              >
                <p className='font-medium break-words'>{label || detail}</p>
                {label && detail ? (
                  <p className='truncate text-muted-foreground'>{detail}</p>
                ) : null}
                <p>
                  {t(`options.importExport.omitted.${reason}`, undefined, {
                    limit: formatOmissionLimit(reason),
                  })}
                </p>
              </li>
            ))}
        </ul>
        {pageCount > 1 && (
          <nav
            aria-label={t('options.importExport.omittedPages')}
            className='flex items-center gap-2'
          >
            <Button
              disabled={currentPage === 0}
              onClick={showPrevious}
              size='sm'
              variant='outline'
            >
              {t('options.importExport.previousPage')}
            </Button>
            <span className='text-xs'>
              {currentPage + 1} / {pageCount}
            </span>
            <Button
              disabled={currentPage + 1 >= pageCount}
              onClick={showNext}
              size='sm'
              variant='outline'
            >
              {t('options.importExport.nextPage')}
            </Button>
          </nav>
        )}
      </AlertDescription>
    </Alert>
  )
}
