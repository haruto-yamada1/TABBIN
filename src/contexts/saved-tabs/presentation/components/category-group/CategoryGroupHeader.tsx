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
    className='@container sticky top-[max(0px,calc(var(--saved-selection-height,0px)-1px))] z-50 w-full border-x border-transparent bg-card py-2'
  >
    <div className='flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-2 sm:px-3'>
      {children}
    </div>
  </CardHeader>
)
