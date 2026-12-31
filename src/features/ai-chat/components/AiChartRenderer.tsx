import type { ReactNode } from 'react'
import { useCallback } from 'react'

import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import type { ChartConfig } from '@/components/ui/chart'
import type { AiChartSeries, AiChartSpec } from '@/features/ai-chat/types'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  XAxis,
  YAxis,
} from '@/lib/lazy-recharts'
import { cn } from '@/lib/utils'

type AiChartPointSelection = {
  label: string
  seriesKey?: string
  spec: AiChartSpec
  value?: number
}

const PIE_CHART_COLOR_TOKENS = [
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
] as const

// 棒が少ないうちは名前を斜めにして全件見せ、多いときは間引く。
const MAX_BARS_WITH_ALL_LABELS = 10
// 半角を1、全角を2と数えた幅。斜めの名前が凡例へ重ならない上限。
const MAX_AXIS_LABEL_WIDTH = 12

const shouldShowAllAxisLabels = (spec: AiChartSpec): boolean =>
  spec.type === 'bar' && spec.data.length <= MAX_BARS_WITH_ALL_LABELS

const truncateAxisLabel = (value: unknown): string => {
  let label = ''
  let width = 0
  for (const character of String(value)) {
    width += /[ -~]/.test(character) ? 1 : 2
    if (width > MAX_AXIS_LABEL_WIDTH) {
      return `${label}…`
    }
    label += character
  }
  return label
}

const getChartColor = (colorToken: string) => `var(--${colorToken})`

const createChartConfig = (series: AiChartSeries[]): ChartConfig =>
  Object.fromEntries(
    series.map((item) => [
      item.dataKey,
      {
        color: getChartColor(item.colorToken),
        label: item.label,
      },
    ]),
  )

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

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
    spec.series.some((series) => isFiniteNumber(datum[series.dataKey])),
  )

const isRenderableChartSpec = (spec: AiChartSpec): boolean =>
  typeof spec.title === 'string' &&
  spec.title.length > 0 &&
  Array.isArray(spec.data) &&
  hasValidSeries(spec) &&
  hasUsableData(spec)

const formatChartValue = (
  value: unknown,
  format?: AiChartSpec['valueFormat'],
) => {
  if (!isFiniteNumber(value)) {
    // eslint-disable-next-line typescript/no-base-to-string
    return String(value ?? '')
  }

  if (format === 'percent') {
    return `${Math.round(value)}%`
  }

  return value.toLocaleString()
}

const ChartLegendBlock = ({
  nameKey,
  shouldShowLegend,
}: {
  nameKey?: string
  shouldShowLegend: boolean
}) =>
  shouldShowLegend ? (
    <ChartLegend
      content={
        /* eslint-disable react-perf/jsx-no-jsx-as-prop -- Recharts <ChartLegend content={...}> は function-as-child API */
        <ChartLegendContent {...(nameKey !== undefined ? { nameKey } : {})} />
      }
    />
  ) : null

const createChartPointClickHandler = ({
  onChartPointClick,
  series,
  spec,
}: {
  onChartPointClick?: (selection: AiChartPointSelection) => void
  series: AiChartSeries
  spec: AiChartSpec
}) => {
  if (!onChartPointClick) {
    return undefined
  }

  return (...args: unknown[]) => {
    const datum = args[0]
    if (!datum || typeof datum !== 'object') {
      return
    }

    const labelKey = spec.categoryKey || spec.xKey || 'label' // eslint-disable-line typescript/prefer-nullish-coalescing -- chain: empty string keys should fall through
    const record: Record<string, unknown> = Object.fromEntries(
      Object.entries(datum),
    )
    const labelValue = record[labelKey]
    const value = record[series.dataKey]

    if (typeof labelValue !== 'string') {
      return
    }

    onChartPointClick({
      label: labelValue,
      seriesKey: series.dataKey,
      spec,
      ...(typeof value === 'number' ? { value } : {}),
    })
  }
}

