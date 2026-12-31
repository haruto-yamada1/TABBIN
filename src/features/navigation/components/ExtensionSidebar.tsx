import {
  BarChart3,
  Clock3,
  Folder,
  FolderTree,
  GraduationCap,
  Globe,
  MessageCircleMore,
  PanelsTopLeft,
  PanelLeft,
  Wrench,
} from 'lucide-react'
import { useCallback, useMemo } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useI18n } from '@/features/i18n/context/I18nProvider'
import {
  getAppEntryHref,
  getAppRoute,
  getSavedTabsEntryRoute,
} from '@/features/navigation/lib/pageNavigation'
import type {
  SidebarItemId,
  SidebarState,
} from '@/features/navigation/lib/pageNavigation'
import { writeLocalStorage } from '@/lib/storage/local-storage-adapter'
import { cn } from '@/lib/utils'

import { KeyboardShortcutsHelp } from './KeyboardShortcutsHelp'
import type { ShortcutPage } from './KeyboardShortcutsHelp'

type ExtensionSidebarProps = {
  state: SidebarState
  shortcutPage?: ShortcutPage
}

const LinkLabel = ({
  to,
  isActive,
  label,
  children,
}: {
  to: string
  isActive: boolean
  label: string
  children: React.ReactNode
}) => {
  const isInRouterContext = useInRouterContext()

  if (isInRouterContext) {
    return (
      <Link
        aria-current={isActive ? 'page' : undefined}
        aria-label={label}
        className={cn(
          expandedNavLinkClass,
          isActive && expandedNavLinkActiveClass,
        )}
        to={to}
      >
        {children}
      </Link>
    )
  }

  return (
    <a
      aria-current={isActive ? 'page' : undefined}
      aria-label={label}
      className={cn(
        expandedNavLinkClass,
        isActive && expandedNavLinkActiveClass,
      )}
      href={getAppEntryHref(to)}
    >
      {children}
    </a>
  )
}

const topLevelItems: {
  icon: React.ComponentType<{ className?: string }>
  id: SidebarItemId
  labelKey: string
}[] = [
  { icon: PanelsTopLeft, id: 'open-tabs', labelKey: 'sidebar.openTabs' },
  {
    icon: MessageCircleMore,
    id: 'ai-chat',
    labelKey: 'sidebar.chat',
  },
  {
    icon: BarChart3,
    id: 'analytics',
    labelKey: 'sidebar.analytics',
  },
  {
    icon: Clock3,
    id: 'periodic-execution',
    labelKey: 'sidebar.periodicExecution',
  },
  { icon: GraduationCap, id: 'academy', labelKey: 'sidebar.academy' },
]

const tabListItems: {
  icon: React.ComponentType<{ className?: string }>
  id: SidebarItemId
  labelKey: string
}[] = [
  {
    icon: Globe,
    id: 'saved-tabs-domain',
    labelKey: 'savedTabs.viewMode.domain',
  },
  {
    icon: Folder,
    id: 'saved-tabs-custom',
    labelKey: 'savedTabs.viewMode.custom',
  },
]

const expandedPrimaryButtonClass = 'rounded-xl p-0'
const expandedNavLinkClass =
  'flex min-h-11 w-full min-w-0 items-center justify-start gap-2 rounded-lg px-3 text-base font-medium transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
const expandedNavLinkActiveClass =
  'bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[inset_3px_0_0_0_var(--primary)]'
const expandedSubmenuClass =
  'mx-0 mt-1 ml-4 gap-1.5 border-sidebar-border/70 px-0 py-0 pl-4'
const iconRailLinkClass =
  'flex size-11 items-center justify-center rounded-2xl text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer'
const iconRailLinkActiveClass =
  'bg-sidebar-accent font-semibold text-sidebar-accent-foreground ring-1 ring-primary ring-inset'
const ICON_RAIL_WIDTH_PX = 48
const EXPANDED_SIDEBAR_WIDTH_PX = 256
const SIDEBAR_WIDTH_STORAGE_KEY = 'tabbin-extension-sidebar-width'

type RailItem = {
  icon: React.ComponentType<{ className?: string }>
  isActive: boolean
  label: string
  to?: string
  href?: string
  rel?: string
  target?: string
}

