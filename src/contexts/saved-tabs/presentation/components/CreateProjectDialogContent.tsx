import type { UseFormRegisterReturn } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import {
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export const CreateProjectDialogContent = ({
  t,
  handleFormSubmit,
  nameField,
  handleNameKeyDown,
  nameError,
  closeCreateDialog,
  handleCreateButtonClick,
}: {
  t: (key: string, fallback?: string, values?: Record<string, string>) => string
  handleFormSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void
  nameField: UseFormRegisterReturn<'name'>
  handleNameKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
  nameError: string | null
  closeCreateDialog: () => void
  handleCreateButtonClick: () => void
}) => (
  <DialogContent>
    <DialogHeader>
      <DialogTitle>
        {t('savedTabs.customProjects.createDialogTitle')}
      </DialogTitle>
    </DialogHeader>
    <form onSubmit={handleFormSubmit}>
      <div className='grid gap-4 py-4'>
        <div>
          <Label htmlFor='name'>
            {t('savedTabs.customProjects.nameLabel')}
          </Label>
          <Input
            id='name'
            {...nameField}
            onKeyDown={handleNameKeyDown}
            placeholder={t('savedTabs.customProjects.createPlaceholder')}
            className={`w-full ${nameError ? 'border-destructive' : ''}`}
          />
          {nameError && (
            <p className='mt-1 text-xs text-destructive'>{nameError}</p>
          )}
        </div>
      </div>
      <DialogFooter>
        <Button variant='ghost' type='button' onClick={closeCreateDialog}>
          {t('common.cancel')}
        </Button>
        <Button type='button' onClick={handleCreateButtonClick}>
          {t('savedTabs.customProjects.createAction')}
        </Button>
      </DialogFooter>
    </form>
  </DialogContent>
)
