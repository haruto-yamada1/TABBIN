import { describe, expect, it } from 'vitest'

import {
  getChartsFromToolTraces,
  isChartSpec,
  shouldFallbackToInterestCharts,
} from '@/contexts/ai-chat/domain/chartSpec'
import type { AiChatToolTraceLike } from '@/contexts/ai-chat/domain/toolTrace'

const validSpec = {
  data: [{ count: 2, label: 'a' }],
  series: [{ colorToken: 'chart-1', dataKey: 'count', label: '件数' }],
  title: 'chart',
  type: 'pie',
}

describe('isChartSpec', () => {
  it('有効な仕様と任意プロパティ付き仕様を通す', () => {
    expect(isChartSpec(validSpec)).toBe(true)
    expect(
      isChartSpec({
        ...validSpec,
        categoryKey: 'label',
        description: 'desc',
        emptyMessage: 'none',
        showLegend: true,
        stacked: false,
        type: 'bar',
        valueFormat: 'percent',
        xKey: 'label',
      }),
    ).toBe(true)
    expect(isChartSpec({ ...validSpec, data: [{ value: null }] })).toBe(true)
  })

  it('構造が不正な値を拒否する', () => {
    expect(isChartSpec(null)).toBe(false)
    expect(isChartSpec('chart')).toBe(false)
    expect(isChartSpec({ ...validSpec, title: 1 })).toBe(false)
    expect(isChartSpec({ ...validSpec, type: 'donut' })).toBe(false)
    expect(isChartSpec({ ...validSpec, data: 'nope' })).toBe(false)
    expect(isChartSpec({ ...validSpec, data: [{ ok: true }] })).toBe(false)
    expect(isChartSpec({ ...validSpec, data: [['x']] })).toBe(false)
    expect(isChartSpec({ ...validSpec, series: 'nope' })).toBe(false)
    expect(
      isChartSpec({
        ...validSpec,
        series: [{ colorToken: 'c', dataKey: 'count' }],
      }),
    ).toBe(false)
    expect(
      isChartSpec({
        ...validSpec,
        series: [{ colorToken: 1, dataKey: 'x', label: 'y' }],
      }),
    ).toBe(false)
  })

  it('任意プロパティの型が不正な値を拒否する', () => {
    expect(isChartSpec({ ...validSpec, categoryKey: 1 })).toBe(false)
    expect(isChartSpec({ ...validSpec, description: 1 })).toBe(false)
    expect(isChartSpec({ ...validSpec, emptyMessage: 1 })).toBe(false)
    expect(isChartSpec({ ...validSpec, showLegend: 'yes' })).toBe(false)
    expect(isChartSpec({ ...validSpec, stacked: 'yes' })).toBe(false)
    expect(isChartSpec({ ...validSpec, valueFormat: 'yen' })).toBe(false)
    expect(isChartSpec({ ...validSpec, xKey: 1 })).toBe(false)
  })
})

describe('getChartsFromToolTraces', () => {
  const trace = (output: unknown): AiChatToolTraceLike => ({
    input: {},
    output,
    state: 'output-available',
    title: 'tool',
    toolCallId: 'call-1',
    toolName: 'tool',
    type: 'dynamic-tool',
  })

  it('有効な chartSpecs だけを取り出す', () => {
    expect(
      getChartsFromToolTraces([
        trace({ chartSpecs: [validSpec, { bad: true }, null] }),
        trace({ chartSpecs: 'nope' }),
        trace('not-a-record'),
        trace(undefined),
      ]),
    ).toStrictEqual([validSpec])
  })
})

describe('shouldFallbackToInterestCharts', () => {
  it('チャート要求の prompt だけを判定する', () => {
    expect(shouldFallbackToInterestCharts('円グラフで見せて')).toBe(true)
    expect(shouldFallbackToInterestCharts('カテゴリの傾向は？')).toBe(true)
    expect(shouldFallbackToInterestCharts('一覧を見せて')).toBe(false)
  })
})
