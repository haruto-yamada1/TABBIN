import { GripVertical } from 'lucide-react'

import { LabeledCountBadge } from '@/contexts/saved-tabs/presentation/components/shared/LabeledCountBadge'
import { resolveDomainDisplayName } from '@/contexts/saved-tabs/presentation/lib/domain-display-name'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { useDomainCard } from './DomainCardContext'

/**
 * DomainCard のドラッグハンドル＆ドメイン名表示
 * ドメイン名、タブ数バッジ、ドラッグハンドルを含む
 */
export const DomainCardTitle = () => {
  const { t } = useI18n()
  const { group, sortable, categoryId, visibleSubCategoryCount } =
    useDomainCard()

  return (
    <div
      className='flex min-w-0 flex-[1_1_9rem] cursor-grab items-center gap-2 overflow-hidden hover:cursor-grab active:cursor-grabbing @max-[26rem]:order-first @max-[26rem]:basis-full'
      ref={sortable.setActivatorNodeRef}
      data-tour='academy-domain-drag'
      {...sortable.attributes}
      {...sortable.listeners}
    >
      <div className='shrink-0 text-muted-foreground' data-testid='drag-handle'>
        <GripVertical className='size-4' aria-hidden='true' />
      </div>
      <div className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1'>
        <h2 className='max-w-max min-w-0 flex-[1_1_12rem] truncate text-lg font-semibold text-foreground'>
          {resolveDomainDisplayName(group.domain, t)}
        </h2>
        <div
          className='flex shrink-0 flex-wrap items-center gap-2'
          data-testid='domain-card-title-badges'
        >
          <LabeledCountBadge
            count={group.urls?.length ?? 0}
            label={t('savedTabs.sortableCategory.tabCountLabel')}
          />
          {categoryId && visibleSubCategoryCount > 0 ? (
            <LabeledCountBadge
              count={visibleSubCategoryCount}
              label={t('savedTabs.subCategoryCountLabel')}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
