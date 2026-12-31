import { AppWindow, Check, Globe, Pin, Search } from 'lucide-react'
import { useCallback, useMemo, useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import { saveOpenTabs } from '@/lib/background/extension-actions'
import { focusOpenTab, observeOpenTabs } from '@/lib/browser/open-tabs-page'
import type { OpenTab } from '@/lib/browser/open-tabs-page'
import { cn } from '@/lib/utils'

type Mode = 'domain' | 'window'
type Selection = {
  selected: ReadonlySet<number>
  busy: boolean
  toggle: (tabs: OpenTab[], checked: boolean) => void
}

const ModeSelect = ({
  mode,
  change,
}: {
  mode: Mode
  change: (mode: Mode) => void
}) => {
  const { t } = useI18n()
  const onChange = useCallback(
    (value: string) => {
      if (value === 'domain' || value === 'window') {
        change(value)
      }
    },
    [change],
  )
  return (
    <Select value={mode} onValueChange={onChange}>
      <SelectTrigger
        className='w-auto shrink-0'
        aria-label={t('openTabs.groupBy')}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value='domain'>
          <span className='flex items-center gap-2'>
            <Globe size={16} />
            {t('openTabs.domain')}
          </span>
        </SelectItem>
        <SelectItem value='window'>
          <span className='flex items-center gap-2'>
            <AppWindow size={16} />
            {t('openTabs.window')}
          </span>
        </SelectItem>
      </SelectContent>
    </Select>
  )
}

const SelectionBox = ({
  label,
  tabs,
  selection,
}: {
  label: string
  tabs: OpenTab[]
  selection: Selection
}) => {
  const available = useMemo(() => tabs.filter((tab) => !tab.excluded), [tabs])
  const count = available.filter((tab) => selection.selected.has(tab.id)).length
  const checked = count > 0 && (count === available.length || 'indeterminate')
  const onChange = useCallback(() => {
    selection.toggle(available, checked !== true)
  }, [selection, available, checked])
  return (
    <Checkbox
      className='grid size-5 cursor-pointer place-items-center data-[state=indeterminate]:after:h-0.5 data-[state=indeterminate]:after:w-3 data-[state=indeterminate]:after:bg-current data-[state=indeterminate]:[&>span]:hidden'
      aria-label={label}
      checked={checked}
      disabled={selection.busy || !available.length}
      onCheckedChange={onChange}
    />
  )
}

const TabRow = ({
  tab,
  mode,
  selection,
  onFocusError,
}: {
  tab: OpenTab
  mode: Mode
  selection: Selection
  onFocusError: () => void
}) => {
  const { t } = useI18n()
  const title = tab.title || tab.url || t('capturePreview.untitled')
  const row = useMemo(() => [tab], [tab])
  const focus = useCallback(() => {
    void focusOpenTab(tab).catch(onFocusError)
  }, [tab, onFocusError])
  return (
    <>
      <SelectionBox
        tabs={row}
        label={t('openTabs.select', undefined, { title })}
        selection={selection}
      />
      <Button
        type='button'
        variant='ghost'
        size='unstyled'
        className='min-w-0 flex-1 flex-col items-stretch gap-0.5 py-2 text-left hover:bg-transparent hover:text-primary'
        onClick={focus}
        title={tab.url}
        aria-label={t('openTabs.focus', undefined, { title })}
      >
        <span className='truncate' dir='auto'>
          {title}
        </span>
        {title !== tab.url ? (
          <span className='truncate text-xs font-normal text-muted-foreground'>
            {tab.url}
          </span>
        ) : null}
        {tab.excluded ? (
          <span className='text-xs whitespace-normal text-muted-foreground'>
            {t(`capturePreview.state.${tab.excluded}`)}
          </span>
        ) : null}
      </Button>
      {tab.pinned ? (
        <span title={t('openTabs.pinned')}>
          <Pin
            aria-label={t('openTabs.pinned')}
            className='size-4 shrink-0 text-muted-foreground'
          />
        </span>
      ) : null}
      {mode === 'domain' ? (
        <span className='flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground'>
          <AppWindow aria-hidden='true' size={14} />
          {t('capturePreview.window', undefined, {
            number: String(tab.windowNumber),
          })}
        </span>
      ) : null}
    </>
  )
}

const matches = (tab: OpenTab, query: string) =>
  tab.title.toLowerCase().includes(query) ||
  tab.url.toLowerCase().includes(query)

const retainSelection = (current: OpenTab[], next: OpenTab[]) => {
  const byId = new Map(next.map((tab) => [tab.id, tab]))
  return current.filter((tab) => {
    const fresh = byId.get(tab.id)
    return (
      fresh &&
      !fresh.excluded &&
      fresh.url === tab.url &&
      fresh.pinned === tab.pinned &&
      fresh.windowId === tab.windowId
    )
  })
}

const useOpenTabs = () => {
  const [snapshot, setSnapshot] = useState<OpenTab[] | null>()
  const [selected, setSelected] = useState<OpenTab[]>([])
  const [attempt, setAttempt] = useState(0)
  useEffect(
    () =>
      observeOpenTabs((next) => {
        setSnapshot(next)
        setSelected((current) => retainSelection(current, next ?? []))
      }),
    [attempt],
  )
  const retry = () => {
    setSnapshot(undefined)
    setAttempt((value) => value + 1)
  }
  return { snapshot, selected, setSelected, retry }
}

export const OpenTabsPage = () => {
  const { t } = useI18n()
  const { snapshot, selected, setSelected, retry } = useOpenTabs()
  const [mode, setMode] = useState<Mode>('domain')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const term = query.trim().toLowerCase()
  const visible = useMemo(
    () => (snapshot ?? []).filter((tab) => matches(tab, term)),
    [snapshot, term],
  )
  const groups = useMemo(() => {
    const grouped = Map.groupBy(visible, (tab) =>
      mode === 'domain' ? tab.hostname : tab.windowNumber,
    )
    const other = grouped.get('')
    if (other) {
      grouped.delete('')
      grouped.set('', other)
    }
    return grouped
  }, [visible, mode])
  const ids = useMemo(() => new Set(selected.map((tab) => tab.id)), [selected])
  const chosen = useMemo(
    () => visible.filter((tab) => ids.has(tab.id)),
    [visible, ids],
  )
  const search = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setQuery(event.target.value)
      setSelected([])
      setNotice('')
    },
    [setSelected],
  )
  const toggle = useCallback(
    (tabs: OpenTab[], checked: boolean) => {
      const changed = new Set(tabs.map((tab) => tab.id))
      setSelected((current) => {
        const remaining = current.filter((tab) => !changed.has(tab.id))
        return checked ? [...remaining, ...tabs] : remaining
      })
      setNotice('')
    },
    [setSelected],
  )
  const selection = useMemo(
    () => ({ selected: ids, busy, toggle }),
    [ids, busy, toggle],
  )
  const save = useCallback(
    async (close: boolean) => {
      if (busy || !chosen.length) {
        return
      }
      setBusy(true)
      setNotice('')
      try {
        const result = await saveOpenTabs(chosen, close)
        setNotice(
          t('capturePreview.result', undefined, {
            saved: String(result.saved),
            failed: String(result.failed),
            skipped: String(result.skipped),
            closed: String(result.closed),
          }),
        )
        if (result.saved > 0) {
          setSelected([])
        }
      } catch {
        setNotice(t('capturePreview.error'))
      } finally {
        setBusy(false)
      }
    },
    [busy, chosen, setSelected, t],
  )
  const saveOnly = useCallback(() => {
    void save(false)
  }, [save])
  const saveAndClose = useCallback(() => {
    void save(true)
  }, [save])
  const onFocusError = useCallback(() => {
    setNotice(t('openTabs.focusError'))
  }, [t])
  const disabled = busy || chosen.length === 0
  return (
    <section
      className='@container mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col px-3 sm:px-6 lg:px-10'
      aria-labelledby='open-tabs-heading'
    >
      <header className='flex flex-wrap items-center gap-x-4 gap-y-3 pt-5 pb-4 sm:pt-8'>
        <h1
          id='open-tabs-heading'
          className='w-full text-2xl font-semibold tracking-tight @2xl:w-auto'
        >
          {t('sidebar.openTabs')}
        </h1>
        <div className='relative ml-auto min-w-36 flex-1 @2xl:max-w-xs'>
          <Search
            size={16}
            aria-hidden='true'
            className='pointer-events-none absolute top-2.5 left-3 text-muted-foreground'
          />
          <Input
            type='search'
            className='pl-9'
            disabled={busy}
            value={query}
            onChange={search}
            placeholder={t('openTabs.search')}
            aria-label={t('openTabs.search')}
          />
        </div>
        <ModeSelect mode={mode} change={setMode} />
      </header>
      <div className='flex flex-wrap items-center gap-2 border-y py-2'>
        <label className='mr-auto flex items-center gap-3 px-3 text-sm sm:px-4'>
          <SelectionBox
            tabs={visible}
            selection={selection}
            label={t('openTabs.selectAll')}
          />
          {t('openTabs.selectAll')}
        </label>
        <span className='mr-1 text-sm text-muted-foreground'>
          {t('openTabs.selected', undefined, { count: String(chosen.length) })}
        </span>
        <div className='ml-auto flex flex-wrap justify-end gap-2 @lg:ml-0'>
          <Button
            type='button'
            variant='outline'
            disabled={disabled}
            onClick={saveAndClose}
          >
            {t('capturePreview.saveAndClose')}
          </Button>
          <Button type='button' disabled={disabled} onClick={saveOnly}>
            <Check aria-hidden='true' />
            {t('openTabs.save')}
          </Button>
        </div>
      </div>
      <output className='text-sm not-empty:pt-3'>
        {busy ? t('capturePreview.saving') : notice}
      </output>
      <div className='min-h-0 flex-1 space-y-5 overflow-y-auto py-5'>
        {snapshot === undefined ? <p>{t('openTabs.loading')}</p> : null}
        {snapshot === null ? (
          <div role='alert'>
            {t('openTabs.loadError')}{' '}
            <Button variant='outline' onClick={retry}>
              {t('openTabs.retry')}
            </Button>
          </div>
        ) : null}
        {snapshot && visible.length === 0 ? (
          <p className='py-12 text-center text-muted-foreground'>
            {t(term ? 'openTabs.noMatches' : 'openTabs.empty')}
          </p>
        ) : null}
        {Array.from(groups, ([key, tabs]) => {
          const name =
            typeof key === 'number'
              ? t('capturePreview.window', undefined, { number: String(key) })
              : key || t('openTabs.other')
          const Icon = mode === 'domain' ? Globe : AppWindow
          return (
            <section
              key={key}
              aria-label={name}
              className='overflow-hidden rounded-xl border bg-card text-card-foreground'
            >
              <div className='flex items-center gap-3 rounded-t-xl border-b bg-muted/50 px-3 py-3 sm:px-4'>
                <SelectionBox
                  tabs={tabs}
                  label={t('openTabs.select', undefined, { title: name })}
                  selection={selection}
                />
                <Icon
                  size={17}
                  className='shrink-0 text-muted-foreground'
                  aria-hidden='true'
                />
                <h2 className='truncate text-sm font-semibold' title={name}>
                  {name}
                </h2>
                <span className='ml-auto shrink-0 text-xs text-muted-foreground'>
                  {t(
                    tabs.length === 1 ? 'openTabs.single' : 'openTabs.total',
                    undefined,
                    {
                      count: String(tabs.length),
                    },
                  )}
                </span>
              </div>
              <ul className='divide-y'>
                {tabs.map((tab) => (
                  <li
                    key={tab.id}
                    className={cn(
                      'flex items-center gap-3 px-3 py-1 hover:bg-muted/60 sm:px-4',
                      ids.has(tab.id) && 'bg-primary/5',
                    )}
                  >
                    <TabRow
                      tab={tab}
                      mode={mode}
                      selection={selection}
                      onFocusError={onFocusError}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </section>
  )
}
