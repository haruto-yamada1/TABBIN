// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getDefaultAnalyticsQuery } from '@/contexts/analytics/application/queries/analyticsPresentationQuery'
import type { AnalyticsQuery } from '@/contexts/analytics/application/queries/analyticsPresentationQuery'

vi.mock('@/features/i18n/context/I18nProvider', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

import { AnalyticsSidebar } from './AnalyticsSidebar'

const Harness = ({ onApply }: { onApply: (query: AnalyticsQuery) => void }) => {
  const [query, setQuery] = useState(getDefaultAnalyticsQuery)

  return (
    <AnalyticsSidebar
      analyticsChartTypeOptions={[]}
      analyticsGroupByOptions={[]}
      onApplyQuery={(nextQuery) => {
        onApply(nextQuery)
        setQuery(nextQuery)
      }}
      onDeleteView={vi.fn()}
      onResetQuery={vi.fn()}
      onSaveView={vi.fn()}
      onViewNameChange={vi.fn()}
      query={query}
      savedViews={[]}
      viewName=''
      viewNameError={null}
    />
  )
}

const renderLimitInput = () => {
  const onApply = vi.fn()
  render(<Harness onApply={onApply} />)
  const input = screen.getByRole<HTMLInputElement>('spinbutton', {
    name: 'analytics.limitLabel',
  })
  return { input, onApply }
}

class ResizeObserverStub {
  disconnect = vi.fn()
  observe = vi.fn()
  unobserve = vi.fn()
}

describe('AnalyticsSidebar の表示件数欄', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('空にして打ち直せ、空の間は条件を変えない', async () => {
    const user = userEvent.setup()
    const { input, onApply } = renderLimitInput()

    await user.clear(input)
    expect(input).toHaveValue(null)
    expect(onApply).not.toHaveBeenCalled()

    await user.type(input, '25')

    expect(input).toHaveValue(25)
    expect(onApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 25 }),
    )
  })

  it('空のまま欄を離れると元の件数に戻る', async () => {
    const user = userEvent.setup()
    const { input, onApply } = renderLimitInput()

    await user.clear(input)
    await user.tab()

    expect(input).toHaveValue(getDefaultAnalyticsQuery().limit)
    expect(onApply).not.toHaveBeenCalled()
  })
})
