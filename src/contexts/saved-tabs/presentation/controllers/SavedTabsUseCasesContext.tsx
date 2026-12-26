import { createContext, use, useMemo } from 'react'

import type { SavedTabsUseCases } from '@/contexts/saved-tabs/application/createSavedTabsUseCases'
import type { SavedTabsPresentationPorts } from '@/contexts/saved-tabs/application/ports/SavedTabsPresentationPorts'

/**
 * `SavedTabsPage` 配下に use-case ハンドルと deps を配布する Context。
 *
 * presentation 層のコンポーネントが追加で use-case を呼びたい場合、
 * `useSavedTabsUseCases()` から取り出して直接呼ぶ。
 * 「components から use-case を直接呼ぶ」設計は濫用禁止のため、controller hook
 * 側の拡張（`useDomainModeController` / `useCustomModeController`）を優先する。
 */
export type SavedTabsUseCasesContextValue = {
  readonly deps: SavedTabsPresentationPorts
  readonly useCases: Pick<
    SavedTabsUseCases,
    'getSavedTabsPageData' | 'setSavedUrlFavorite' | 'setCategoryKeywords'
  >
  /** Practice renders actions as buttons, with no native URL navigation or drag. */
  readonly interactionMode?: 'practice'
}

const SavedTabsUseCasesContext =
  createContext<SavedTabsUseCasesContextValue | null>(null)

/**
 * `SavedTabsUseCasesContext` の Provider。
 */
export const SavedTabsUseCasesProvider = ({
  value,
  children,
}: {
  value: SavedTabsUseCasesContextValue
  children: React.ReactNode
}) => {
  const { deps, useCases, interactionMode } = value
  const provided = useMemo(
    () => ({
      deps,
      ...(interactionMode === undefined ? {} : { interactionMode }),
      useCases: {
        getSavedTabsPageData: useCases.getSavedTabsPageData,
        setSavedUrlFavorite: useCases.setSavedUrlFavorite,
        setCategoryKeywords: useCases.setCategoryKeywords,
      },
    }),
    [deps, useCases, interactionMode],
  )
  return (
    <SavedTabsUseCasesContext.Provider value={provided}>
      {children}
    </SavedTabsUseCasesContext.Provider>
  )
}

/**
 * `SavedTabsUseCasesContext` の値を取り出す。Provider 外で呼ぶと `null`。
 */
export const useSavedTabsUseCases = (): SavedTabsUseCasesContextValue | null =>
  use(SavedTabsUseCasesContext)