const createTooltipChartClickHandler = ({
  onChartPointClick,
  primarySeries,
  spec,
}: {
  onChartPointClick?: (selection: AiChartPointSelection) => void
  primarySeries: AiChartSeries
  spec: AiChartSpec
}) => {
  if (!onChartPointClick) {
    return undefined
  }

  return (state: {
    activeDataKey?: unknown
    activeLabel?: unknown
    isTooltipActive?: unknown
  }) => {
    if (state.isTooltipActive !== true) {
      return
    }

    const labelKey = spec.categoryKey || spec.xKey || 'label' // eslint-disable-line typescript/prefer-nullish-coalescing -- chain: empty string keys should fall through
    const { activeLabel } = state
    if (typeof activeLabel !== 'string' && typeof activeLabel !== 'number') {
      return
    }

    const label = String(activeLabel)
    const seriesKey =
      typeof state.activeDataKey === 'string'
        ? state.activeDataKey
        : primarySeries.dataKey
    const matchingDatum = spec.data.find(
      (datum) => String(datum[labelKey] ?? '') === label,
    )
    const value = matchingDatum?.[seriesKey]

    onChartPointClick({
      label,
      seriesKey,
      spec,
      ...(typeof value === 'number' ? { value } : {}),
    })
  }
}

const getPieChartData = (spec: AiChartSpec) =>
  spec.data.map((datum, index) => ({
    ...datum,
    fill: getChartColor(
      PIE_CHART_COLOR_TOKENS[index % PIE_CHART_COLOR_TOKENS.length] ??
        PIE_CHART_COLOR_TOKENS[0],
    ),
  }))

const renderPieChart = ({
  categoryKey,
  onChartPointClick,
  primarySeries,
  shouldShowLegend,
  spec,
}: {
  categoryKey: string
  onChartPointClick?: (selection: AiChartPointSelection) => void
  primarySeries: AiChartSeries
  shouldShowLegend: boolean
  spec: AiChartSpec
}) => {
  const handleChartPointClick = createChartPointClickHandler({
    ...(onChartPointClick !== undefined ? { onChartPointClick } : {}),
    series: primarySeries,
    spec,
  })

  return (
    <PieChart>
      <ChartTooltipWithFormat valueFormat={spec.valueFormat} />
      <Pie
        data={getPieChartData(spec)}
        dataKey={primarySeries.dataKey}
        nameKey={categoryKey}
        outerRadius={80}
        {...(handleChartPointClick !== undefined
          ? { onClick: handleChartPointClick }
          : {})}
      />
      <ChartLegendBlock
        nameKey={categoryKey}
        shouldShowLegend={shouldShowLegend}
      />
    </PieChart>
  )
}

type CartesianChartRenderProps = {
  onChartPointClick?: (selection: AiChartPointSelection) => void
  primarySeries: AiChartSeries
  shouldShowLegend: boolean
  spec: AiChartSpec
}

type CartesianChartContentProps = {
  children: ReactNode
  shouldShowLegend: boolean
  spec: AiChartSpec
}

const CartesianChartContent = ({
  children,
  shouldShowLegend,
  spec,
}: CartesianChartContentProps) => (
  <>
    <CartesianGrid vertical={false} />
    <XAxis
      axisLine={false}
      tickLine={false}
      {...(shouldShowAllAxisLabels(spec)
        ? {
            angle: -45,
            height: 64,
            interval: 0 as const,
            textAnchor: 'end' as const,
            tickFormatter: truncateAxisLabel,
          }
        : { interval: 'preserveStartEnd' as const, minTickGap: 8 })}
      {...(spec.xKey !== undefined ? { dataKey: spec.xKey } : {})}
    />
    <YAxis axisLine={false} tickLine={false} />
    <ChartTooltipWithFormat valueFormat={spec.valueFormat} />
    <ChartLegendBlock shouldShowLegend={shouldShowLegend} />
    {children}
  </>
)

const BarChartRenderer = (props: CartesianChartRenderProps) => {
  const handleTooltipClick = createTooltipChartClickHandler({
    ...(props.onChartPointClick !== undefined
      ? { onChartPointClick: props.onChartPointClick }
      : {}),
    primarySeries: props.primarySeries,
    spec: props.spec,
  })

  return props.spec.xKey ? (
    <BarChart
      accessibilityLayer
      data={props.spec.data}
      {...(handleTooltipClick !== undefined
        ? { onClick: handleTooltipClick }
        : {})}
    >
      <CartesianChartContent
        shouldShowLegend={props.shouldShowLegend}
        spec={props.spec}
      >
        {props.spec.series.map((series) => {
          const handleChartPointClick = createChartPointClickHandler({
            ...(props.onChartPointClick !== undefined
              ? { onChartPointClick: props.onChartPointClick }
              : {}),
            series,
            spec: props.spec,
          })

          return (
            <Bar
              dataKey={series.dataKey}
              fill={getChartColor(series.colorToken)}
              radius={6}
              {...(handleChartPointClick !== undefined
                ? { onClick: handleChartPointClick }
                : {})}
              {...(props.spec.stacked ? { stackId: 'stack' } : {})}
              key={series.dataKey}
            />
          )
        })}
      </CartesianChartContent>
    </BarChart>
  ) : null
}

