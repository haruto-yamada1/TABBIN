import { browser } from 'wxt/browser'

import type { AppLanguage } from '@/features/i18n/messages'
import { logger } from '@/lib/logging/logger'
import { CAPTURE_PREVIEW_PATH } from '@/types/capture-preview'
import type { CapturePreview } from '@/types/capture-preview'

import type { CapturePlan } from './capture-plan'

const SESSION_KEY = 'pendingCapturePreview'
const PREVIEW_DURATION_MS = 900_000

type PreviewTab = Pick<
  CapturePlan['includedTabs'][number],
  'id' | 'windowId' | 'url' | 'pinned'
>

type PendingCapturePreview = {
  readonly preview: CapturePreview
  readonly tabs: readonly PreviewTab[]
  readonly closeTargetIds: readonly number[]
  readonly language: AppLanguage
  readonly expiresAt: number
  readonly tabId: number
}

type BulkCaptureScope = CapturePreview['scope']

export const isBulkCaptureScope = (scope: string): scope is BulkCaptureScope =>
  scope === 'saveWindowTabs' || scope === 'saveAllWindowsTabs'

// Serialize creation, reads and consumption within a worker. Consuming the
// session record before persistence also rejects replay after an MV3 restart.
let pendingOperation: Promise<unknown> = Promise.resolve()

const withPreviewSession = async <T>(
  operation: () => Promise<T>,
): Promise<T> => {
  const next = pendingOperation.then(operation)
  pendingOperation = next.catch(() => {})
  return next
}

const readPreview = async () =>
  (
    await browser.storage.session.get<{
      [SESSION_KEY]?: PendingCapturePreview
    }>(SESSION_KEY)
  )[SESSION_KEY]

const removePreview = async () => browser.storage.session.remove(SESSION_KEY)

export const openCapturePreview = async (
  plan: CapturePlan,
  scope: BulkCaptureScope,
  language: AppLanguage,
  windowId: number | undefined,
): Promise<void> =>
  withPreviewSession(async () => {
    // A newer invocation supersedes the earlier preview. Only one browser
    // snapshot is retained, and tab IDs are scoped to this browser session.
    await removePreview()
    const tab = await browser.tabs.create({
      url: browser.runtime.getURL(CAPTURE_PREVIEW_PATH),
      ...(windowId === undefined ? {} : { windowId }),
    })
    if (tab.id === undefined) {
      throw new Error('Capture preview tab unavailable')
    }
    const pending: PendingCapturePreview = {
      preview: {
        scope,
        rows: [...plan.reviewRows],
        included: plan.includedTabs.length,
        excluded: plan.excludedReasons.length,
        close: plan.closeTargetIds.length,
      },
      tabs: plan.includedTabs.map(({ id, windowId, url, pinned }) => ({
        id,
        windowId,
        url,
        pinned,
      })),
      closeTargetIds: plan.closeTargetIds,
      language,
      expiresAt: Date.now() + PREVIEW_DURATION_MS,
      tabId: tab.id,
    }
    await browser.storage.session.set({ [SESSION_KEY]: pending })
  })

export const readCapturePreview = async (
  tabId: number,
  consume: boolean,
): Promise<PendingCapturePreview | undefined> =>
  withPreviewSession(async () => {
    const pending = await readPreview()
    if (!pending || pending.tabId !== tabId) {
      return undefined
    }
    const expired = pending.expiresAt <= Date.now()
    if (consume || expired) {
      await removePreview()
    }
    return expired ? undefined : pending
  })

export const registerCapturePreviewCleanup = (): void => {
  browser.tabs.onRemoved.addListener((tabId) => {
    void readCapturePreview(tabId, true).catch(() => {
      logger.warn('background_capture_preview_cleanup_failed')
    })
  })
}