const IconRailLink = ({
  icon: Icon,
  isActive,
  label,
  to,
  href,
  rel,
  target,
}: RailItem) => {
  const isInRouterContext = useInRouterContext()
  const className = cn(
    iconRailLinkClass,
    isActive ? iconRailLinkActiveClass : 'bg-transparent',
  )

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {to && isInRouterContext ? (
          <Link
            aria-current={isActive ? 'page' : undefined}
            aria-label={label}
            className={className}
            data-active={isActive}
            to={to}
          >
            <Icon className='size-5 shrink-0' />
          </Link>
        ) : (
          <a
            aria-current={isActive ? 'page' : undefined}
            aria-label={label}
            className={className}
            data-active={isActive}
            href={to ? getAppEntryHref(to) : href}
            rel={rel}
            target={target}
          >
            <Icon className='size-5 shrink-0' />
          </a>
        )}
      </TooltipTrigger>
      <TooltipContent side='right' align='center'>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

const TabListSubItem = ({
  item,
  isActive,
}: {
  item: (typeof tabListItems)[number]
  isActive: boolean
}) => {
  const { t } = useI18n()
  const label = t(item.labelKey)

  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        asChild
        className='h-11 gap-3 rounded-xl px-4 text-base'
        isActive={isActive}
      >
        <LinkLabel to={getAppRoute(item.id)} isActive={isActive} label={label}>
          <item.icon className='size-4' />
          <span>{label}</span>
        </LinkLabel>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  )
}

const TopLevelNavItem = ({
  item,
  isActive,
}: {
  item: (typeof topLevelItems)[number]
  isActive: boolean
}) => {
  const { t } = useI18n()
  const label = t(item.labelKey)
  // The preview badge is visual only, so the accessible name and the
  // collapsed tooltip must carry the preview state explicitly.
  const accessibleLabel =
    item.id === 'academy' ? `${label} ${t('sidebar.academyPreview')}` : label

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        className={expandedPrimaryButtonClass}
        size='lg'
        tooltip={accessibleLabel}
        asChild
      >
        <LinkLabel
          to={getAppRoute(item.id)}
          isActive={isActive}
          label={accessibleLabel}
        >
          <item.icon className='size-5 shrink-0' />
          {item.id === 'academy' ? (
            <span className='flex min-w-0 flex-col items-start leading-tight group-data-[collapsible=icon]:hidden'>
              <span>{label}</span>
              <span className='text-xs font-medium whitespace-nowrap text-muted-foreground'>
                {t('sidebar.academyPreview')}
              </span>
            </span>
          ) : (
            <span className='group-data-[collapsible=icon]:hidden'>
              {label}
            </span>
          )}
        </LinkLabel>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

const HeaderSection = ({
  isIconCollapsed,
  onExpand,
  onCollapse,
}: {
  isIconCollapsed: boolean
  onExpand: () => void
  onCollapse: () => void
}) => {
  const { t } = useI18n()

  return (
    <div
      className='flex items-center justify-between gap-2 rounded-lg py-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0'
      data-testid='sidebar-header-row'
    >
      {isIconCollapsed ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              aria-label={t('sidebar.open')}
              className={iconRailLinkClass}
              onClick={onExpand}
              size='icon'
              type='button'
              variant='ghost'
            >
              <PanelLeft className='size-5 shrink-0' />
            </Button>
          </TooltipTrigger>
          <TooltipContent side='right' align='center'>
            {t('sidebar.open')}
          </TooltipContent>
        </Tooltip>
      ) : (
        <div className='flex items-center gap-2'>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label={t('sidebar.collapse')}
                className={iconRailLinkClass}
                onClick={onCollapse}
                size='icon'
                type='button'
                variant='ghost'
              >
                <PanelLeft className='size-5 shrink-0' />
              </Button>
            </TooltipTrigger>
            <TooltipContent side='right' align='center'>
              {t('sidebar.collapse')}
            </TooltipContent>
          </Tooltip>
          <div className='min-w-0 group-data-[collapsible=icon]:hidden'>
            <p className='text-3xl leading-none font-semibold'>TABBIN</p>
          </div>
        </div>
      )}
      {!isIconCollapsed ? (
        <div aria-hidden='true' className='size-11 shrink-0' />
      ) : null}
    </div>
  )
}

const CollapsedNav = ({ items }: { items: RailItem[] }) => (
  <div className='flex h-full flex-col items-center'>
    <div className='flex flex-col items-center gap-3 pt-2'>
      {items.map((item) => (
        <IconRailLink {...item} key={item.label} />
      ))}
    </div>
  </div>
)

const ExpandedNav = ({
  state,
  savedTabsHref,
}: {
  state: SidebarState
  savedTabsHref: string
}) => {
  const { t } = useI18n()

  return (
    <SidebarMenu className='gap-1.5'>
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={state.item.startsWith('saved-tabs-')}
          className={expandedPrimaryButtonClass}
          size='lg'
          tooltip={t('sidebar.tabList')}
          asChild
        >
          <LinkLabel
            to={savedTabsHref}
            isActive={state.item.startsWith('saved-tabs-')}
            label={t('sidebar.tabList')}
          >
            <FolderTree className='size-5 shrink-0' />
            <span className='group-data-[collapsible=icon]:hidden'>
              {t('sidebar.tabList')}
            </span>
          </LinkLabel>
        </SidebarMenuButton>
        <SidebarMenuSub className={expandedSubmenuClass}>
          {tabListItems.map((item) => (
            <TabListSubItem
              key={item.id}
              item={item}
              isActive={state.item === item.id}
            />
          ))}
        </SidebarMenuSub>
      </SidebarMenuItem>
      {topLevelItems.map((item) => (
        <TopLevelNavItem
          key={item.id}
          item={item}
          isActive={state.item === item.id}
        />
      ))}
    </SidebarMenu>
  )
}

