// @covers components/KeyboardShortcutKeys.tsx
import type { Meta, StoryObj } from '@storybook/react'

import { KeyboardShortcutKeys } from './KeyboardShortcutKeys'

export default {
  component: KeyboardShortcutKeys,
  title: 'UI/KeyboardShortcutKeys',
} satisfies Meta<typeof KeyboardShortcutKeys>

type Story = StoryObj<typeof KeyboardShortcutKeys>

export const WithModifiers: Story = {
  args: { shortcut: 'previousChild' },
}

export const ControlOrCommand: Story = {
  args: { shortcut: 'toggleSidebar' },
}
