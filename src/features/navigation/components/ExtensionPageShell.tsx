import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { ExtensionSidebar } from '@/features/navigation/components/ExtensionSidebar'
import { getSidebarStateFromLocation } from '@/features/navigation/lib/pageNavigation'

type ExtensionPageShellProps = {
  children: React.ReactNode
  pathname?: string
  search?: string
}

export const ExtensionPageShell = ({
  children,
  pathname = window.location.pathname,
  search = window.location.search,
}: ExtensionPageShellProps) => {
  const state = getSidebarStateFromLocation(pathname, search)
  const shortcutPage =
    pathname.toLowerCase().replace(/\/+$/, '') === '/saved-tabs' &&
    new URLSearchParams(search).get('review') === '1'
      ? 'review'
      : state.item

  return (
    <SidebarProvider defaultOpen>
      <ExtensionSidebar state={state} shortcutPage={shortcutPage} />
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  )
}
