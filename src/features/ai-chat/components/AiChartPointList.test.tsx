import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AiChartSpec } from '@/features/ai-chat/types'
import { MemoryI18nProvider } from '@/features/i18n/context/MemoryI18nProvider'

import { AiChartPointList } from './AiChartPointList'
import { getAiChartPoints } from './aiChartPoints'

const spec: AiChartSpec = {
  data: [
    { count: 40, label: 'docs' },
    { count: null, label: 2026 },
    { count: 1, label: null },
  ],
  series: [{ colorToken: 'chart-1', dataKey: 'count', label: '割合' }],
  title: '割合',
  type: 'bar',
  valueFormat: 'percent',
  xKey: 'label',
}

describe('AiChartPointList', () => {
  afterEach(() => {
    cleanup()
  })

  it('名前のある項目を、グラフと同じ書式の値で並べる', () => {
    expect(getAiChartPoints(spec)).toStrictEqual([
      {
        key: '0-count',
        label: 'docs',
        seriesKey: 'count',
        value: 40,
        valueText: 'docs: 40%',
      },
      {
        key: '1-count',
        label: '2026',
        seriesKey: 'count',
        valueText: '2026',
      },
    ])
  })

  it('閉じた一覧を開くボタンと、項目ごとのボタンを出す', async () => {
    const handlePointClick = vi.fn()
    render(
      <AiChartPointList onChartPointClick={handlePointClick} spec={spec} />,
      { wrapper: MemoryI18nProvider },
    )

    expect(screen.getByRole('group')).toHaveProperty('open', false)
    const user = userEvent.setup()
    await user.click(screen.getByText('Open an item from a list'))
    expect(screen.getByRole('group')).toHaveProperty('open', true)
    await user.click(screen.getByRole('button', { name: 'docs: 40%' }))
    expect(handlePointClick).toHaveBeenCalledWith({
      label: 'docs',
      seriesKey: 'count',
      shouldFocusDetail: true,
      spec,
      value: 40,
    })
  })

  it('項目がなければ何も出さない', () => {
    render(
      <AiChartPointList
        onChartPointClick={vi.fn()}
        spec={{ ...spec, data: [] }}
      />,
      { wrapper: MemoryI18nProvider },
    )

    expect(screen.queryByRole('group')).toBeNull()
  })
})
