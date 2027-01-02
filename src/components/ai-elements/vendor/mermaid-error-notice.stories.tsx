// @covers components/ai-elements/mermaid-error-notice.tsx
import type { Decorator, Meta, StoryObj } from '@storybook/react'

import { MemoryI18nProvider } from '@/features/i18n/context/MemoryI18nProvider'
import type { AppLanguage } from '@/features/i18n/messages'

import { MermaidErrorNotice } from '../mermaid-error-notice'

// Storybook の共通 preview は翻訳の Provider を持たないため、story ごとに言語を固定する。
const withLanguage =
  (language: AppLanguage): Decorator =>
  (Story) => (
    <MemoryI18nProvider initialLanguage={language}>
      <Story />
    </MemoryI18nProvider>
  )

export default {
  args: {
    chart: 'graph LR\n  A --> ',
    error: 'Parse error on line 2',
    hasFallback: false,
    retry: () => {},
  },
  component: MermaidErrorNotice,
  title: 'AI Elements/Mermaid Error Notice',
} satisfies Meta<typeof MermaidErrorNotice>

type Story = StoryObj<typeof MermaidErrorNotice>

export const DiagramUnavailableEnglish: Story = {
  decorators: [withLanguage('en')],
}

export const DiagramUnavailableJapanese: Story = {
  decorators: [withLanguage('ja')],
}

export const PreviousDiagramKeptEnglish: Story = {
  args: { hasFallback: true },
  decorators: [withLanguage('en')],
}

export const PreviousDiagramKeptJapanese: Story = {
  args: { hasFallback: true },
  decorators: [withLanguage('ja')],
}
