import { defineContentScript } from 'wxt/utils/define-content-script'

import { startLinkCapture } from '@/lib/link-capture/content'

export default defineContentScript({
  main: async (ctx) => {
    await startLinkCapture(ctx)
  },
  matches: [],
  registration: 'runtime',
})