const FooterSection = ({
  isIconCollapsed,
  optionItem,
  isActive,
}: {
  isIconCollapsed: boolean
  optionItem: {
    icon: React.ComponentType<{ className?: string }>
    id: 'options'
    label: string
  }
  isActive: boolean
}) => {
  if (isIconCollapsed) {
    return (
      <IconRailLink
        icon={optionItem.icon}
        isActive={isActive}
        label={optionItem.label}
        to={getAppRoute(optionItem.id)}
      />
    )
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          className='rounded-xl p-0'
          tooltip={optionItem.label}
          asChild
        >
          <LinkLabel
            to={getAppRoute(optionItem.id)}
            isActive={isActive}
            label={optionItem.label}
          >
            <optionItem.icon className='size-5 shrink-0' />
            <span className='group-data-[collapsible=icon]:hidden'>
              {optionItem.label}
            </span>
          </LinkLabel>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export const ExtensionSidebar = ({
  state,
  shortcutPage = state.item,
}: ExtensionSidebarProps) => {
  const { t } = useI18n()
  const { open, setOpen, setSidebarWidth, sidebarWidth } = useSidebar()
  const isIconCollapsed = open && sidebarWidth <= ICON_RAIL_WIDTH_PX
  const handleCollapseSidebar = useCallback(() => {
    setOpen(true)
    setSidebarWidth(ICON_RAIL_WIDTH_PX)

    writeLocalStorage(SIDEBAR_WIDTH_STORAGE_KEY, String(ICON_RAIL_WIDTH_PX))
  }, [setOpen, setSidebarWidth])
  const handleExpandSidebar = useCallback(() => {
    setOpen(true)
    setSidebarWidth(EXPANDED_SIDEBAR_WIDTH_PX)

    writeLocalStorage(
      SIDEBAR_WIDTH_STORAGE_KEY,
      String(EXPANDED_SIDEBAR_WIDTH_PX),
    )
  }, [setOpen, setSidebarWidth])
  const savedTabsHref = getSavedTabsEntryRoute()
  const railItems: RailItem[] = useMemo(
    () => [
      {
        icon: FolderTree,
        isActive: state.item.startsWith('saved-tabs-'),
        label: t('sidebar.tabList'),
        to: savedTabsHref,
      },
      ...topLevelItems.map((item) => ({
        icon: item.icon,
        isActive: state.item === item.id,
        label:
          item.id === 'academy'
            ? `${t(item.labelKey)} ${t('sidebar.academyPreview')}`
            : t(item.labelKey),
        to: getAppRoute(item.id),
      })),
    ],
    [state.item, t, savedTabsHref],
  )
  const optionItem = useMemo(
    () => ({
      icon: Wrench,
      id: 'options' as const,
      label: t('sidebar.options'),
    }),
    [t],
  )

  return (
    <>
      <Sidebar inert={!open}>
        <SidebarHeader
          className={cn('gap-1 px-3 py-3', isIconCollapsed && 'px-0 py-2')}
        >
          <HeaderSection
            isIconCollapsed={isIconCollapsed}
            onExpand={handleExpandSidebar}
            onCollapse={handleCollapseSidebar}
          />
        </SidebarHeader>

        <SidebarContent className={cn(isIconCollapsed && 'items-center')}>
          <SidebarGroup className={cn(isIconCollapsed && 'w-full px-0 py-2')}>
            <SidebarGroupContent>
              {isIconCollapsed ? (
                <CollapsedNav items={railItems} />
              ) : (
                <ExpandedNav state={state} savedTabsHref={savedTabsHref} />
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter
          className={cn(
            'border-t border-sidebar-border p-3',
            isIconCollapsed && 'items-center px-0 py-3',
          )}
        >
          <FooterSection
            isIconCollapsed={isIconCollapsed}
            optionItem={optionItem}
            isActive={state.item === optionItem.id}
          />
          {open && (
            <KeyboardShortcutsHelp
              compact={isIconCollapsed}
              page={shortcutPage}
            />
          )}
        </SidebarFooter>
      </Sidebar>
      {!open && (
        <div className='flex shrink-0 items-end border-r border-border bg-sidebar py-3 text-sidebar-foreground'>
          <KeyboardShortcutsHelp compact page={shortcutPage} />
        </div>
      )}
    </>
  )
}
