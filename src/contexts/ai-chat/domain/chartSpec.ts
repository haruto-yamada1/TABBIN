import type { AiChatToolTraceLike } from '@/contexts/ai-chat/domain/toolTrace'

/** AI チャート種別。protocol 型と構造互換の Domain 表現。 */
export type AiChartType = 'area' | 'bar' | 'line' | 'pie' | 'radar'

/** AI チャート軸の値形式。 */
export type AiChartAxisFormat = 'count' | 'date' | 'label' | 'percent'

/** AI チャートの系列。 */
export type AiChartSeries = {
  colorToken: string
  dataKey: string
  label: string
}

/** AI チャートのデータ点。 */
export type AiChartDatum = Record<string, number | string | null>

/** AI チャート仕様。tool 出力から検証して取り出す対象。 */
export type AiChartSpec = {
  categoryKey?: string
  data: AiChartDatum[]
  description?: string
  emptyMessage?: string
  series: AiChartSeries[]
  showLegend?: boolean
  stacked?: boolean
  title: string
  type: AiChartType
  valueFormat?: AiChartAxisFormat
  xKey?: string
}

const aiChartTypeValues = [
  'area',
  'bar',
  'line',
  'pie',
  'radar',
] as const satisfies readonly AiChartType[]
const aiChartTypes: ReadonlySet<string> = new Set(aiChartTypeValues)

const aiChartAxisFormatValues = [
  'count',
  'date',
  'label',
  'percent',
] as const satisfies readonly AiChartAxisFormat[]
const aiChartAxisFormats: ReadonlySet<string> = new Set(aiChartAxisFormatValues)

const isRecordLike = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isAiChartType = (value: unknown): value is AiChartType =>
  typeof value === 'string' && aiChartTypes.has(value)

const isAiChartAxisFormat = (value: unknown): value is AiChartAxisFormat =>
  typeof value === 'string' && aiChartAxisFormats.has(value)

const isChartDatum = (value: unknown): value is AiChartDatum => {
  if (!isRecordLike(value)) {
    return false
  }
  return Object.values(value).every(
    (item) =>
      typeof item === 'number' || typeof item === 'string' || item === null,
  )
}

const isChartSeries = (value: unknown): value is AiChartSeries => {
  if (!isRecordLike(value)) {
    return false
  }
  return (
    typeof Reflect.get(value, 'colorToken') === 'string' &&
    typeof Reflect.get(value, 'dataKey') === 'string' &&
    typeof Reflect.get(value, 'label') === 'string'
  )
}

const hasOptionalStringProperty = (
  value: Record<string, unknown>,
  key: string,
): boolean => {
  const item: unknown = Reflect.get(value, key)
  return item === undefined || typeof item === 'string'
}

const hasOptionalBooleanProperty = (
  value: Record<string, unknown>,
  key: string,
): boolean => {
  const item: unknown = Reflect.get(value, key)
  return item === undefined || typeof item === 'boolean'
}

const hasValidOptionalChartProperties = (
  value: Record<string, unknown>,
): boolean => {
  const valueFormat: unknown = Reflect.get(value, 'valueFormat')

  return (
    hasOptionalStringProperty(value, 'categoryKey') &&
    hasOptionalStringProperty(value, 'description') &&
    hasOptionalStringProperty(value, 'emptyMessage') &&
    hasOptionalBooleanProperty(value, 'showLegend') &&
    hasOptionalBooleanProperty(value, 'stacked') &&
    (valueFormat === undefined || isAiChartAxisFormat(valueFormat)) &&
    hasOptionalStringProperty(value, 'xKey')
  )
}

/** 未信頼な tool 出力がチャート仕様として安全な構造か検証する。 */
export const isChartSpec = (value: unknown): value is AiChartSpec => {
  if (!isRecordLike(value)) {
    return false
  }

  const title: unknown = Reflect.get(value, 'title')
  const type: unknown = Reflect.get(value, 'type')
  const data: unknown = Reflect.get(value, 'data')
  const series: unknown = Reflect.get(value, 'series')

  return (
    typeof title === 'string' &&
    isAiChartType(type) &&
    Array.isArray(data) &&
    data.every(isChartDatum) &&
    Array.isArray(series) &&
    series.every(isChartSeries) &&
    hasValidOptionalChartProperties(value)
  )
}

const hasValidSeries = (spec: AiChartSpec): boolean =>
  spec.series.length > 0 &&
  spec.series.every(
    (item) =>
      typeof item.colorToken === 'string' &&
      item.colorToken.length > 0 &&
      typeof item.dataKey === 'string' &&
      item.dataKey.length > 0 &&
      typeof item.label === 'string' &&
      item.label.length > 0,
  )

const hasUsableData = (spec: AiChartSpec): boolean =>
  spec.data.some((datum) =>
    spec.series.some((series) => Number.isFinite(datum[series.dataKey])),
  )

/** 画面に描画できるチャートか。データのないチャートは何も表示されない。 */
export const isRenderableChartSpec = (spec: AiChartSpec): boolean =>
  typeof spec.title === 'string' &&
  spec.title.length > 0 &&
  Array.isArray(spec.data) &&
  hasValidSeries(spec) &&
  hasUsableData(spec)

const getChartSpecsFromOutput = (output: unknown): AiChartSpec[] => {
  if (!isRecordLike(output)) {
    return []
  }

  const chartSpecs: unknown = Reflect.get(output, 'chartSpecs')
  if (!Array.isArray(chartSpecs)) {
    return []
  }

  return chartSpecs.filter(isChartSpec)
}

/** tool トレース群の出力から有効なチャート仕様だけを取り出す。 */
export const getChartsFromToolTraces = (
  toolTraces: AiChatToolTraceLike[],
): AiChartSpec[] =>
  toolTraces.flatMap((toolTrace) => getChartSpecsFromOutput(toolTrace.output))

const CHART_REQUEST_PATTERN =
  /円グラフ|棒グラフ|線グラフ|レーダー|グラフ|チャート|割合|比率|構成|ジャンル|カテゴリ|傾向/u

/** prompt がチャート表示を求めているかを判定する。 */
export const shouldFallbackToInterestCharts = (prompt: string): boolean =>
  CHART_REQUEST_PATTERN.test(prompt)
