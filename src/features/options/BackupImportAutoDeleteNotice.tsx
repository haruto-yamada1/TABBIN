import { Clock } from 'lucide-react'
import { useCallback, useId } from 'react'
import type { ChangeEvent } from 'react'

import {
  EXPIRED_URL_RECOVERY_DAYS,
  MAX_EXPIRED_URL_RECOVERY_COUNT,
} from '@/app/composition/expiredUrlRecovery'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useI18n } from '@/features/i18n/context/I18nProvider'

/** 取り込み直後に消える URL の件数を示し、自動削除を止めるかを選べるようにする。 */
export const BackupImportAutoDeleteNotice = ({
  expiringCount,
  allowImmediateExpiry,
  onAllowImmediateExpiryChange,
  disabled,
}: {
  readonly expiringCount: number
  readonly allowImmediateExpiry: boolean
  readonly onAllowImmediateExpiryChange: (allow: boolean) => void
  readonly disabled: boolean
}) => {
  const { t } = useI18n()
  const descriptionId = useId()
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onAllowImmediateExpiryChange(!event.target.checked)
    },
    [onAllowImmediateExpiryChange],
  )
  return (
    <Alert>
      <Clock className='size-4' />
      <AlertTitle className='leading-snug'>
        {t('options.importExport.autoDeleteNoticeTitle', undefined, {
          count: String(expiringCount),
        })}
      </AlertTitle>
      <AlertDescription className='space-y-1.5'>
        <label className='flex items-center gap-2'>
          <input
            type='checkbox'
            checked={!allowImmediateExpiry}
            disabled={disabled}
            onChange={handleChange}
            aria-describedby={descriptionId}
          />
          {t('options.importExport.pauseAutoDelete')}
        </label>
        <p id={descriptionId} className='text-xs text-muted-foreground'>
          {allowImmediateExpiry
            ? t('options.importExport.keepAutoDeleteDescription', undefined, {
                days: String(EXPIRED_URL_RECOVERY_DAYS),
                max: MAX_EXPIRED_URL_RECOVERY_COUNT.toLocaleString(),
              })
            : t('options.importExport.pauseAutoDeleteDescription')}
        </p>
      </AlertDescription>
    </Alert>
  )
}
