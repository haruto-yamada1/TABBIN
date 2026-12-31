// @covers components/ui/native-select.tsx
import type { Meta, StoryObj } from '@storybook/react'

import { NativeSelect } from './native-select'

export default {
  args: { 'aria-label': '表示モード', defaultValue: 'domain' },
  component: NativeSelect,
  render: (args) => (
    <div className='w-72'>
      <NativeSelect {...args}>
        <option value='domain'>ドメインモード</option>
        <option value='custom'>カスタムモード</option>
      </NativeSelect>
    </div>
  ),
  title: 'UI/NativeSelect',
} satisfies Meta<typeof NativeSelect>

type Story = StoryObj<typeof NativeSelect>

export const NativeViewModeSelector: Story = {}

export const NativeViewModeSelectorDisabled: Story = {
  args: { disabled: true },
}
