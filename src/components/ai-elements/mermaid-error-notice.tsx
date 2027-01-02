import type { MermaidErrorComponentProps } from 'streamdown'

import { useI18nText } from '@/features/i18n/lib/useI18nText'

// Streamdown 標準のエラー表示は文言を差し替えられないため、同じ構成で置き換える。
export const MermaidErrorNotice = ({
  chart,
  error,
  hasFallback,
  retry,
}: MermaidErrorComponentProps) => {
  const t = useI18nText()
  const message = t('markdown.mermaidErrorDetail', undefined, {
    message: error,
  })

  if (hasFallback) {
    return (
      <div className='mb-2 shrink-0 rounded-md bg-red-50 p-2'>
        <p className='font-mono text-xs text-red-700'>{message}</p>
        <button
          className='mt-1 cursor-pointer text-xs text-red-600 underline'
          onClick={retry}
          type='button'
        >
          {t('markdown.mermaidRetry')}
        </button>
      </div>
    )
  }

  return (
    <div className='rounded-md bg-red-50 p-4'>
      <p className='font-mono text-sm text-red-700'>{message}</p>
      <details className='mt-2'>
        <summary className='cursor-pointer text-xs text-red-600'>
          {t('markdown.mermaidShowCode')}
        </summary>
        <pre className='mt-2 overflow-x-auto rounded bg-red-100 p-2 text-xs text-red-800'>
          {chart}
        </pre>
      </details>
    </div>
  )
}
