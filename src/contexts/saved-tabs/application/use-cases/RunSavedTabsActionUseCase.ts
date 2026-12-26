import type { BrowserTabPort } from '@/contexts/saved-tabs/application/ports/BrowserTabPort'
import type { BrowserWindowPort } from '@/contexts/saved-tabs/application/ports/BrowserWindowPort'
import type { MessagingPort } from '@/contexts/saved-tabs/application/ports/MessagingPort'

import type { FindUrlRecordByUrlUseCase } from './FindUrlRecordByUrlUseCase'

type Drag = {
  readonly dragId: string
  readonly groupId: string
  readonly url: string
  readonly urlRecordId?: string
}

export const signalUrlDrag = async (
  port: Pick<MessagingPort, 'send'>,
  phase: 'start' | 'drop',
  drag: Drag,
) => {
  if (phase === 'start') {
    await port.send({ ...drag, action: 'urlDragStarted' })
    return
  }
  await port.send({ ...drag, action: 'urlDropped', fromExternal: true })
}

export const requestTabSave = async (port: Pick<MessagingPort, 'send'>) => {
  const response = await port.send({ action: 'saveAllOpenTabs' })
  if (response?.status === 'error') {
    throw new Error('saveAllOpenTabs failed in background')
  }
}

export const openByUrl = async (
  deps: {
    find: FindUrlRecordByUrlUseCase
    browser: Pick<BrowserTabPort, 'open'>
    openSaved: (id: string) => Promise<void>
  },
  url: string,
) => {
  const { record } = await deps.find({ url })
  if (record) {
    await deps.openSaved(record.id)
    return
  }
  await deps.browser.open({ url })
}

export const openUrlList = async (
  deps: {
    browserTabPort: BrowserTabPort
    browserWindowPort?: BrowserWindowPort
  },
  items: readonly { url: string }[],
  options: { openAllInNewWindow: boolean; openUrlInBackground: boolean },
) => {
  if (items.length === 0) {
    return
  }
  if (options.openAllInNewWindow && deps.browserWindowPort) {
    await deps.browserWindowPort.openWithUrls({
      urls: items.map((item) => item.url),
      focused: !options.openUrlInBackground,
    })
    return
  }
  await Promise.all(
    items.map(async ({ url }) =>
      deps.browserTabPort.open({ url, active: !options.openUrlInBackground }),
    ),
  )
}
