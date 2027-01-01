import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { chromium, expect } from '@playwright/test'
import { z } from 'zod'

const extensionPath =
  process.env.TABBIN_E2E_EXTENSION_PATH ??
  path.join(process.cwd(), '.output', 'chrome-mv3')

const commandResponseSchema = z.object({
  error: z.object({ message: z.string() }).optional(),
  id: z.number(),
  result: z.unknown().optional(),
})
const evaluationSchema = z.object({
  exceptionDetails: z.unknown().optional(),
  result: z.object({ value: z.unknown().optional() }),
})
const targetsSchema = z.object({
  targetInfos: z.array(
    z.object({ attached: z.boolean(), type: z.string(), url: z.string() }),
  ),
})
const pageTargetSchema = z.object({ webSocketDebuggerUrl: z.string() })
const serviceWorkerVersionsSchema = z.object({
  method: z.literal('ServiceWorker.workerVersionUpdated'),
  params: z.object({
    versions: z.array(
      z.object({
        runningStatus: z.string(),
        scriptURL: z.string(),
        versionId: z.string(),
      }),
    ),
  }),
})

/** Chrome derives an unpacked extension's ID from its absolute path. */
const getUnpackedExtensionId = (directory: string) =>
  createHash('sha256')
    .update(directory)
    .digest('hex')
    .slice(0, 32)
    .replaceAll(/./gu, (digit) =>
      String.fromCodePoint(97 + Number.parseInt(digit, 16)),
    )

type DevToolsConnection = {
  close: () => void
  onEvent: (listener: (event: unknown) => void) => void
  send: (method: string, params?: Record<string, unknown>) => Promise<unknown>
}

const connectDevTools = async (url: string): Promise<DevToolsConnection> => {
  const socket = new WebSocket(url)
  const pending = new Map<number, PromiseWithResolvers<unknown>>()
  const eventListeners: ((event: unknown) => void)[] = []
  let lastId = 0
  socket.addEventListener('message', ({ data }) => {
    const message: unknown = JSON.parse(String(data))
    const response = commandResponseSchema.safeParse(message)
    if (!response.success) {
      for (const listener of eventListeners) {
        listener(message)
      }
      return
    }
    const command = pending.get(response.data.id)
    pending.delete(response.data.id)
    if (response.data.error) {
      command?.reject(new Error(response.data.error.message))
      return
    }
    command?.resolve(response.data.result)
  })
  socket.addEventListener('close', () => {
    for (const command of pending.values()) {
      command.reject(new Error('The DevTools connection was closed.'))
    }
    pending.clear()
  })
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => {
      resolve()
    })
    socket.addEventListener('error', () => {
      reject(new Error('Could not open the DevTools connection.'))
    })
  })
  return {
    close: () => {
      socket.close()
    },
    onEvent: (listener) => {
      eventListeners.push(listener)
    },
    send: async (method, params = {}) => {
      lastId += 1
      const command = Promise.withResolvers<unknown>()
      pending.set(lastId, command)
      socket.send(JSON.stringify({ id: lastId, method, params }))
      return command.promise
    },
  }
}

export type UndebuggedExtension = {
  /** Runs a self-contained function in the extension page, never in the worker. */
  evaluate: <Result>(run: () => Result | Promise<Result>) => Promise<unknown>
  insertText: (text: string) => Promise<void>
  openPage: (pathname: string) => Promise<void>
  /** Attached flags of every live extension worker, read without attaching. */
  readWorkerAttachments: () => Promise<boolean[]>
  screenshot: () => Promise<Buffer>
  stopWorker: () => Promise<void>
}

/**
 * Playwright attaches DevTools to every service worker it can see, and Chrome
 * never stops an idle worker while DevTools is attached. This fixture starts the
 * same Chromium without Playwright and attaches only to the extension page, so
 * the worker lives and dies exactly as it does for users.
 */
