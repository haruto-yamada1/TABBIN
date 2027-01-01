import browser from 'webextension-polyfill'

import {
  getBrowserUiLocale,
  resolveLanguage,
  syncDocumentLanguage,
} from '@/features/i18n/lib/language'
import { getUserSettings } from '@/lib/storage/settings'

import { messages } from './messages'

const initialize = async () => {
  const button = document.querySelector('button')
  const link = document.querySelector('a')
  const description = document.querySelector('#instructions')
  const error = document.querySelector('[role=alert]')
  if (!button || !link || !description || !error) {
    return
  }
  const settings = await getUserSettings().catch(() => undefined)
  const language = resolveLanguage(
    settings?.language ?? 'system',
    getBrowserUiLocale(),
  )
  syncDocumentLanguage(language)
  const copy = messages[language]
  button.textContent = copy.open
  link.textContent = copy.link
  description.textContent = copy.instructions
  // The launcher's tab ID follows it between windows. Resolve it before
  // the click so open() runs directly in the user gesture.
  const tabId = import.meta.env.FIREFOX
    ? undefined
    : (await browser.tabs.getCurrent().catch(() => undefined))?.id
  button.disabled = false
  const openPanel = async () => {
    error.textContent = ''
    try {
      if (import.meta.env.FIREFOX) {
        await browser.sidebarAction.open()
      } else if (tabId !== undefined) {
        await chrome.sidePanel.open({ tabId })
      } else {
        error.textContent = copy.error
      }
    } catch {
      error.textContent = copy.error
    }
  }
  button.addEventListener('click', () => {
    void openPanel()
  })
}
document.addEventListener('DOMContentLoaded', () => {
  void initialize()
})
