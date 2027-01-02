import { useCallback } from 'react'

import { isImeComposing } from '@/components/ui/ime-composition'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/features/i18n/context/I18nProvider'

import { useKeywordModal } from './KeywordModalContext'

/**
 * 新しい子カテゴリを追加するセクション
 */
export const SubCategoryAddSection = () => {
  const { t } = useI18n()
  const { state } = useKeywordModal()
  const { subcategory } = state

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && !isImeComposing(e)) {
        e.preventDefault()
        void subcategory.handleAddSubCategory()
      }
    },
    [subcategory],
  )

  const handleBlur = useCallback(() => {
    if (subcategory.newSubCategory.trim()) {
      void subcategory.handleAddSubCategory()
    }
  }, [subcategory])

  return (
    <div className='mb-4'>
      <h4 className='mb-2 text-sm font-medium text-foreground'>
        {t('savedTabs.subCategory.addTitle')}
      </h4>
      <div className='flex flex-col'>
        <Input
          data-tour='academy-child-create'
          value={subcategory.newSubCategory}
          onChange={subcategory.handleSubCategoryNameChange}
          placeholder={t('savedTabs.subCategory.addPlaceholder')}
          className={`grow rounded border p-2 ${subcategory.subCategoryNameError ? 'border-destructive' : ''}`}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
        />
        {subcategory.subCategoryNameError && (
          <p className='mt-1 text-xs text-destructive'>
            {subcategory.subCategoryNameError}
          </p>
        )}
      </div>
    </div>
  )
}
