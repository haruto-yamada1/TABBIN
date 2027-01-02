import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { defaultTranslations } from 'streamdown'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useI18n } from '@/features/i18n/context/I18nProvider'
import { MemoryI18nProvider } from '@/features/i18n/context/MemoryI18nProvider'
import { getMessages } from '@/features/i18n/messages'
import type { AppLanguage } from '@/features/i18n/messages'

import { MermaidErrorNotice } from './mermaid-error-notice'
import { MessageResponse } from './message'

// 描画が終わらない Mermaid で、読み込み中の表示のまま止める。
vi.mock('@streamdown/mermaid', () => ({
  mermaid: {
    getMermaid: () => ({
      initialize: () => {},
      render: async () => new Promise<never>(() => {}),
    }),
    language: 'mermaid',
    name: 'mermaid',
    type: 'diagram',
  },
}))

// 図は画面に入ってから描画が始まるため、常に表示中として通知する。
class VisibleIntersectionObserver {
  private readonly notify: (entries: { isIntersecting: boolean }[]) => void
  constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
    this.notify = notify
  }
  observe() {
    this.notify([{ isIntersecting: true }])
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const content = [
  '[link](https://example.com/)',
  '',
  '```ts',
  'const a = 1',
  '```',
  '',
  '| a |',
  '| - |',
  '| 1 |',
  '',
  'note[^1]',
  '',
  '[^1]: footnote',
].join('\n')

const LanguageSwitch = ({ next }: { next: AppLanguage }) => {
  const { setLanguageSetting } = useI18n()
  return (
    <button type='button' onClick={() => void setLanguageSetting(next)}>
      switch
    </button>
  )
}

const renderAnswer = (language: AppLanguage, next: AppLanguage = language) =>
  render(
    <MemoryI18nProvider initialLanguage={language}>
      <LanguageSwitch next={next} />
      <MessageResponse mode='static'>{content}</MessageResponse>
    </MemoryI18nProvider>,
  )

const expected = {
  en: {
    controls: [
      'Copy Code',
      'Download file',
      'Copy table',
      'Download table',
      'View fullscreen',
    ],
    dialog: [
      'Open external link?',
      "You're about to visit an external website.",
      'Copy link',
      'Open link',
    ],
    footnotes: 'Footnotes',
  },
  ja: {
    controls: [
      'コードをコピー',
      'ファイルをダウンロード',
      '表をコピー',
      '表をダウンロード',
      '全画面で表示',
    ],
    dialog: [
      '外部リンクを開きますか?',
      '外部のウェブサイトに移動しようとしています。',
      'リンクをコピー',
      'リンクを開く',
    ],
    footnotes: '脚注',
  },
} as const

const expectAnswerLanguage = async (language: AppLanguage) => {
  const { controls, footnotes } = expected[language]
  await Promise.all(controls.map(async (name) => screen.findByTitle(name)))
  await screen.findByRole('heading', { name: footnotes })
}

const expectDialogLanguage = async (language: AppLanguage) => {
  fireEvent.click(await screen.findByRole('button', { name: 'link' }))
  await Promise.all(
    expected[language].dialog.map(async (text) => screen.findByText(text)),
  )
}

describe('AI 回答内の文言の言語', () => {
  it.each(['ja', 'en'] as const)(
    '%s では回答内の操作と確認文がその言語になる',
    async (language) => {
      renderAnswer(language)

      await expectAnswerLanguage(language)
      await expectDialogLanguage(language)

      expect(screen.getByText(expected[language].dialog[0])).toBeDefined()
    },
  )

  it('言語を切り替えると、表示済みの回答も切り替わる', async () => {
    renderAnswer('en', 'ja')
    await expectAnswerLanguage('en')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'switch' }))
    })

    await expectAnswerLanguage('ja')
    expect(screen.queryByTitle('Copy Code')).toBeNull()
    await expectDialogLanguage('ja')
  })

  it('Mermaid の図の読み込み中も、表示言語の文言になり、切り替えに追従する', async () => {
    vi.stubGlobal('IntersectionObserver', VisibleIntersectionObserver)
    render(
      <MemoryI18nProvider initialLanguage='en'>
        <LanguageSwitch next='ja' />
        <MessageResponse mode='static'>
          {['```mermaid', 'graph LR', 'A --> B', '```'].join('\n')}
        </MessageResponse>
      </MemoryI18nProvider>,
    )

    await expect(screen.findByText('Loading diagram...')).resolves.toBeDefined()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'switch' }))
    })

    await expect(screen.findByText('図を読み込み中...')).resolves.toBeDefined()
    expect(screen.queryByText('Loading diagram...')).toBeNull()
  })

  it('英語の辞書は Streamdown の標準文言をすべて持つ', () => {
    const en = getMessages('en') as Record<string, string>

    const actual = Object.fromEntries(
      Object.keys(defaultTranslations).map((key) => [
        key,
        en[`markdown.${key}`],
      ]),
    )
    expect(actual).toEqual(defaultTranslations)
  })
})

describe('MermaidErrorNotice', () => {
  const renderNotice = (hasFallback: boolean, retry = vi.fn()) =>
    render(
      <MemoryI18nProvider initialLanguage='ja'>
        <MermaidErrorNotice
          chart='graph LR'
          error='parse failed'
          hasFallback={hasFallback}
          retry={retry}
        />
      </MemoryI18nProvider>,
    )

  it('図を出せないときは、翻訳した見出しとコードの開閉を表示する', () => {
    renderNotice(false)

    expect(screen.getByText('Mermaidのエラー: parse failed')).toBeDefined()
    expect(screen.getByText('コードを表示')).toBeDefined()
    expect(screen.getByText('graph LR')).toBeDefined()
  })

  it('直前の図が残るときは、翻訳した再試行ボタンを表示する', () => {
    const retry = vi.fn()
    renderNotice(true, retry)

    fireEvent.click(screen.getByRole('button', { name: '再試行' }))

    expect(retry).toHaveBeenCalledOnce()
  })
})
