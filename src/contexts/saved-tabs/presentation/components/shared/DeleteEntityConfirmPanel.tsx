import { Trash } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'

type DeleteEntityConfirmPanelProps = {
  description: ReactNode
  cancelLabel: string
  deleteLabel: string
  isProcessing: boolean
  onCancel: () => void
  onDelete: () => void
}

export const DeleteEntityConfirmPanel = ({
  description,
  cancelLabel,
  deleteLabel,
  isProcessing,
  onCancel,
  onDelete,
}: DeleteEntityConfirmPanelProps) => (
  <div className='mt-1 mb-3 rounded border p-3'>
    <p className='mb-2 text-foreground'>{description}</p>
    <div className='flex justify-end gap-2'>
      <Button
        variant='ghost'
        size='sm'
        onClick={onCancel}
        disabled={isProcessing}
      >
        {cancelLabel}
      </Button>
      <Button
        variant='destructive'
        size='sm'
        onClick={onDelete}
        disabled={isProcessing}
      >
        <Trash size={14} aria-hidden='true' />
        <span>{deleteLabel}</span>
      </Button>
    </div>
  </div>
)