export const withUndebuggedExtension = async (
  run: (extension: UndebuggedExtension) => Promise<void>,
) => {
  const extensionDirectory = await realpath(extensionPath)
  const extensionOrigin = `chrome-extension://${getUnpackedExtensionId(extensionDirectory)}/`
  const userDataDir = await mkdtemp(
    path.join(os.tmpdir(), 'tabbin-undebugged-e2e-'),
  )
  const browserProcess = spawn(
    chromium.executablePath(),
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-sandbox',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      `--disable-extensions-except=${extensionDirectory}`,
      `--load-extension=${extensionDirectory}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  const exited = new Promise<void>((resolve) => {
    browserProcess.once('exit', () => {
      resolve()
    })
    browserProcess.once('error', () => {
      resolve()
    })
  })
  const connections: DevToolsConnection[] = []
  const connect = async (url: string) => {
    const connection = await connectDevTools(url)
    connections.push(connection)
    return connection
  }

  try {
    let endpoint: string[] = []
    await expect(async () => {
      const content = await readFile(
        path.join(userDataDir, 'DevToolsActivePort'),
        'utf8',
      )
      endpoint = content.trim().split('\n')
      expect(endpoint).toHaveLength(2)
    }).toPass({ timeout: 15_000 })
    const [port = '', browserPath = ''] = endpoint
    const browser = await connect(`ws://127.0.0.1:${port}${browserPath}`)

    const readWorkers = async () => {
      const { targetInfos } = targetsSchema.parse(
        await browser.send('Target.getTargets'),
      )
      return targetInfos.filter(
        ({ type, url }) =>
          type === 'service_worker' && url.startsWith(extensionOrigin),
      )
    }
    let workerUrl = ''
    await expect(async () => {
      const workers = await readWorkers()
      expect(workers).toHaveLength(1)
      workerUrl = workers[0]?.url ?? ''
    }).toPass({ timeout: 15_000 })

    const openTarget = await fetch(
      `http://127.0.0.1:${port}/json/new?about:blank`,
      { method: 'PUT' },
    )
    const page = await connect(
      pageTargetSchema.parse(await openTarget.json()).webSocketDebuggerUrl,
    )

    await run({
      evaluate: async (runInPage) => {
        const { exceptionDetails, result } = evaluationSchema.parse(
          await page.send('Runtime.evaluate', {
            awaitPromise: true,
            expression: `(${runInPage.toString()})()`,
            returnByValue: true,
          }),
        )
        if (exceptionDetails !== undefined) {
          throw new Error(JSON.stringify(exceptionDetails))
        }
        return result.value
      },
      insertText: async (text) => {
        await page.send('Input.insertText', { text })
      },
      openPage: async (pathname) => {
        await page.send('Page.navigate', {
          url: new URL(pathname, extensionOrigin).href,
        })
      },
      readWorkerAttachments: async () =>
        (await readWorkers()).map(({ attached }) => attached),
      screenshot: async () => {
        const { data } = z
          .object({ data: z.string() })
          .parse(await page.send('Page.captureScreenshot'))
        return Buffer.from(data, 'base64')
      },
      stopWorker: async () => {
        let versionId = ''
        let runningStatus = ''
        page.onEvent((event) => {
          const update = serviceWorkerVersionsSchema.safeParse(event)
          const version = update.data?.params.versions.find(
            ({ scriptURL }) => scriptURL === workerUrl,
          )
          if (version) {
            ;({ runningStatus, versionId } = version)
          }
        })
        await page.send('ServiceWorker.enable')
        await expect.poll(() => versionId).not.toBe('')
        await page.send('ServiceWorker.stopWorker', { versionId })
        await expect.poll(() => runningStatus).toBe('stopped')
      },
    })
  } finally {
    for (const connection of connections) {
      connection.close()
    }
    browserProcess.kill()
    await exited
    await rm(userDataDir, { force: true, maxRetries: 5, recursive: true })
  }
}
