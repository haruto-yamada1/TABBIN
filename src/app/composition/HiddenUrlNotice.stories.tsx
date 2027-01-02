// @covers app/composition/HiddenUrlNotice.tsx
import type { Meta, StoryObj } from '@storybook/react'
import { expect, userEvent, within } from 'storybook/test'

import { StoredLanguageProvider as I18nProvider } from '@/features/i18n/context/StoredLanguageProvider'

import { HiddenUrlNotice } from './HiddenUrlNotice'

const loadRecovery = async () => ({
  listHiddenUrls: async () => [
    {
      id: 'article',
      title: 'Example article',
      url: 'https://example.com/article',
    },
    { id: 'untitled', title: '', url: 'https://example.com/untitled' },
  ],
  relistHiddenUrls: async (ids: readonly string[]) => ids.length,
})

export default {
  component: HiddenUrlNotice,
  render: () => (
    <I18nProvider>
      <HiddenUrlNotice loadRecovery={loadRecovery} />
    </I18nProvider>
  ),
  title: 'App/HiddenUrlNotice',
} satisfies Meta<typeof HiddenUrlNotice>

type Story = StoryObj<typeof HiddenUrlNotice>

export const Found: Story = {}

export const Relisted: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const buttons = await canvas.findAllByRole('button')
    const relist = buttons.at(-1)
    if (!relist) {
      throw new Error('The relist button should be shown.')
    }
    await userEvent.click(relist)
    await expect(canvas.queryByRole('group')).toBeNull()
  },
}
