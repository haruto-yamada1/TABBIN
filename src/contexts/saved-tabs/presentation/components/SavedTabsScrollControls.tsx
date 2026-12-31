import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { RefObject } from 'react'

import { KeyboardShortcutKeys } from '@/components/KeyboardShortcutKeys'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  getRelativeScrollTarget,
  getScrollControlAvailability,
  scrollContainerToTarget,
} from '@/contexts/saved-tabs/presentation/lib/scroll-controls'
import type {
  ScrollControlAvailability,
  ScrollDirection,
  ScrollTargetType,
} from '@/contexts/saved-tabs/presentation/lib/scroll-controls'
import type { ViewMode } from '@/contexts/saved-tabs/presentation/types/mode'
import { useI18nText } from '@/features/i18n/lib/useI18nText'
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts'
import { getAriaShortcut } from '@/lib/keyboardShortcuts'
import type { KeyboardShortcutId } from '@/lib/keyboardShortcuts'
import { prefersReducedMotion } from '@/lib/reducedMotion'

const HIGHLIGHT_CLASS_NAME = 'saved-tabs-scroll-highlight'
const HIGHLIGHT_DURATION_MS = 1200
const REPEAT_SCROLL_DELAY_MS = 450
const REPEAT_SCROLL_INTERVAL_MS = 220

const initialAvailability: ScrollControlAvailability = {
  isScrollable: false,
  bottom: false,
  nextChild: false,
  nextDomain: false,
  nextParent: false,
  nextProject: false,
  previousChild: false,
  previousDomain: false,
  previousParent: false,
  previousProject: false,
  top: false,
}

const isSameAvailability = (
  a: ScrollControlAvailability,
  b: ScrollControlAvailability,
) =>
  a.isScrollable === b.isScrollable &&
  a.top === b.top &&
  a.bottom === b.bottom &&
  a.nextProject === b.nextProject &&
  a.previousProject === b.previousProject &&
  a.nextParent === b.nextParent &&
  a.previousParent === b.previousParent &&
  a.nextDomain === b.nextDomain &&
  a.previousDomain === b.previousDomain &&
  a.nextChild === b.nextChild &&
  a.previousChild === b.previousChild

type SavedTabsScrollControlsProps = {
  scrollContainerRef: RefObject<HTMLDivElement | null>
  viewMode: ViewMode
}

type ScrollControlButtonProps = {
  ariaLabel: string
  children: React.ReactNode
  disabled: boolean
  onActivate: () => void
  shortcut: KeyboardShortcutId
}

const SavedTabsScrollControlButton = ({
  ariaLabel,
  children,
  disabled,
  onActivate,
  shortcut,
}: ScrollControlButtonProps) => {
  const repeatDelayRef = useRef<number | null>(null)
  const repeatIntervalRef = useRef<number | null>(null)

  const stopRepeating = useCallback(() => {
    if (repeatDelayRef.current !== null) {
      window.clearTimeout(repeatDelayRef.current)
      repeatDelayRef.current = null
    }
    if (repeatIntervalRef.current !== null) {
      window.clearInterval(repeatIntervalRef.current)
      repeatIntervalRef.current = null
    }
  }, [])

  useEffect(() => stopRepeating, [stopRepeating])

  const startRepeating = useCallback(() => {
    if (disabled) {
      return
    }
    stopRepeating()
    repeatDelayRef.current = window.setTimeout(() => {
      repeatIntervalRef.current = window.setInterval(
        onActivate,
        REPEAT_SCROLL_INTERVAL_MS,
      )
    }, REPEAT_SCROLL_DELAY_MS)
  }, [disabled, stopRepeating, onActivate])

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-disabled={disabled}
          aria-label={ariaLabel}
          aria-keyshortcuts={getAriaShortcut(shortcut)}
          disabled={disabled}
          onBlur={stopRepeating}
          onClick={onActivate}
          onMouseDown={startRepeating}
          onMouseLeave={stopRepeating}
          onMouseUp={stopRepeating}
          className='text-muted-foreground hover:text-foreground'
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side='left' className='flex items-center gap-2'>
        {ariaLabel}
        <KeyboardShortcutKeys shortcut={shortcut} />
      </TooltipContent>
    </Tooltip>
  )
}

