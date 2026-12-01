export type AiChartType = 'area' | 'bar' | 'line' | 'pie' | 'radar'

export type AiChartAxisFormat = 'count' | 'date' | 'label' | 'percent'

export type AiChartSeries = {
  colorToken: string
  dataKey: string
  label: string
}

export type AiChartDatum = Record<string, number | string | null>

export type AiChartSpec = {
  type: AiChartType
  title: string
  data: AiChartDatum[]
  series: AiChartSeries[]
  categoryKey?: string
  description?: string
  emptyMessage?: string
  showLegend?: boolean
  stacked?: boolean
  valueFormat?: AiChartAxisFormat
  xKey?: string
}

