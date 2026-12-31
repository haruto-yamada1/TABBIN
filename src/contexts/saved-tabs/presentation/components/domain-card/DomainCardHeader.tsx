import { domainHeaderRef } from '@/contexts/saved-tabs/presentation/components/savedTabsPresentationLayout.helpers'

import { useDomainCard } from './DomainCardContext'

export const DomainCardHeader = ({
  children,
}: {
  children: React.ReactNode
}) => {
  const { state } = useDomainCard()
  const { isCollapsed } = state.collapse
  return (
    <div
      ref={domainHeaderRef}
      className={`@container sticky top-[calc(var(--saved-selection-height,0px)+var(--saved-parent-height,0px)-3px)] z-40 w-full bg-card py-2 ${isCollapsed ? '' : 'border-b border-border'}`}
    >
      <div className='flex w-full flex-wrap items-center gap-x-2 gap-y-1.5 px-2 sm:px-3'>
        {children}
      </div>
    </div>
  )
}
