import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AiChartSpec } from '@/features/ai-chat/types'
import { MemoryI18nProvider } from '@/features/i18n/context/MemoryI18nProvider'

const mocked = vi.hoisted(() => ({
  barProps: [] as Record<string, unknown>[],
  barChartProps: [] as Record<string, unknown>[],
  pieProps: [] as Record<string, unknown>[],
  tooltipProps: [] as Record<string, unknown>[],
  xAxisProps: [] as Record<string, unknown>[],
}))

vi.mock('recharts', () => {
  const passthrough = (testId: string) => {
    const Passthrough = ({ children }: { children?: React.ReactNode }) => (
      <div data-testid={testId}>{children}</div>
    )
    return Passthrough
  }

  return {
    Area: passthrough('area'),
    AreaChart: passthrough('area-chart'),
    Bar: (props: Record<string, unknown>) => {
      mocked.barProps.push(props)

      return <div data-testid='bar' />
    },
    BarChart: (props: Record<string, unknown>) => {
      mocked.barChartProps.push(props)

      return (
        <div data-testid='bar-chart'>{props.children as React.ReactNode}</div>
      )
    },
    CartesianGrid: passthrough('cartesian-grid'),

    Cell: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    Line: passthrough('line'),
    LineChart: passthrough('line-chart'),
    Pie: (props: Record<string, unknown>) => {
      mocked.pieProps.push(props)

      return <div data-testid='pie' />
    },
    PieChart: passthrough('pie-chart'),
    PolarAngleAxis: passthrough('polar-angle-axis'),
    PolarGrid: passthrough('polar-grid'),
    Radar: passthrough('radar'),
    RadarChart: passthrough('radar-chart'),
    XAxis: (props: Record<string, unknown>) => {
      mocked.xAxisProps.push(props)

      return <div data-testid='x-axis' />
    },
    YAxis: passthrough('y-axis'),
  }
})

vi.mock('@/components/ui/chart', () => ({
  ChartContainer: ({
    children,
    className,
  }: {
    children?: React.ReactNode
    className?: string
  }) => (
    <div className={className} data-testid='chart-container'>
      {children}
    </div>
  ),
  ChartLegend: ({ content }: { content?: React.ReactNode }) => (
    <div data-testid='chart-legend'>{content}</div>
  ),
  ChartLegendContent: () => <div data-testid='chart-legend-content' />,
  ChartTooltip: (props: Record<string, unknown>) => {
    mocked.tooltipProps.push(props)

    return (
      <div data-testid='chart-tooltip'>{props.children as React.ReactNode}</div>
    )
  },
  ChartTooltipContent: () => <div data-testid='chart-tooltip-content' />,
}))

import { AiChartRenderer } from './AiChartRenderer'

const PIE_SPEC: AiChartSpec = {
  categoryKey: 'label',
  data: [
    { count: 3, label: 'Frontend' },
    { count: 1, label: 'AI' },
  ],
  description: '最近保存したカテゴリ比率',
  series: [
    {
      colorToken: 'chart-1',
      dataKey: 'count',
      label: '保存数',
    },
  ],
  title: 'よく保存しているカテゴリ',
  type: 'pie',
  valueFormat: 'count',
}

