import { CardCollapseControl } from '@/contexts/saved-tabs/presentation/components/shared/CardCollapseControl'
import { CardFavoriteFilter } from '@/contexts/saved-tabs/presentation/components/shared/CardFavoriteFilter'
import { resolveDomainDisplayName } from '@/contexts/saved-tabs/presentation/lib/domain-display-name'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { useDomainCard } from './DomainCardContext'

export { DomainCardReorderControl } from './DomainCardReorderControl'
export { DomainCardSortControl } from './DomainCardSortControl'

/** DomainCard の折りたたみ切り替えボタン */
export const DomainCardCollapseControl = () => {
  const { t } = useI18n()
  const { state, isReorderMode, group } = useDomainCard()
  const { collapse } = state

  return (
    <CardCollapseControl
      isCollapsed={collapse.isCollapsed}
      setIsCollapsed={collapse.setIsCollapsed}
      setUserCollapsedState={collapse.setUserCollapsedState}
      isDisabled={isReorderMode}
      disabledMessage={t('savedTabs.reorder.disabled')}
      targetName={resolveDomainDisplayName(group.domain, t)}
    />
  )
}

/** DomainCard のお気に入り絞り込みボタン */
export const DomainCardFavoriteControl = () => {
  const { t } = useI18n()
  const { group, favoriteFilter } = useDomainCard()

  if (
    !favoriteFilter ||
    (!favoriteFilter.hasFavorites && !favoriteFilter.only)
  ) {
    return null
  }

  return (
    <CardFavoriteFilter
      only={favoriteFilter.only}
      setOnly={favoriteFilter.setOnly}
      name={resolveDomainDisplayName(group.domain, t)}
    />
  )
}
