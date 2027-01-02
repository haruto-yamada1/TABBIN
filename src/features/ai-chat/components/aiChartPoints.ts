import type { AiChartSpec } from '@/features/ai-chat/types'

type AiChartPointSelection = {
  label: string
  /** 項目の一覧から開いたときは true。開いた詳細へフォーカスを移す。 */
  shouldFocusDetail?: boolean
  seriesKey?: string
  spec: AiChartSpec
  value?: number
}

type AiChartPoint = {
  key: string
  label: string
  seriesKey: string
  value?: number
  valueText: string
}

const getChartCategoryKey = (spec: AiChartSpec): string =>
  spec.categoryKey || spec.xKey || 'label' // eslint-disable-line typescript/prefer-nullish-coalescing -- chain: empty string keys should fall through

const formatChartValue = (
  value: unknown,
  format?: AiChartSpec['valueFormat'],
) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    // eslint-disable-next-line typescript/no-base-to-string
    return String(value ?? '')
  }

  if (format === 'percent') {
    return `${Math.round(value)}%`
  }

  return value.toLocaleString()
}

/** グラフが描く項目。円グラフは先頭の系列だけを描く。 */
const getAiChartPoints = (spec: AiChartSpec): AiChartPoint[] => {
  const categoryKey = getChartCategoryKey(spec)
  const series = spec.type === 'pie' ? spec.series.slice(0, 1) : spec.series

  return spec.data.flatMap((datum, index) => {
    const label = datum[categoryKey]
    if (typeof label !== 'string' && typeof label !== 'number') {
      return []
    }

    return series.map((item) => {
      const value = datum[item.dataKey]
      const name =
        series.length > 1 ? `${label} / ${item.label}` : String(label)

      return {
        key: `${index}-${item.dataKey}`,
        label: String(label),
        seriesKey: item.dataKey,
        valueText:
          value === undefined || value === null
            ? name
            : `${name}: ${formatChartValue(value, spec.valueFormat)}`,
        ...(typeof value === 'number' ? { value } : {}),
      }
    })
  })
}

export type { AiChartPoint, AiChartPointSelection }
export { formatChartValue, getAiChartPoints, getChartCategoryKey }