describe('AiChartRenderer', () => {
  afterEach(() => {
    cleanup()
    mocked.barChartProps.length = 0
    mocked.barProps.length = 0
    mocked.pieProps.length = 0
    mocked.tooltipProps.length = 0
    mocked.xAxisProps.length = 0
  })

  it('呼び出し側が枠を持つときは自分の枠を出さない', async () => {
    const { container, rerender } = render(
      <AiChartRenderer charts={[PIE_SPEC]} />,
    )
    await screen.findByTestId('pie')
    expect(container.innerHTML).toContain('border-border/70')

    rerender(<AiChartRenderer charts={[PIE_SPEC]} isFramed={false} />)
    expect(screen.getByText(PIE_SPEC.title)).toBeTruthy()
    expect(container.innerHTML).not.toContain('border-border/70')
  })

  it('棒が10件以下なら横軸の名前を間引かず、長い名前だけ省略する', async () => {
    const createBarSpec = (count: number): AiChartSpec => ({
      data: Array.from({ length: count }, (_, index) => ({
        count: index + 1,
        label: `domain-${index}`,
      })),
      series: [{ colorToken: 'chart-1', dataKey: 'count', label: '保存数' }],
      title: `ドメイン ${count} 件`,
      type: 'bar',
      xKey: 'label',
    })

    const { rerender } = render(
      <AiChartRenderer charts={[createBarSpec(10)]} />,
    )
    await screen.findByTestId('x-axis')
    const axis = mocked.xAxisProps.at(-1)
    expect(axis).toMatchObject({ angle: -45, interval: 0, textAnchor: 'end' })
    const format = axis?.tickFormatter as (value: unknown) => string
    expect(format('123456789012')).toBe('123456789012')
    expect(format('1234567890123')).toBe('123456789012…')
    expect(format('あいうえおか')).toBe('あいうえおか')
    expect(format('あいうえおかき')).toBe('あいうえおか…')

    rerender(<AiChartRenderer charts={[createBarSpec(11)]} />)
    await screen.findByText('ドメイン 11 件')
    await waitFor(() => {
      expect(mocked.xAxisProps.at(-1)).toMatchObject({
        interval: 'preserveStartEnd',
        minTickGap: 8,
      })
    })
    expect(mocked.xAxisProps.at(-1)).not.toHaveProperty('angle')
  })

  it('pie chart を描画する', async () => {
    render(<AiChartRenderer charts={[PIE_SPEC]} />)

    await expect(screen.findByTestId('pie')).resolves.toBeTruthy()
    await expect(screen.findByTestId('chart-tooltip')).resolves.toBeTruthy()
    expect(mocked.pieProps[0]?.data).toStrictEqual([
      {
        count: 3,
        fill: 'var(--chart-1)',
        label: 'Frontend',
      },
      {
        count: 1,
        fill: 'var(--chart-2)',
        label: 'AI',
      },
    ])
    expect(mocked.pieProps[0]?.dataKey).toBe('count')
    expect(mocked.pieProps[0]?.nameKey).toBe('label')
    expect(mocked.tooltipProps[0]?.cursor).toBe(false)
  })

  it('bar chart を描画する', async () => {
    const barSpec: AiChartSpec = {
      data: [
        { count: 4, label: '動画' },
        { count: 2, label: '記事' },
      ],
      series: [
        {
          colorToken: 'chart-1',
          dataKey: 'count',
          label: '保存数',
        },
      ],
      title: 'カテゴリ別の保存数',
      type: 'bar',
      valueFormat: 'count',
      xKey: 'label',
    }

    render(<AiChartRenderer charts={[barSpec]} />)

    await expect(screen.findByTestId('bar-chart')).resolves.toBeTruthy()
    await expect(screen.findByTestId('chart-tooltip')).resolves.toBeTruthy()
    expect(mocked.barChartProps[0]?.data).toStrictEqual(barSpec.data)
    expect(Object.hasOwn(mocked.barChartProps[0] ?? {}, 'onClick')).toBe(false)
    expect(Object.hasOwn(mocked.barProps[0] ?? {}, 'onClick')).toBe(false)
    expect(Object.hasOwn(mocked.barProps[0] ?? {}, 'stackId')).toBe(false)
    expect(screen.getByText('カテゴリ別の保存数')).toBeTruthy()
  })

  it('グラフ要素クリックを通知する', async () => {
    const handleChartPointClick = vi.fn()
    const barSpec: AiChartSpec = {
      data: [
        { count: 4, label: '動画' },
        { count: 2, label: '記事' },
      ],
      series: [
        {
          colorToken: 'chart-1',
          dataKey: 'count',
          label: '保存数',
        },
      ],
      title: 'カテゴリ別の保存数',
      type: 'bar',
      valueFormat: 'count',
      xKey: 'label',
    }

    render(
      <AiChartRenderer
        charts={[barSpec]}
        onChartPointClick={handleChartPointClick}
      />,
      { wrapper: MemoryI18nProvider },
    )

    await waitFor(() => {
      expect(mocked.barProps[0]?.onClick).toBeTypeOf('function')
    })
    const onClick = mocked.barProps[0]?.onClick as (
      datum: Record<string, unknown>,
    ) => void

    onClick({
      count: 4,
      label: '動画',
    })

    expect(handleChartPointClick).toHaveBeenCalledWith({
      label: '動画',
      seriesKey: 'count',
      spec: barSpec,
      value: 4,
    })
  })

  it('ツールチップが出ている位置のチャートクリックでも通知する', () => {
    const handleChartPointClick = vi.fn()
    const barSpec: AiChartSpec = {
      data: [
        { count: 4, label: '動画' },
        { count: 2, label: '記事' },
      ],
      series: [
        {
          colorToken: 'chart-1',
          dataKey: 'count',
          label: '保存数',
        },
      ],
      title: 'カテゴリ別の保存数',
      type: 'bar',
      valueFormat: 'count',
      xKey: 'label',
    }

    render(
      <AiChartRenderer
        charts={[barSpec]}
        onChartPointClick={handleChartPointClick}
      />,
      { wrapper: MemoryI18nProvider },
    )

    const onClick = mocked.barChartProps[0]?.onClick as
      | ((
          state: Record<string, unknown>,
          event?: Record<string, unknown>,
        ) => void)
      | undefined

    onClick?.({
      activeDataKey: 'count',
      activeLabel: '動画',
      isTooltipActive: true,
    })

    expect(handleChartPointClick).toHaveBeenCalledWith({
      label: '動画',
      seriesKey: 'count',
      spec: barSpec,
      value: 4,
    })
  })

  it('クリックを受け取らないグラフには、項目の一覧を出さない', async () => {
    render(<AiChartRenderer charts={[PIE_SPEC]} />)
    await screen.findByTestId('pie')

    expect(screen.queryByRole('group')).toBeNull()
    // 名前もキー操作も持たない扇のまとまりは、Tab の移動先にしない。
    expect(mocked.pieProps[0]?.rootTabIndex).toBe(-1)
  })

  it('項目の一覧から選ぶと、詳細へ移る指定を付けて通知する (#1282)', async () => {
    const handleChartPointClick = vi.fn()
    render(
      <AiChartRenderer
        charts={[PIE_SPEC]}
        onChartPointClick={handleChartPointClick}
      />,
      { wrapper: MemoryI18nProvider },
    )
    await screen.findByTestId('pie')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'AI: 1' }))

    expect(handleChartPointClick).toHaveBeenCalledWith({
      label: 'AI',
      seriesKey: 'count',
      shouldFocusDetail: true,
      spec: PIE_SPEC,
      value: 1,
    })
  })

  it('一覧はグラフが描く系列にそろえる（円グラフは先頭の系列だけ）', async () => {
    const comparison: AiChartSpec = {
      data: [{ custom: 2, domain: 3, label: 'docs' }],
      series: [
        { colorToken: 'chart-1', dataKey: 'domain', label: 'Domain mode' },
        { colorToken: 'chart-2', dataKey: 'custom', label: 'Custom mode' },
      ],
      title: 'モード比較',
      type: 'line',
      xKey: 'label',
    }
    const { rerender } = render(
      <AiChartRenderer charts={[comparison]} onChartPointClick={vi.fn()} />,
      { wrapper: MemoryI18nProvider },
    )
    const list = await screen.findByRole('list', {
      name: 'Items in モード比較',
    })
    expect(list.textContent).toBe('docs / Domain mode: 3docs / Custom mode: 2')

    const { xKey: _xKey, ...withoutAxis } = comparison
    rerender(
      <AiChartRenderer
        charts={[{ ...withoutAxis, type: 'pie' }]}
        onChartPointClick={vi.fn()}
      />,
    )
    await waitFor(() => {
      expect(
        screen.getByRole('list', { name: 'Items in モード比較' }).textContent,
      ).toBe('docs: 3')
    })
  })
})
