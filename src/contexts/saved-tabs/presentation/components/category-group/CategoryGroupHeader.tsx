import { CardHeader } from '@/components/ui/card'
import { parentHeaderRef } from '@/contexts/saved-tabs/presentation/components/savedTabsPresentationLayout.helpers'

/**
 * CategoryGroup の sticky ヘッダーラッパー
 * @param props children
 */
export const CategoryGroupHeader = ({
  children,
}: {
  children: React.ReactNode
}) => (
  <CardHeader
    ref={parentHeaderRef}
    className='sticky top-0 z-50 flex-row flex-wrap items-center justify-between gap-x-2 gap-y-1.5 bg-card px-2 py-2 sm:px-3'
  >
    {children}
  </CardHeader>
)
