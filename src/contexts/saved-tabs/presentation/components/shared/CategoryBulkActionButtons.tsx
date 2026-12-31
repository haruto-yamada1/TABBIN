import { ExternalLink, Trash } from 'lucide-react'

import { CardActionBar, CardActionButton } from './CardActionButton'

type CategoryBulkActionButtonsProps = {
  isDeleting: boolean
  showDeleteAction: boolean
  openLabel: string
  openAriaLabel: string
  openTooltip: string
  deleteLabel: string
  deletingLabel: string
  deleteAriaLabel: string
  deleteTooltip: string
  onOpenAll: (event: React.MouseEvent) => void
  onDeleteAll: (event: React.MouseEvent) => void
}

export const CategoryBulkActionButtons = ({
  isDeleting,
  showDeleteAction,
  openLabel,
  openAriaLabel,
  openTooltip,
  deleteLabel,
  deletingLabel,
  deleteAriaLabel,
  deleteTooltip,
  onOpenAll,
  onDeleteAll,
}: CategoryBulkActionButtonsProps) => (
  <CardActionBar>
    <CardActionButton
      icon={ExternalLink}
      label={openLabel}
      accessibleLabel={openAriaLabel}
      tooltip={openTooltip}
      onClick={onOpenAll}
    />
    {showDeleteAction && (
      <CardActionButton
        icon={Trash}
        label={isDeleting ? deletingLabel : deleteLabel}
        accessibleLabel={deleteAriaLabel}
        tooltip={deleteTooltip}
        onClick={onDeleteAll}
        disabled={isDeleting}
      />
    )}
  </CardActionBar>
)