const useSavedTabsScrollControlsView = ({
  scrollContainerRef,
  viewMode,
}: SavedTabsScrollControlsProps) => {
  const t = useI18nText()
  const [availability, setAvailability] =
    useState<ScrollControlAvailability>(initialAvailability)
  const availabilityRef = useRef(initialAvailability)
  const [announcement, setAnnouncement] = useState('')
  const highlightedTargetRef = useRef<HTMLElement | null>(null)
  const highlightTimeoutRef = useRef<number | null>(null)
  const scrollToTopLabel = t('savedTabs.scrollControls.top', 'Scroll to top')
  const scrollToPreviousParentLabel = t(
    'savedTabs.scrollControls.previousParent',
    'Scroll to previous parent category',
  )
  const scrollToPreviousChildLabel = t(
    'savedTabs.scrollControls.previousChild',
    'Scroll to previous child category',
  )
  const scrollToPreviousDomainLabel = t(
    'savedTabs.scrollControls.previousDomain',
    'Scroll to previous domain',
  )
  const scrollToPreviousProjectLabel = t(
    'savedTabs.scrollControls.previousProject',
    'Scroll to previous project',
  )
  const scrollToNextParentLabel = t(
    'savedTabs.scrollControls.nextParent',
    'Scroll to next parent category',
  )
  const scrollToNextChildLabel = t(
    'savedTabs.scrollControls.nextChild',
    'Scroll to next child category',
  )
  const scrollToNextDomainLabel = t(
    'savedTabs.scrollControls.nextDomain',
    'Scroll to next domain',
  )
  const scrollToNextProjectLabel = t(
    'savedTabs.scrollControls.nextProject',
    'Scroll to next project',
  )
  const scrollToBottomLabel = t(
    'savedTabs.scrollControls.bottom',
    'Scroll to bottom',
  )

  const updateAvailability = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) {
      // Keep the current availability: the pane is gone or not yet mounted,
      // and operations already no-op without a container.
      return
    }
    const next = getScrollControlAvailability(container)
    // Scroll / resize notifications and render-driven re-checks fire often.
    // Only publish a new state when the availability actually changed,
    // otherwise each notification re-renders the controls for no effect.
    if (isSameAvailability(availabilityRef.current, next)) {
      return
    }
    availabilityRef.current = next
    setAvailability(next)
  }, [scrollContainerRef])

  const clearHighlight = useCallback(() => {
    highlightedTargetRef.current?.classList.remove(HIGHLIGHT_CLASS_NAME)
    highlightedTargetRef.current = null
    if (highlightTimeoutRef.current !== null) {
      window.clearTimeout(highlightTimeoutRef.current)
      highlightTimeoutRef.current = null
    }
  }, [])

  const highlightTarget = useCallback(
    (target: HTMLElement) => {
      clearHighlight()
      target.classList.add(HIGHLIGHT_CLASS_NAME)
      highlightedTargetRef.current = target
      highlightTimeoutRef.current = window.setTimeout(
        clearHighlight,
        HIGHLIGHT_DURATION_MS,
      )
    },
    [clearHighlight],
  )

  const announce = useCallback((label: string) => {
    setAnnouncement(label)
  }, [])

  const scrollToTop = useCallback(() => {
    scrollContainerRef.current?.scrollTo({
      behavior: prefersReducedMotion() ? 'instant' : 'smooth',
      top: 0,
    })
    announce(scrollToTopLabel)
  }, [announce, scrollContainerRef, scrollToTopLabel])

  const scrollToBottom = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) {
      return
    }
    container.scrollTo({
      behavior: prefersReducedMotion() ? 'instant' : 'smooth',
      top: container.scrollHeight,
    })
    announce(scrollToBottomLabel)
  }, [announce, scrollContainerRef, scrollToBottomLabel])

  const scrollToRelativeTarget = useCallback(
    (
      targetType: ScrollTargetType,
      direction: ScrollDirection,
      label: string,
    ) => {
      const container = scrollContainerRef.current
      if (!container) {
        return
      }
      const target = getRelativeScrollTarget(container, targetType, direction)
      if (!target) {
        updateAvailability()
        return
      }
      highlightTarget(target)
      scrollContainerToTarget(container, target)
      announce(label)
      updateAvailability()
    },
    [announce, highlightTarget, scrollContainerRef, updateAvailability],
  )

  const scrollToPreviousParent = useCallback(() => {
    scrollToRelativeTarget('parent', 'previous', scrollToPreviousParentLabel)
  }, [scrollToPreviousParentLabel, scrollToRelativeTarget])
  const scrollToPreviousChild = useCallback(() => {
    scrollToRelativeTarget('child', 'previous', scrollToPreviousChildLabel)
  }, [scrollToPreviousChildLabel, scrollToRelativeTarget])
  const scrollToPreviousDomain = useCallback(() => {
    scrollToRelativeTarget('domain', 'previous', scrollToPreviousDomainLabel)
  }, [scrollToPreviousDomainLabel, scrollToRelativeTarget])
  const scrollToPreviousProject = useCallback(() => {
    scrollToRelativeTarget('project', 'previous', scrollToPreviousProjectLabel)
  }, [scrollToPreviousProjectLabel, scrollToRelativeTarget])
  const scrollToNextParent = useCallback(() => {
    scrollToRelativeTarget('parent', 'next', scrollToNextParentLabel)
  }, [scrollToNextParentLabel, scrollToRelativeTarget])
  const scrollToNextChild = useCallback(() => {
    scrollToRelativeTarget('child', 'next', scrollToNextChildLabel)
  }, [scrollToNextChildLabel, scrollToRelativeTarget])
  const scrollToNextDomain = useCallback(() => {
    scrollToRelativeTarget('domain', 'next', scrollToNextDomainLabel)
  }, [scrollToNextDomainLabel, scrollToRelativeTarget])
  const scrollToNextProject = useCallback(() => {
    scrollToRelativeTarget('project', 'next', scrollToNextProjectLabel)
  }, [scrollToNextProjectLabel, scrollToRelativeTarget])

  const isCustomMode = viewMode === 'custom'
  useKeyboardShortcuts([
    ['top', availability.top ? scrollToTop : undefined],
    ['bottom', availability.bottom ? scrollToBottom : undefined],
    ['previousProject', isCustomMode ? scrollToPreviousProject : undefined],
    ['nextProject', isCustomMode ? scrollToNextProject : undefined],
    ['previousParent', isCustomMode ? undefined : scrollToPreviousParent],
    ['nextParent', isCustomMode ? undefined : scrollToNextParent],
    ['previousChild', isCustomMode ? undefined : scrollToPreviousChild],
    ['nextChild', isCustomMode ? undefined : scrollToNextChild],
    ['previousDomain', isCustomMode ? undefined : scrollToPreviousDomain],
    ['nextDomain', isCustomMode ? undefined : scrollToNextDomain],
  ])

  // Publish the first availability before paint so the controls column does
  // not appear after the list has already laid out without it.
  useLayoutEffect(() => {
    const container = scrollContainerRef.current
    if (!container) {
      return
    }

    const handleScroll = () => {
      updateAvailability()
    }

    updateAvailability()
    container.addEventListener('scroll', handleScroll, { passive: true })

    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(updateAvailability)
    resizeObserver?.observe(container)
    // Card expand/collapse is local state inside the list items, so this
    // component does not re-render and the container's own box does not
    // change when the content grows or shrinks. Observe the content
    // element as well so list height changes re-evaluate scrollability.
    for (const child of container.children) {
      resizeObserver?.observe(child)
    }

    // eslint-disable-next-line typescript/consistent-return
    return () => {
      container.removeEventListener('scroll', handleScroll)
      resizeObserver?.disconnect()
    }
  }, [scrollContainerRef, updateAvailability])

  // List content changes always arrive as React renders of the surrounding
  // tree, so re-check after each render. (Observing DOM mutations instead
  // re-evaluated geometry mid-render and perturbed the initial data load.)
  useEffect(() => {
    updateAvailability()
  })

  useEffect(
    () => () => {
      clearHighlight()
    },
    [clearHighlight],
  )

  if (!availability.isScrollable) {
    return (
      <>
        {/* Reserve the controls column so the list layout stays stable
            while content loads; only the buttons are hidden. */}
        <div
          aria-hidden='true'
          className='flex h-full w-12 shrink-0 bg-background/80'
        />
        <output aria-live='polite' className='sr-only'>
          {announcement}
        </output>
      </>
    )
  }

  return (
    <TooltipProvider delayDuration={0}>
      <div className='flex h-full w-12 shrink-0 items-center justify-center border-l border-border bg-background/80'>
        <div
          className='flex flex-col gap-2 opacity-100'
          data-testid='scroll-button-group'
        >
          <SavedTabsScrollControlButton
            ariaLabel={scrollToTopLabel}
            disabled={!availability.top}
            onActivate={scrollToTop}
            shortcut='top'
          >
            <ArrowUpToLine size={16} />
          </SavedTabsScrollControlButton>
          {isCustomMode ? (
            <>
              <SavedTabsScrollControlButton
                ariaLabel={scrollToPreviousProjectLabel}
                disabled={!availability.previousProject}
                onActivate={scrollToPreviousProject}
                shortcut='previousProject'
              >
                <ChevronsUp size={16} />
              </SavedTabsScrollControlButton>
              <div className='my-1 h-px bg-border' />
              <SavedTabsScrollControlButton
                ariaLabel={scrollToNextProjectLabel}
                disabled={!availability.nextProject}
                onActivate={scrollToNextProject}
                shortcut='nextProject'
              >
                <ChevronsDown size={16} />
              </SavedTabsScrollControlButton>
            </>
          ) : (
            <>
              <SavedTabsScrollControlButton
                ariaLabel={scrollToPreviousParentLabel}
                disabled={!availability.previousParent}
                onActivate={scrollToPreviousParent}
                shortcut='previousParent'
              >
                <ChevronsUp size={16} />
              </SavedTabsScrollControlButton>
              <SavedTabsScrollControlButton
                ariaLabel={scrollToPreviousDomainLabel}
                disabled={!availability.previousDomain}
                onActivate={scrollToPreviousDomain}
                shortcut='previousDomain'
              >
                <ArrowUp size={16} />
              </SavedTabsScrollControlButton>
              <SavedTabsScrollControlButton
                ariaLabel={scrollToPreviousChildLabel}
                disabled={!availability.previousChild}
                onActivate={scrollToPreviousChild}
                shortcut='previousChild'
              >
                <ChevronUp size={16} />
              </SavedTabsScrollControlButton>
              <div className='my-1 h-px bg-border' />
              <SavedTabsScrollControlButton
                ariaLabel={scrollToNextChildLabel}
                disabled={!availability.nextChild}
                onActivate={scrollToNextChild}
                shortcut='nextChild'
              >
                <ChevronDown size={16} />
              </SavedTabsScrollControlButton>
              <SavedTabsScrollControlButton
                ariaLabel={scrollToNextDomainLabel}
                disabled={!availability.nextDomain}
                onActivate={scrollToNextDomain}
                shortcut='nextDomain'
              >
                <ArrowDown size={16} />
              </SavedTabsScrollControlButton>
              <SavedTabsScrollControlButton
                ariaLabel={scrollToNextParentLabel}
                disabled={!availability.nextParent}
                onActivate={scrollToNextParent}
                shortcut='nextParent'
              >
                <ChevronsDown size={16} />
              </SavedTabsScrollControlButton>
            </>
          )}
          <SavedTabsScrollControlButton
            ariaLabel={scrollToBottomLabel}
            disabled={!availability.bottom}
            onActivate={scrollToBottom}
            shortcut='bottom'
          >
            <ArrowDownToLine size={16} />
          </SavedTabsScrollControlButton>
        </div>
        <output aria-live='polite' className='sr-only'>
          {announcement}
        </output>
      </div>
    </TooltipProvider>
  )
}

const SavedTabsScrollControls = (props: SavedTabsScrollControlsProps) =>
  useSavedTabsScrollControlsView(props)

export { SavedTabsScrollControls }
