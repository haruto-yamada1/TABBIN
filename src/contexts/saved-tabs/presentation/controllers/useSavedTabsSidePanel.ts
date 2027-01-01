import { useMemo, useRef, useState } from 'react'

import { UrlOpeningPostProcessingError } from '@/contexts/saved-tabs/application/errors/UrlOpeningPostProcessingError'
import type { SavedTabsPresentationPorts } from '@/contexts/saved-tabs/application/ports/SavedTabsPresentationPorts'
import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/SavedTabsUseCases'
import {
  buildPresentationCategoryLookup,
  organizeTabGroupsWithCategories,
} from '@/contexts/saved-tabs/application/services/SavedTabsCategorizationService'
import { useFilteredCustomProjects } from '@/contexts/saved-tabs/presentation/hooks/useFilteredCustomProjects'
import { useSavedTabsStorageSync } from '@/contexts/saved-tabs/presentation/hooks/useSavedTabsStorageSync'
import { resolveCustomProjectDisplayName } from '@/contexts/saved-tabs/presentation/lib/custom-project-display-name'
import { resolveDomainDisplayName } from '@/contexts/saved-tabs/presentation/lib/domain-display-name'
import {
  toSavedTabsCustomProjectViewModel,
  toSavedTabsTabGroupViewModel,
} from '@/contexts/saved-tabs/presentation/mappers/SavedTabsCompatibilityViewModelMapper'
import type { ViewMode } from '@/contexts/saved-tabs/presentation/types/mode'
import { useI18n } from '@/features/i18n/context/I18nProvider'

export type SidePanelProps = {
  deps: Pick<SavedTabsPresentationPorts, 'storageChangePort'>
  useCases: Pick<
    SavedTabsUseCases,
    | 'getSavedTabsPageData'
    | 'loadTabGroupsWithUrls'
    | 'getCustomProjects'
    | 'getProjectSearchUrls'
    | 'openSavedUrl'
  >
  save: () => Promise<boolean>
  setBackground: (background: boolean) => void
}

const readPanel = async (actions: SidePanelProps['useCases']) => {
  const [page, projects] = await Promise.all([
    actions.getSavedTabsPageData(),
    actions.getCustomProjects(),
  ])
  const projectUrls = actions.getProjectSearchUrls(projects)
  const [{ tabGroups }, urls] = await Promise.all([
    actions.loadTabGroupsWithUrls({ tabGroups: page.tabGroups }),
    projectUrls,
  ])
  return {
    tabGroups,
    categoryLookup: buildPresentationCategoryLookup(page.parentCategories),
    settings: page.userSettings,
    projects: projects.map(toSavedTabsCustomProjectViewModel),
    urls,
    search: { getProjectSearchUrls: async () => projectUrls },
  }
}

type PanelData = Awaited<ReturnType<typeof readPanel>>
type Notice = 'saved' | 'excluded' | 'saveFailed' | 'openFailed' | 'postFailed'

export const useSavedTabsSidePanel = ({
  deps,
  useCases,
  save,
  setBackground,
}: SidePanelProps) => {
  const { t } = useI18n()
  const [data, setData] = useState<PanelData>()
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState<Notice>()
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<ViewMode>('domain')
  const [query, setQuery] = useState('')
  const generation = useRef(0)
  const refresh = async () => {
    const current = ++generation.current
    try {
      const next = await readPanel(useCases)
      if (current === generation.current) {
        setBackground(next.settings.openUrlInBackground)
        setData(next)
        setFailed(false)
      }
    } catch {
      if (current === generation.current) {
        setFailed(true)
      }
    }
  }
  useSavedTabsStorageSync(deps.storageChangePort, refresh)
  const filtered = useFilteredCustomProjects(
    data?.search ?? useCases,
    data?.projects ?? [],
    mode === 'custom' && data ? query : '',
    { defaultUncategorizedName: t('savedTabs.uncategorized') },
  )
  const sections = useMemo(() => {
    if (!data) {
      return []
    }
    if (mode === 'custom') {
      return filtered.projects.map((project) => ({
        id: project.id,
        title: resolveCustomProjectDisplayName(project, t),
        parent: undefined,
        items: project.urls ?? data.urls.get(project.id) ?? [],
      }))
    }
    const { categorized, uncategorized } = organizeTabGroupsWithCategories({
      tabGroupsWithUrls: data.tabGroups,
      categoryLookup: data.categoryLookup,
      enableCategories: data.settings.enableCategories,
      resolveDomainLabel: (domain) => resolveDomainDisplayName(domain, t),
      searchQuery: query,
    })
    return [...Object.values(categorized).flat(), ...uncategorized].map(
      (group) => {
        const view = toSavedTabsTabGroupViewModel(group)
        return {
          id: view.id,
          title: resolveDomainDisplayName(view.domain, t),
          parent:
            data.settings.enableCategories && view.parentCategoryId
              ? data.categoryLookup.byId.get(view.parentCategoryId)?.name
              : undefined,
          items: (group.resolvedUrls ?? []).map((item) => ({
            ...item,
            category: item.subCategory,
          })),
        }
      },
    )
  }, [data, filtered.projects, mode, query, t])
  const run = async (id?: string) => {
    if (busy || !data || failed) {
      return
    }
    setBusy(true)
    setNotice(undefined)
    try {
      if (id === undefined) {
        setNotice((await save()) ? 'saved' : 'excluded')
      } else {
        const { removeTabAfterOpen, removeTabAfterExternalDrop } = data.settings
        await useCases.openSavedUrl({
          urlRecordId: id,
          origin: 'click',
          settings: { removeTabAfterOpen, removeTabAfterExternalDrop },
        })
      }
    } catch (error) {
      if (id === undefined) {
        setNotice('saveFailed')
      } else {
        setNotice(
          error instanceof UrlOpeningPostProcessingError
            ? 'postFailed'
            : 'openFailed',
        )
      }
    } finally {
      await refresh()
      setBusy(false)
    }
  }
  return {
    mode,
    setMode,
    query,
    setQuery,
    sections: sections.filter((section) => section.items.length > 0),
    loading: !data || !filtered.isSettled,
    failed,
    notice,
    busy,
    refresh,
    run,
  }
}
