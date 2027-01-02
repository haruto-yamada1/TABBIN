import { useCallback, useMemo } from 'react'

import { Button } from '@/components/ui/button'
import { getAiChartPoints } from '@/features/ai-chat/components/aiChartPoints'
import type {
  AiChartPoint,
  AiChartPointSelection,
} from '@/features/ai-chat/components/aiChartPoints'
import type { AiChartSpec } from '@/features/ai-chat/types'
import { useI18n } from '@/features/i18n/context/I18nProvider'

const AiChartPointButton = ({
  onChartPointClick,
  point,
  spec,
}: {
  onChartPointClick: (selection: AiChartPointSelection) => void
  point: AiChartPoint
  spec: AiChartSpec
}) => {
  const handleClick = useCallback(() => {
    onChartPointClick({
      label: point.label,
      seriesKey: point.seriesKey,
      shouldFocusDetail: true,
      spec,
      ...(point.value !== undefined ? { value: point.value } : {}),
    })
  }, [onChartPointClick, point, spec])

  return (
    <Button
      className='h-auto max-w-full text-left wrap-anywhere whitespace-normal'
      onClick={handleClick}
      size='sm'
      type='button'
      variant='outline'
    >
      {point.valueText}
    </Button>
  )
}

/** グラフの項目をキーボードと読み上げで選ぶためのボタン一覧。 */
const AiChartPointList = ({
  onChartPointClick,
  spec,
}: {
  onChartPointClick: (selection: AiChartPointSelection) => void
  spec: AiChartSpec
}) => {
  const { t } = useI18n()
  const points = useMemo(() => getAiChartPoints(spec), [spec])

  if (points.length === 0) {
    return null
  }

  return (
    <details className='text-sm'>
      <summary className='w-fit cursor-pointer rounded-md px-1 py-1 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'>
        {t('analytics.chartPoints.summary')}
      </summary>
      <ul
        aria-label={t('analytics.chartPoints.listAria', undefined, {
          title: spec.title,
        })}
        className='mt-2 flex max-h-32 flex-wrap gap-2 overflow-y-auto p-1'
      >
        {points.map((point) => (
          <li className='max-w-full' key={point.key}>
            <AiChartPointButton
              onChartPointClick={onChartPointClick}
              point={point}
              spec={spec}
            />
          </li>
        ))}
      </ul>
    </details>
  )
}

export { AiChartPointList }
