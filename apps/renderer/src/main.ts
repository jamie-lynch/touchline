import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'
import { pipeline } from 'node:stream/promises'
import { exportRequest } from '@touchline/core'
import { Renderer } from './render.ts'

/** Takes one graphic at a time from the server and sends back the file. It keeps nothing. */
const app = process.env.APP_URL ?? 'http://127.0.0.1:8080'
const renderer = new Renderer()

const server = createServer(async (req, res) => {
  if (req.url === '/health') return void res.end('ok')
  if (req.method !== 'POST' || req.url !== '/render') return void res.writeHead(404).end()
  let out = ''
  try {
    const { matchId, ...rest } = (await json(req)) as { matchId: string }
    const request = exportRequest.parse(rest)
    if (!/^[\w-]+$/.test(matchId)) throw new Error('Not a match id')
    out = join(tmpdir(), `${randomUUID()}.${request.format}`)
    const started = Date.now()
    await renderer.render({ ...request, matchId, app, out })
    console.log(`${request.cue.type} as ${request.format} took ${Date.now() - started} ms`)
    await pipeline(createReadStream(out), res)
  } catch (e) {
    console.error(e)
    if (res.headersSent) res.destroy()
    else res.writeHead(500).end((e as Error).message)
  } finally {
    if (out) await rm(out, { force: true })
  }
})
const port = Number(process.env.PORT ?? 8081)
server.listen(port, process.env.HOST ?? '127.0.0.1', () =>
  console.log(`Renderer is waiting on port ${port}`),
)

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => void renderer.close().finally(() => process.exit(0)))