const LineChartRenderer = (props: CartesianChartRenderProps) => {
  const handleTooltipClick = createTooltipChartClickHandler({
    ...(props.onChartPointClick !== undefined
      ? { onChartPointClick: props.onChartPointClick }
      : {}),
    primarySeries: props.primarySeries,
    spec: props.spec,
  })

  return props.spec.xKey ? (
    <LineChart
      accessibilityLayer
      data={props.spec.data}
      {...(handleTooltipClick !== undefined
        ? { onClick: handleTooltipClick }
        : {})}
    >
      <CartesianChartContent
        shouldShowLegend={props.shouldShowLegend}
        spec={props.spec}
      >
        {props.spec.series.map((series) => (
          <Line
            dataKey={series.dataKey}
            dot={false}
            key={series.dataKey}
            stroke={getChartColor(series.colorToken)}
            strokeWidth={2}
            type='monotone'
          />
        ))}
      </CartesianChartContent>
    </LineChart>
  ) : null
}

const AreaChartRenderer = (props: CartesianChartRenderProps) => {
  const handleTooltipClick = createTooltipChartClickHandler({
    ...(props.onChartPointClick !== undefined
      ? { onChartPointClick: props.onChartPointClick }
      : {}),
    primarySeries: props.primarySeries,
    spec: props.spec,
  })

  return props.spec.xKey ? (
    <AreaChart
      accessibilityLayer
      data={props.spec.data}
      {...(handleTooltipClick !== undefined
        ? { onClick: handleTooltipClick }
        : {})}
    >
      <CartesianChartContent
        shouldShowLegend={props.shouldShowLegend}
        spec={props.spec}
      >
        {props.spec.series.map((series) => (
          <Area
            dataKey={series.dataKey}
            fill={getChartColor(series.colorToken)}
            fillOpacity={0.3}
            stroke={getChartColor(series.colorToken)}
            strokeWidth={2}
            type='monotone'
            {...(props.spec.stacked ? { stackId: 'stack' } : {})}
            key={series.dataKey}
          />
        ))}
      </CartesianChartContent>
    </AreaChart>
  ) : null
}

const renderRadarChart = ({
  categoryKey,
  onChartPointClick,
  primarySeries,
  shouldShowLegend,
  spec,
}: {
  categoryKey: string
  onChartPointClick?: (selection: AiChartPointSelection) => void
  primarySeries: AiChartSeries
  shouldShowLegend: boolean
  spec: AiChartSpec
}) => {
  const handleTooltipClick = createTooltipChartClickHandler({
    ...(onChartPointClick !== undefined ? { onChartPointClick } : {}),
    primarySeries,
    spec,
  })

  return (
    <RadarChart
      accessibilityLayer
      data={spec.data}
      {...(handleTooltipClick !== undefined
        ? { onClick: handleTooltipClick }
        : {})}
    >
      <ChartTooltipWithFormat valueFormat={spec.valueFormat} />
      <ChartLegendBlock shouldShowLegend={shouldShowLegend} />
      <PolarGrid />
      <PolarAngleAxis dataKey={categoryKey} />
      {spec.series.map((series) => (
        <Radar
          dataKey={series.dataKey}
          fill={getChartColor(series.colorToken)}
          fillOpacity={0.25}
          key={series.dataKey}
          stroke={getChartColor(series.colorToken)}
        />
      ))}
    </RadarChart>
  )
}

