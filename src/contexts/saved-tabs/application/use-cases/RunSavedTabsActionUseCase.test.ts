import { expect, it, vi } from 'vitest'

import {
  openUrlList,
  requestTabSave,
  signalUrlDrag,
} from './RunSavedTabsActionUseCase'

it('opens a new window once without also opening separate tabs', async () => {
  const urls = ['https://a.test', 'https://b.test']
  const openWithUrls = vi.fn(async () => ({ urls }))
  const open = vi.fn(async () => ({ url: 'unused' }))
  await openUrlList(
    { browserTabPort: { open }, browserWindowPort: { openWithUrls } },
    urls.map((url) => ({ url })),
    { openAllInNewWindow: true, openUrlInBackground: true },
  )
  expect(openWithUrls).toHaveBeenCalledExactlyOnceWith({ urls, focused: false })
  expect(open).not.toHaveBeenCalled()
})

it('forwards one drag identity from start to drop', async () => {
  const drag = {
    url: 'https://a.test',
    groupId: 'group',
    dragId: 'stable',
    urlRecordId: 'record',
  }
  const send = vi.fn(async () => undefined)
  await signalUrlDrag({ send }, 'start', drag)
  await signalUrlDrag({ send }, 'drop', drag)
  expect(send).toHaveBeenNthCalledWith(1, { ...drag, action: 'urlDragStarted' })
  expect(send).toHaveBeenNthCalledWith(2, {
    ...drag,
    action: 'urlDropped',
    fromExternal: true,
  })
})

it('reports a failed tab save without leaking the response', async () => {
  const send = vi.fn(async () => ({
    status: 'error',
    cause: 'https://secret.example',
  }))
  await expect(requestTabSave({ send })).rejects.toThrow(
    'saveAllOpenTabs failed in background',
  )
  expect(send).toHaveBeenCalledExactlyOnceWith({ action: 'saveAllOpenTabs' })
})
