import { AlertCircle, Upload } from 'lucide-react'
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import type { FileRejection } from 'react-dropzone'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ALL_BACKUP_IMPORT_SECTIONS } from '@/contexts/backup/public-api'
import type { BackupImportSelection } from '@/contexts/backup/public-api'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import {
  prepareImportPreview,
  importSettings,
} from '@/features/options/lib/import-export'
import {
  BACKUP_MAX_SERIALIZED_SIZE_LABEL,
  validateBackupSerializedBytes,
} from '@/lib/persistence/backupResourcePolicy'

import { BackupImportAutoDeleteNotice } from './BackupImportAutoDeleteNotice'
import { BackupImportDiffPreview } from './BackupImportDiffPreview'
import {
  createCloseImportDialogAction,
  createImportDialogOpenChangeHandler,
  importDialogReducer,
  initialImportDialogState,
  resetImportFileInput,
} from './importFileDialog.helpers'
import type { PreviewData } from './importFileDialog.helpers'
import { useImportAutoDeleteChoice } from './useImportAutoDeleteChoice'

type ImportSelectStepProps = {
  isDragActive: boolean
  getRootProps: () => React.HTMLAttributes<HTMLDivElement>
  getInputProps: () => React.InputHTMLAttributes<HTMLInputElement>
}

const ImportSelectStep: React.FC<ImportSelectStepProps> = ({
  isDragActive,
  getRootProps,
  getInputProps,
}) => {
  const { t } = useI18n()

  return (
    <>
      <div className='mb-3 text-sm text-muted-foreground'>
        <p>{t('options.importExport.replaceDescription')}</p>
      </div>

      <div
        {...getRootProps()}
        data-testid='import-dropzone'
        className={`cursor-pointer rounded-lg border-2 border-dashed p-4 text-center transition-colors ${
          isDragActive
            ? 'border-primary bg-primary/5'
            : 'border-muted-foreground/20'
        }`}
      >
        <input {...getInputProps()} data-testid='dropzone-file-input' />
        <Upload className='mx-auto mb-2 size-12 text-muted-foreground' />
        <p className='mb-1 text-sm font-medium'>
          {isDragActive
            ? t('options.importExport.dropActive')
            : t('options.importExport.dropIdle')}
        </p>
        <p className='text-xs text-muted-foreground'>
          {t('options.importExport.selectFile')}
        </p>
      </div>
    </>
  )
}

type ImportPreviewStepProps = {
  previewData: PreviewData
  selection: BackupImportSelection
  onSelectionChange: (selection: BackupImportSelection) => void
  expiringCount: number
  allowImmediateExpiry: boolean
  onAllowImmediateExpiryChange: (allow: boolean) => void
  disabled: boolean
}

const ImportPreviewStep: React.FC<ImportPreviewStepProps> = ({
  previewData,
  selection,
  onSelectionChange,
  expiringCount,
  allowImmediateExpiry,
  onAllowImmediateExpiryChange,
  disabled,
}) => {
  const { t } = useI18n()

  return (
    <div className='space-y-3'>
      <details className='rounded-md bg-muted p-2.5 text-sm'>
        <summary className='cursor-pointer font-medium'>
          {t('options.importExport.backupDetails')}
        </summary>
        <div className='grid grid-cols-2 gap-x-4 gap-y-3'>
          <div>
            <p className='font-medium'>
              {t('options.importExport.previewVersionLabel')}
            </p>
            <p className='text-muted-foreground'>{previewData.version}</p>
          </div>
          <div>
            <p className='font-medium'>
              {t('options.importExport.previewTimestampLabel')}
            </p>
            <p className='text-muted-foreground'>
              {new Date(previewData.timestamp).toLocaleString()}
            </p>
          </div>
          <div>
            <p className='font-medium'>
              {t('options.importExport.previewCategoriesLabel')}
            </p>
            <p className='text-muted-foreground'>
              {previewData.categoriesCount}
            </p>
          </div>
          <div>
            <p className='font-medium'>
              {t('options.importExport.previewDomainsLabel')}
            </p>
            <p className='text-muted-foreground'>{previewData.domainsCount}</p>
          </div>
          <div>
            <p className='font-medium'>
              {t('options.importExport.previewProjectsLabel')}
            </p>
            <p className='text-muted-foreground'>{previewData.projectsCount}</p>
          </div>
          <div>
            <p className='font-medium'>
              {t('options.importExport.previewAiChatLabel')}
            </p>
            <p className='text-muted-foreground'>
              {previewData.hasAiChat ? t('common.yes') : t('common.no')}
            </p>
          </div>
        </div>
      </details>

      {expiringCount > 0 && (
        <BackupImportAutoDeleteNotice
          expiringCount={expiringCount}
          allowImmediateExpiry={allowImmediateExpiry}
          onAllowImmediateExpiryChange={onAllowImmediateExpiryChange}
          disabled={disabled}
        />
      )}

      {previewData.comparison && (
        <BackupImportDiffPreview
          changes={previewData.comparison.changes}
          selection={selection}
          onSelectionChange={onSelectionChange}
          disabled={disabled}
        />
      )}

      <Alert variant='destructive'>
        <AlertCircle className='size-4' />
        <AlertTitle>{t('options.importExport.replaceLabel')}</AlertTitle>
        <AlertDescription>
          {t('options.importExport.replaceWarning')}
        </AlertDescription>
      </Alert>
    </div>
  )
}