const renderChartContent = ({
  categoryKey,
  onChartPointClick,
  primarySeries,
  shouldShowLegend,
  spec,
}: {
  categoryKey: string
  onChartPointClick?: (selection: AiChartPointSelection) => void
  primarySeries: AiChartSeries
  shouldShowLegend: boolean
  spec: AiChartSpec
}) => {
  switch (spec.type) {
    case 'pie': {
      return renderPieChart({
        categoryKey,
        primarySeries,
        shouldShowLegend,
        spec,
        ...(onChartPointClick !== undefined ? { onChartPointClick } : {}),
      })
    }
    case 'bar': {
      return (
        <BarChartRenderer
          primarySeries={primarySeries}
          shouldShowLegend={shouldShowLegend}
          spec={spec}
          {...(onChartPointClick !== undefined ? { onChartPointClick } : {})}
        />
      )
    }
    case 'line': {
      return (
        <LineChartRenderer
          primarySeries={primarySeries}
          shouldShowLegend={shouldShowLegend}
          spec={spec}
          {...(onChartPointClick !== undefined ? { onChartPointClick } : {})}
        />
      )
    }
    case 'area': {
      return (
        <AreaChartRenderer
          primarySeries={primarySeries}
          shouldShowLegend={shouldShowLegend}
          spec={spec}
          {...(onChartPointClick !== undefined ? { onChartPointClick } : {})}
        />
      )
    }
    case 'radar': {
      return renderRadarChart({
        categoryKey,
        primarySeries,
        shouldShowLegend,
        spec,
        ...(onChartPointClick !== undefined ? { onChartPointClick } : {}),
      })
    }
    default: {
      return null
    }
  }
}

const ChartTooltipWithFormat = ({
  valueFormat,
}: {
  valueFormat?: AiChartSpec['valueFormat']
}) => {
  const handleFormat = useCallback(
    (value: unknown) => formatChartValue(value, valueFormat),
    [valueFormat],
  )
  return (
    <ChartTooltip
      content={
        /* eslint-disable react-perf/jsx-no-jsx-as-prop -- Recharts <ChartTooltip content={...}> は function-as-child API */
        <ChartTooltipContent formatter={handleFormat} />
      }
      cursor={false}
    />
  )
}

const AiChart = ({
  isFramed,
  onChartPointClick,
  spec,
}: {
  isFramed: boolean
  onChartPointClick?: (selection: AiChartPointSelection) => void
  spec: AiChartSpec
}) => {
  const config = createChartConfig(spec.series)
  const primarySeries = spec.series[0]
  if (!primarySeries) {
    return null
  }
  const categoryKey = spec.categoryKey || spec.xKey || 'label' // eslint-disable-line typescript/prefer-nullish-coalescing -- chain: empty string keys should fall through
  const shouldShowLegend = spec.showLegend ?? spec.series.length > 1
  const chartContent = renderChartContent({
    categoryKey,
    primarySeries,
    shouldShowLegend,
    spec,
    ...(onChartPointClick !== undefined ? { onChartPointClick } : {}),
  })

  if (!chartContent) {
    return null
  }

  return (
    <section
      className={cn(
        'space-y-3',
        isFramed && 'rounded-lg border border-border/70 bg-background/70 p-3',
      )}
    >
      <div className='space-y-1'>
        <h3 className='text-sm font-medium'>{spec.title}</h3>
        {spec.description ? (
          <p className='text-xs text-muted-foreground'>{spec.description}</p>
        ) : null}
      </div>

      <div
        className={cn(
          'relative w-full overflow-visible',
          shouldShowAllAxisLabels(spec) ? 'h-72' : 'h-60',
        )}
      >
        <ChartContainer
          className='aspect-auto h-full w-full overflow-visible'
          config={config}
        >
          {chartContent}
        </ChartContainer>
      </div>
    </section>
  )
}

const AiChartRenderer = ({
  charts,
  isFramed = true,
  onChartPointClick,
}: {
  charts?: AiChartSpec[]
  /** 呼び出し側が枠を持つときは false にして、枠の二重表示を避ける。 */
  isFramed?: boolean
  onChartPointClick?: (selection: AiChartPointSelection) => void
}) => {
  const renderableCharts = (charts ?? []).filter(isRenderableChartSpec)

  if (renderableCharts.length === 0) {
    return null
  }

  return (
    <div className={isFramed ? 'space-y-3 pt-3' : 'space-y-6'}>
      {renderableCharts.map((spec) => (
        <AiChart
          isFramed={isFramed}
          spec={spec}
          {...(onChartPointClick !== undefined ? { onChartPointClick } : {})}
          key={`${spec.type}-${spec.title}`}
        />
      ))}
    </div>
  )
}

export type { AiChartPointSelection }
export { AiChartRenderer }
