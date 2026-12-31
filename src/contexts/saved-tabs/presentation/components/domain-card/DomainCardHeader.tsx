import { domainHeaderRef } from '@/contexts/saved-tabs/presentation/components/savedTabsPresentationLayout.helpers'

export const DomainCardHeader = ({
  children,
}: {
  children: React.ReactNode
}) => (
  <div
    ref={domainHeaderRef}
    className='@container sticky top-[var(--saved-parent-height,0px)] z-40 w-full bg-card py-2'
  >
    <div className='flex w-full flex-wrap items-center gap-x-2 gap-y-1.5 px-2 sm:px-3'>
      {children}
    </div>
  </div>
)
