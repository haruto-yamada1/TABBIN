import { CardSortControl } from '@/contexts/saved-tabs/presentation/components/shared/CardSortControl'
import { resolveDomainDisplayName } from '@/contexts/saved-tabs/presentation/lib/domain-display-name'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { useDomainCard } from './DomainCardContext'

/** DomainCard のソート順切り替えボタン */
export const DomainCardSortControl = () => {
  const { t } = useI18n()
  const { state, group } = useDomainCard()
  const { sort } = state

  return (
    <CardSortControl
      disabled={
        sort.isSortPending || state.categoryReorder.isCategoryReorderMode
      }
      sortOrder={sort.sortOrder}
      setSortOrder={sort.setSortOrder}
      targetName={resolveDomainDisplayName(group.domain, t)}
    />
  )
}
