import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { text } from 'node:stream/consumers'
import { setTimeout as delay } from 'node:timers/promises'

import { z } from 'zod'

const OLLAMA_PORT = 11_434
const chatRequestSchema = z.object({ stream: z.boolean().optional() })

export type FakeOllama = {
  /** Chat requests whose connection was closed before the answer finished. */
  cancelledChats: () => number
  receivedChats: () => number
  sentTokens: () => number
}

const createChunk = (content: string, done: boolean) => ({
  created_at: '2027-01-01T00:00:00Z',
  done,
  ...(done ? { done_reason: 'stop', eval_count: 3, prompt_eval_count: 2 } : {}),
  message: { content, role: 'assistant' },
  model: 'e2e-model',
})

/**
 * A real HTTP server on Ollama's port. Like Ollama, it sends nothing, not even
 * response headers, until the first token is ready. A request that opts out of
 * streaming gets nothing until the last token is ready.
 */
export const withFakeOllama = async (
  {
    firstTokenDelayMs,
    tokenIntervalMs = 0,
    tokens,
  }: {
    firstTokenDelayMs: number
    tokenIntervalMs?: number
    tokens: readonly string[]
  },
  run: (ollama: FakeOllama) => Promise<void>,
) => {
  let receivedChats = 0
  let cancelledChats = 0
  let sentTokens = 0
  const answerChat = async (
    request: IncomingMessage,
    response: ServerResponse,
  ) => {
    receivedChats += 1
    const connection = new AbortController()
    response.on('close', () => {
      if (!response.writableFinished) {
        cancelledChats += 1
      }
      connection.abort()
    })
    // Ollama streams unless the request opts out.
    const { stream = true } = chatRequestSchema.parse(
      JSON.parse(await text(request)),
    )
    const generateFrom = async (index: number): Promise<void> => {
      const token = tokens[index]
      if (token === undefined) {
        return
      }
      await delay(index === 0 ? firstTokenDelayMs : tokenIntervalMs, null, {
        signal: connection.signal,
      })
      if (stream) {
        response.write(`${JSON.stringify(createChunk(token, false))}\n`)
        sentTokens += 1
      }
      await generateFrom(index + 1)
    }
    await generateFrom(0)
    response.end(
      `${JSON.stringify(createChunk(stream ? '' : tokens.join(''), true))}\n`,
    )
  }
  const server = createServer((request, response) => {
    if (request.url !== '/api/chat') {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ models: [{ name: 'e2e-model' }] }))
      return
    }
    answerChat(request, response).catch(() => {
      // The client went away, so generation stops as it does in Ollama.
      response.destroy()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(OLLAMA_PORT, '127.0.0.1', resolve)
  })
  try {
    await run({
      cancelledChats: () => cancelledChats,
      receivedChats: () => receivedChats,
      sentTokens: () => sentTokens,
    })
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error)
        } else {
          resolve()
        }
      })
      server.closeAllConnections()
    })
  }
}
