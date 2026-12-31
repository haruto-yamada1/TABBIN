import { ExternalLink, Settings, Trash } from 'lucide-react'

import { useI18n } from '@/features/i18n/context/I18nProvider'

import { CardActionBar, CardActionButton } from './shared/CardActionButton'

type CategoryHeaderActionsProps = {
  showManageActions: boolean
  showBulkActions: boolean
  onOpenManageDialog: () => void
  onOpenAllClick: () => void
  onDeleteAllClick: () => void
}

export const CustomProjectCategoryHeaderActions = ({
  showManageActions,
  showBulkActions,
  onOpenManageDialog,
  onOpenAllClick,
  onDeleteAllClick,
}: CategoryHeaderActionsProps) => {
  const { t } = useI18n()
  const manageLabel = t('savedTabs.projectCategory.manage')
  const openAllLabel = t('savedTabs.openAll')
  const deleteAllLabel = t('savedTabs.deleteAll')

  return (
    <CardActionBar>
      {showManageActions && (
        <CardActionButton
          icon={Settings}
          label={manageLabel}
          accessibleLabel={manageLabel}
          tooltip={manageLabel}
          onClick={onOpenManageDialog}
        />
      )}
      {showBulkActions && (
        <>
          <CardActionButton
            icon={ExternalLink}
            label={openAllLabel}
            accessibleLabel={openAllLabel}
            tooltip={openAllLabel}
            onClick={onOpenAllClick}
          />
          <CardActionButton
            icon={Trash}
            label={deleteAllLabel}
            accessibleLabel={deleteAllLabel}
            tooltip={deleteAllLabel}
            onClick={onDeleteAllClick}
          />
        </>
      )}
    </CardActionBar>
  )
}
