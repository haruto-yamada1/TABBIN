import type { Meta, StoryObj } from '@storybook/react'

import { MemoryI18nProvider } from '@/features/i18n/context/MemoryI18nProvider'

import { AiChartPointList } from './AiChartPointList'

const createSpec = (labels: string[]) => ({
  data: labels.map((label, index) => ({
    count: labels.length - index,
    label,
  })),
  series: [{ colorToken: 'chart-1', dataKey: 'count', label: 'Saved count' }],
  title: 'Saved count by domain',
  type: 'bar' as const,
  xKey: 'label',
})

const meta = {
  args: {
    onChartPointClick: () => {},
    spec: createSpec(['docs.example.com', 'github.com']),
  },
  component: AiChartPointList,
  render: (args) => (
    <MemoryI18nProvider>
      <div className='max-w-md'>
        <AiChartPointList {...args} />
      </div>
    </MemoryI18nProvider>
  ),
  title: 'Features/AiChat/AiChartPointList',
} satisfies Meta<typeof AiChartPointList>

type Story = StoryObj<typeof AiChartPointList>

export const SavedCountByDomain: Story = {}

export const ManyLongNames: Story = {
  args: {
    spec: createSpec(
      Array.from(
        { length: 8 },
        (_, index) =>
          `very-long-subdomain-name-${index}.documentation.example.com`,
      ),
    ),
  },
}

export default meta
