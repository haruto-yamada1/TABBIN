import { createServer } from 'node:http'

export const withLocalPage = async (run: (origin: string) => Promise<void>) => {
  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end(
      '<title>Selected tab fixture</title><h1>Article</h1><script>addEventListener("hashchange",()=>{document.title="Updated article title"})</script>',
    )
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Missing fixture port')
    }
    await run(`http://127.0.0.1:${address.port}`)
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