type ImportPreviewFooterProps = {
  canImport: boolean
  isImporting: boolean
  onBack: () => void
  onConfirm: () => void
}

const ImportPreviewFooter: React.FC<ImportPreviewFooterProps> = ({
  canImport,
  isImporting,
  onBack,
  onConfirm,
}) => {
  const { t } = useI18n()

  return (
    <DialogFooter className='flex shrink-0 flex-col gap-2 sm:flex-row sm:justify-end'>
      <Button
        variant='outline'
        onClick={onBack}
        disabled={isImporting}
        className='w-full cursor-pointer sm:w-auto'
      >
        {t('options.importExport.back')}
      </Button>
      <Button
        onClick={onConfirm}
        disabled={isImporting || !canImport}
        className='w-full cursor-pointer sm:w-auto'
      >
        {isImporting
          ? t('options.importExport.importing')
          : t('options.importExport.confirmImport')}
      </Button>
    </DialogFooter>
  )
}

type ImportFileDialogProps = {
  onImportSuccess: () => Promise<void>
}

export const ImportFileDialog: React.FC<ImportFileDialogProps> = ({
  onImportSuccess,
}) => {
  const { t } = useI18n()
  const [isImporting, setIsImporting] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [importDialog, dispatchImportDialog] = useReducer(
    importDialogReducer,
    initialImportDialogState,
  )
  const selectedContentRef = useRef<string | null>(null)
  const previewGeneration = useRef(0)
  const [selection, setSelection] = useState<BackupImportSelection>(
    ALL_BACKUP_IMPORT_SECTIONS,
  )
  const comparison = importDialog.previewData?.comparison
  const { allowImmediateExpiry, expiringCount, setAllowImmediateExpiry } =
    useImportAutoDeleteChoice(comparison, selection)

  useEffect(
    () => () => {
      previewGeneration.current += 1
    },
    [],
  )

  const handleOpenImportDialog = useCallback(() => {
    dispatchImportDialog({ type: 'OPEN' })
  }, [])

  const processFile = useCallback(
    (file: File) => {
      if (!file.name.endsWith('.json')) {
        toast.error(t('options.importExport.invalidJson'))
        return
      }

      const sizeValidation = validateBackupSerializedBytes(file.size)
      if (!sizeValidation.success) {
        toast.error(
          t('options.importExport.fileTooLarge', undefined, {
            maxSize: BACKUP_MAX_SERIALIZED_SIZE_LABEL,
          }),
        )
        return
      }

      dispatchImportDialog({ type: 'OPEN' })
      const generation = ++previewGeneration.current
      selectedContentRef.current = null
      setSelection(ALL_BACKUP_IMPORT_SECTIONS)
      setAllowImmediateExpiry(false)

      const reader = new FileReader()
      // eslint-disable-next-line unicorn/prefer-add-event-listener
      reader.onload = async (event) => {
        if (generation !== previewGeneration.current) {
          return
        }
        try {
          const fileResult = event.target?.result
          const content = typeof fileResult === 'string' ? fileResult : ''
          if (!content) {
            toast.error(t('options.importExport.readError'))
            return
          }

          const result = await prepareImportPreview(content, t)
          if (generation !== previewGeneration.current) {
            return
          }
          if (result.success) {
            selectedContentRef.current = content
            dispatchImportDialog({
              type: 'SET_PREVIEW',
              preview: result.preview,
            })
          } else {
            toast.error(result.message)
          }
        } catch {
          if (generation !== previewGeneration.current) {
            return
          }
          console.error('プレビューエラー')
          toast.error(t('options.importExport.readError'))
        }
      }

      // eslint-disable-next-line unicorn/prefer-add-event-listener
      reader.onerror = () => {
        if (generation !== previewGeneration.current) {
          return
        }
        toast.error(t('options.importExport.readError'))
      }

      // eslint-disable-next-line unicorn/prefer-blob-reading-methods
      reader.readAsText(file)
    },
    [setAllowImmediateExpiry, t],
  )

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) {
        return
      }

      processFile(file)
    },
    [processFile],
  )

  const onDrop = useCallback(
    (acceptedFiles: File[], fileRejections: FileRejection[]) => {
      if (
        fileRejections.some(({ errors }) =>
          errors.some(({ code }) => code === 'too-many-files'),
        )
      ) {
        return
      }
      const firstFile = acceptedFiles[0]
      if (firstFile) {
        processFile(firstFile)
      }
    },
    [processFile],
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: {
      'application/json': ['.json'],
    },
    maxFiles: 1,
    multiple: false,
    onDrop,
  })

  const resetFileInput = useCallback(() => {
    previewGeneration.current += 1
    selectedContentRef.current = null
    resetImportFileInput(fileInputRef.current)
  }, [])

  const handleResetAndBack = useCallback(() => {
    dispatchImportDialog({ type: 'RESET' })
    resetFileInput()
  }, [dispatchImportDialog, resetFileInput])

  const handleConfirmImport = useCallback(async () => {
    const content = selectedContentRef.current
    if (!content || !comparison || !Object.values(selection).some(Boolean)) {
      return
    }
    setIsImporting(true)
    try {
      const result = await importSettings(content, t, {
        current: comparison.current,
        selection,
        ...(allowImmediateExpiry ? { allowImmediateExpiry } : {}),
      })
      if (result.success) {
        toast.success(result.message)
        dispatchImportDialog({ type: 'CLOSE' })
        resetFileInput()
        await onImportSuccess()
      } else {
        toast.error(result.message)
      }
    } catch {
      console.error('インポートエラー')
      toast.error(t('options.importExport.importError'))
    } finally {
      setIsImporting(false)
    }
  }, [
    allowImmediateExpiry,
    comparison,
    onImportSuccess,
    resetFileInput,
    selection,
    t,
  ])

  const handleConfirmClick = useCallback(() => {
    void handleConfirmImport()
  }, [handleConfirmImport])
  const handleDialogOpenChange = useCallback(
    (open: boolean) => {
      if (isImporting) {
        return
      }
      createImportDialogOpenChangeHandler({
        close: createCloseImportDialogAction(dispatchImportDialog),
        resetFileInput,
      })(open)
    },
    [isImporting, resetFileInput],
  )
  const restoreTriggerFocus = useCallback((event: Event) => {
    const trigger = triggerRef.current
    if (!trigger || !trigger.isConnected || trigger.disabled) {
      return
    }
    event.preventDefault()
    trigger.focus()
  }, [])

  return (
    <>
      <Button
        ref={triggerRef}
        onClick={handleOpenImportDialog}
        disabled={isImporting}
        variant='outline'
        className='flex w-full cursor-pointer items-center justify-start gap-2'
      >
        <Upload size={16} />
        {isImporting
          ? t('options.importExport.importing')
          : t('options.importExport.import')}
      </Button>

      <input
        aria-label={t('options.importExport.import')}
        data-testid='hidden-file-input'
        type='file'
        ref={fileInputRef}
        accept='.json'
        onChange={handleFileChange}
        className='hidden'
      />

      <Dialog open={importDialog.isOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent
          className='flex max-h-[90vh] flex-col gap-3 p-4 sm:max-w-xl'
          onCloseAutoFocus={restoreTriggerFocus}
        >
          <DialogHeader className='shrink-0'>
            <DialogTitle>
              {importDialog.step === 'preview'
                ? t('options.importExport.previewTitle')
                : t('options.importExport.dialogTitle')}
            </DialogTitle>
            <DialogDescription className='text-left'>
              {importDialog.step === 'preview'
                ? t('options.importExport.previewDescription')
                : t('options.importExport.dialogDescription')}
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className='grow overflow-auto'>
            <div className='pr-4'>
              {importDialog.step === 'select' && (
                <ImportSelectStep
                  isDragActive={isDragActive}
                  getRootProps={getRootProps}
                  getInputProps={getInputProps}
                />
              )}

              {importDialog.step === 'preview' && importDialog.previewData && (
                <ImportPreviewStep
                  previewData={importDialog.previewData}
                  selection={selection}
                  onSelectionChange={setSelection}
                  expiringCount={expiringCount}
                  allowImmediateExpiry={allowImmediateExpiry}
                  onAllowImmediateExpiryChange={setAllowImmediateExpiry}
                  disabled={isImporting}
                />
              )}
            </div>
          </ScrollArea>

          {importDialog.step === 'preview' && (
            <ImportPreviewFooter
              canImport={
                comparison !== undefined &&
                Object.values(selection).some(Boolean)
              }
              isImporting={isImporting}
              onBack={handleResetAndBack}
              onConfirm={handleConfirmClick}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
