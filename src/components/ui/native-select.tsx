import { ChevronDown } from 'lucide-react'
import * as React from 'react'

import { cn } from '@/lib/utils'

const NativeSelect = ({
  className,
  wrapperClassName,
  children,
  ...props
}: React.ComponentProps<'select'> & {
  wrapperClassName?: string
}) => (
  <div className={cn('relative min-w-0', wrapperClassName)}>
    <select
      className={cn(
        'h-10 w-full appearance-none rounded-md border border-input bg-background pl-3 text-sm text-foreground shadow-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        className,
        'pr-9',
      )}
      {...props}
    >
      {children}
    </select>
    <ChevronDown
      size={16}
      aria-hidden='true'
      className='pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground'
    />
  </div>
)

NativeSelect.displayName = 'NativeSelect'

export { NativeSelect }
