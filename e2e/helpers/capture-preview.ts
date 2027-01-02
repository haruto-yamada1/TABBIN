import assert from 'node:assert/strict'

import type { BrowserContext, Worker } from '@playwright/test'

import { expect } from './extension'

export const openPreviewPage = async (context: BrowserContext) => {
  const findPreview = () =>
    context.pages().find((page) => page.url().endsWith('/capture-preview.html'))
  await expect.poll(() => Boolean(findPreview())).toBe(true)
  const page = findPreview()
  assert.ok(page)
  return page
}

export const requestMenuPreview = async (
  worker: Worker,
  sourceUrl: string,
  menuId: 'saveAllTabs' | 'saveAllWindowsTabs',
) =>
  worker.evaluate(
    async ({ url, menuItemId }) => {
      const [tab] = await chrome.tabs.query({ url })
      const event = chrome.contextMenus.onClicked
      // Chrome adds dispatch at runtime, so @types/chrome does not declare it.
      const dispatch: unknown = Reflect.get(event, 'dispatch')
      if (!tab || typeof dispatch !== 'function') {
        throw new Error('Cannot dispatch the native context menu event')
      }
      Reflect.apply(dispatch, event, [{ editable: false, menuItemId }, tab])
    },
    { url: sourceUrl, menuItemId: menuId },
  )
