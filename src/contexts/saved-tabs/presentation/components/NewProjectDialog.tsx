import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { SavedTabsCustomProjectDto as CustomProject } from '@/contexts/saved-tabs/presentation/types/SavedTabsCompatibilityViewModel'
import { useI18n } from '@/features/i18n/context/I18nProvider'

type NewProjectDialogProps = {
  onCloseAutoFocus: (event: Event) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  customProjects: CustomProject[]
  onCreateProject: (name: string) => void
}

export const NewProjectDialog = ({
  onCloseAutoFocus,
  open,
  onOpenChange,
  customProjects,
  onCreateProject,
}: NewProjectDialogProps) => {
  const { t } = useI18n()
  const [newProjectName, setNewProjectName] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const handleInputRef = useCallback((node: HTMLInputElement | null) => {
    inputRef.current = node
    node?.focus()
  }, [])
  // FocusScope may finish closing after a new dialog has already mounted.
  // Never move focus from that new input to the previous trigger.
  const restoreFocus = useCallback(
    (event: Event) => {
      if (inputRef.current?.isConnected === true) {
        event.preventDefault()
        return
      }
      onCloseAutoFocus(event)
    },
    [onCloseAutoFocus],
  )

  // A previous layer can consume Escape while the new input already has
  // focus. Only that input can close this dialog on a pre-handled event.
  const handleEscape = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (
        event.key !== 'Escape' ||
        (event.defaultPrevented && event.target !== inputRef.current) ||
        event.nativeEvent.isComposing
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      onOpenChange(false)
    },
    [onOpenChange],
  )
  const handleNameChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setNewProjectName(event.target.value)
    },
    [],
  )
  const handleEnter = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter') {
        return
      }
      const isComposing =
        event.nativeEvent.isComposing ||
        ('isComposing' in event &&
          Boolean(Reflect.get(event, 'isComposing'))) ||
        false
      if (isComposing) {
        return
      }

      event.preventDefault()
      event.stopPropagation()

      const name = newProjectName.trim()
      if (!name) {
        toast.error(t('savedTabs.projectNameRequired'))
        return
      }
      const exists = customProjects.some(
        (project) => project.name.toLowerCase() === name.toLowerCase(),
      )
      if (exists) {
        toast.error(t('savedTabs.projectNameDuplicate'))
        return
      }

      onCreateProject(name)
      toast.success(t('savedTabs.projectAdded', undefined, { name }))
      setNewProjectName('')
      onOpenChange(false)
    },
    [newProjectName, customProjects, onCreateProject, onOpenChange, t],
  )

  if (!open) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={restoreFocus}
        onKeyDownCapture={handleEscape}
      >
        <DialogHeader>
          <DialogTitle>{t('savedTabs.newProjectTitle')}</DialogTitle>
        </DialogHeader>
        <Input
          ref={handleInputRef}
          value={newProjectName}
          onChange={handleNameChange}
          onKeyDown={handleEnter}
          placeholder={t('savedTabs.newProjectPlaceholder')}
          className='mb-2 w-full'
        />
      </DialogContent>
    </Dialog>
  )
}
