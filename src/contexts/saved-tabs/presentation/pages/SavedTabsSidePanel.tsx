import { BookmarkPlus, ArrowUpRight, Search } from 'lucide-react'
import { useCallback } from 'react'
import type { ChangeEvent, MouseEvent } from 'react'

import { useSavedTabsSidePanel } from '@/contexts/saved-tabs/presentation/controllers/useSavedTabsSidePanel'
import type { SidePanelProps } from '@/contexts/saved-tabs/presentation/controllers/useSavedTabsSidePanel'
import { useI18n } from '@/features/i18n/context/I18nProvider'

const copy = {
  ja: {
    heading: '保存したタブ',
    loading: '読み込み中…',
    retry: '再読み込み',
    readFailed: '保存データを読み込めませんでした。',
    saved: '保存しました。',
    excluded: '保存対象のタブがありません。',
    saveFailed: '保存できませんでした。',
    openFailed: 'タブを開けませんでした。',
    postFailed: 'タブは開きましたが、保存データの更新に失敗しました。',
    empty: '一致するタブがありません。',
  },
  en: {
    heading: 'Saved tabs',
    loading: 'Loading…',
    retry: 'Reload',
    readFailed: 'Could not load saved tabs.',
    saved: 'Tab saved.',
    excluded: 'No eligible tab to save.',
    saveFailed: 'Could not save this tab.',
    openFailed: 'Could not open this tab.',
    postFailed: 'Tab opened, but saved data could not be updated.',
    empty: 'No matching tabs.',
  },
}

type PanelSection = ReturnType<typeof useSavedTabsSidePanel>['sections'][number]

const ResultList = ({
  section,
  disabled,
  open,
}: {
  section: PanelSection
  disabled: boolean
  open: (event: MouseEvent<HTMLButtonElement>) => void
}) => (
  <ul>
    {section.items.map(({ id, title, url, category }) => (
      <li key={id ?? url}>
        <button
          type='button'
          disabled={!id || disabled}
          value={id}
          onClick={open}
        >
          <span>
            <strong>{title || url}</strong>
            {title && <small>{url}</small>}
            {category && <em>{category}</em>}
          </span>
          <ArrowUpRight size={16} aria-hidden />
        </button>
      </li>
    ))}
  </ul>
)

export const SavedTabsSidePanel = (props: SidePanelProps) => {
  const { language, t } = useI18n()
  const text = copy[language]
  const {
    mode,
    setMode,
    query,
    setQuery,
    sections,
    loading,
    busy,
    notice,
    failed,
    refresh,
    run,
  } = useSavedTabsSidePanel(props)
  const saveCurrent = useCallback(() => {
    void run()
  }, [run])
  const open = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      void run(event.currentTarget.value)
    },
    [run],
  )
  const retry = useCallback(() => {
    void refresh()
  }, [refresh])
  const search = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setQuery(event.target.value)
    },
    [setQuery],
  )
  const switchMode = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      setMode(event.currentTarget.value === 'custom' ? 'custom' : 'domain')
    },
    [setMode],
  )
  const emptyMessage = query.trim() ? text.empty : t('savedTabs.emptyTitle')
  return (
    <main>
      <header>
        <h1>{text.heading}</h1>
        <button
          type='button'
          className='panel-save'
          disabled={busy || failed || loading}
          onClick={saveCurrent}
        >
          <BookmarkPlus size={17} aria-hidden />
          {t('background.contextMenu.saveCurrentTabOnly')}
        </button>
        <label>
          <Search size={16} aria-hidden />
          <input
            type='search'
            aria-label={t('savedTabs.searchPlaceholder')}
            placeholder={t('savedTabs.searchPlaceholder')}
            value={query}
            onChange={search}
          />
        </label>
        <div className='panel-modes'>
          {(['domain', 'custom'] as const).map((value) => (
            <button
              type='button'
              key={value}
              aria-pressed={value === mode}
              value={value}
              onClick={switchMode}
            >
              {t(`savedTabs.viewMode.${value}`)}
            </button>
          ))}
        </div>
      </header>
      {failed && (
        <div role='alert'>
          {text.readFailed}{' '}
          <button type='button' onClick={retry}>
            {text.retry}
          </button>
        </div>
      )}
      {notice && (
        <p
          role={
            notice === 'saved' || notice === 'excluded' ? 'status' : 'alert'
          }
        >
          {text[notice]}
        </p>
      )}
      {!failed && sections.length === 0 && (
        <p>{loading ? text.loading : emptyMessage}</p>
      )}
      {sections.map((section) => (
        <section key={section.id}>
          <h2>
            {section.parent && <span>{section.parent}</span>}
            {section.title}
          </h2>
          <ResultList section={section} disabled={busy || failed} open={open} />
        </section>
      ))}
    </main>
  )
}
