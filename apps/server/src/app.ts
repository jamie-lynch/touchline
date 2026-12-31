import { createReadStream } from 'node:fs'
import fastifyStatic from '@fastify/static'
import websocket from '@fastify/websocket'
import { exportRequest, layOut } from '@touchline/core'
import { MatchService } from '@touchline/service'
import Fastify from 'fastify'
import { ZipFile } from 'yazl'
import { Exports } from './exports.ts'
import { Store } from './store.ts'
import { Writer, WriterError } from './writer.ts'

export interface AppOptions {
  /** SQLite file, or ":memory:". */
  database: string
  /** Built web app to serve, if any. */
  webRoot?: string
  /** Address of the renderer, and where to keep the files it makes. */
  renderer?: string
  exportFolder?: string
  /** Lets Claude write match reports. Without a key, that is left out. */
  claude?: { apiKey: string; baseURL?: string }
  logger?: boolean
}

interface Listener {
  send(data: string): void
}

/** Puts the match service on the network. What each request does is in packages/service. */
export async function buildApp({
  database,
  webRoot,
  renderer,
  exportFolder = 'data/exports',
  claude,
  logger = false,
}: AppOptions) {
  const app = Fastify({ logger })
  const store = new Store(database)
  const listeners = new Map<string, Set<Listener>>()
  const service = new MatchService(store, (matchId, message) => {
    const data = JSON.stringify(message)
    for (const socket of listeners.get(matchId) ?? []) socket.send(data)
  })
  const writer = claude && new Writer(claude.apiKey, claude.baseURL)
  const exports = new Exports(store, exportFolder, renderer)
  app.addHook('onClose', () => {
    exports.close()
    service.close()
    store.close()
  })
  await app.register(websocket)

  app.route({
    method: ['GET', 'POST', 'PUT'],
    url: '/api/*',
    handler: (req, reply) => {
      const { status, body } = service.handle(req.method, req.url.slice('/api'.length), req.body)
      return reply.code(status).send(body)
    },
  })

  type Route = { Params: { id: string; file: string } }
  const notFound = { errors: ['Not found'] }

  /** Reports by Claude. The key stays on the server, so the demo has no version of this either. */
  app.get('/api/writer', () => ({ available: writer !== undefined }))
  app.post<Route>('/api/matches/:id/report/claude', async (req, reply) => {
    const setup = store.setup(req.params.id)
    if (!setup) return reply.code(404).send(notFound)
    if (!writer) return reply.code(503).send({ errors: ['Claude isn’t set up'] })
    const events = store.events(setup.id)
    if (events.length === 0)
      return reply.code(400).send({ errors: ['Nothing has been logged for this match yet'] })
    try {
      const text = layOut(setup, events, await writer.write(setup, events))
      return { text, seq: events.at(-1)!.seq }
    } catch (e) {
      if (!(e instanceof WriterError)) throw e
      return reply.code(502).send({ errors: [e.message] })
    }
  })

  /** Files made from the graphics. These need a renderer, so the demo has no version of them. */
  const files = '/api/matches/:id/exports'
  app.get<Route>(files, (req, reply) =>
    store.setup(req.params.id) ? exports.list(req.params.id) : reply.code(404).send(notFound),
  )
  app.post<Route>(files, (req, reply) => {
    const setup = store.setup(req.params.id)
    if (!setup) return reply.code(404).send(notFound)
    if (!renderer) return reply.code(503).send({ errors: ['The renderer isn’t running'] })
    const parsed = exportRequest.safeParse(req.body)
    if (!parsed.success)
      return reply.code(400).send({ errors: parsed.error.issues.map((i) => i.message) })
    const job = exports.add(setup, parsed.data)
    if (!job) return reply.code(400).send({ errors: ['That entry has no caption'] })
    return reply.code(201).send(job)
  })
  app.delete<Route>(`${files}/:file`, (req, reply) => {
    if (store.export(req.params.file)?.matchId !== req.params.id)
      return reply.code(404).send(notFound)
    exports.remove(req.params.file)
    return {}
  })
  app.get<Route>(`${files}/:file/file`, (req, reply) => {
    const row = store.export(req.params.file)
    if (row?.matchId !== req.params.id || row.status !== 'done')
      return reply.code(404).send(notFound)
    const type = { png: 'image/png', mov: 'video/quicktime', webm: 'video/webm' }
    return reply
      .type(type[row.request.format])
      .header('content-disposition', attachment(row.file))
      .send(createReadStream(exports.path(row.id)))
  })
  app.get<Route>(`${files}/all.zip`, (req, reply) => {
    const rows = store.exports(req.params.id).filter((r) => r.status === 'done')
    if (rows.length === 0) return reply.code(404).send(notFound)
    const zip = new ZipFile()
    const used = new Set<string>()
    for (const { id, file } of rows) {
      let name = file
      for (let n = 2; used.has(name); n++) name = file.replace(/(\.\w+)$/, `-${n}$1`)
      used.add(name)
      // Pictures and video are already compressed.
      zip.addFile(exports.path(id), name, { compress: false })
    }
    zip.end()
    return reply
      .type('application/zip')
      .header('content-disposition', attachment('touchline-graphics.zip'))
      .send(zip.outputStream)
  })

  /** Sends the whole match on connecting, then each change as it happens. */
  app.get<{ Params: { id: string } }>(
    '/api/matches/:id/live',
    { websocket: true },
    (socket, req) => {
      const { id } = req.params
      const hello = service.hello(id)
      if (!hello) return socket.close(4404, 'No such match')
      const group = listeners.get(id) ?? new Set()
      listeners.set(id, group.add(socket))
      socket.on('close', () => {
        group.delete(socket)
        if (group.size === 0) listeners.delete(id)
      })
      socket.on('error', () => socket.close())
      socket.send(JSON.stringify(hello))
    },
  )

  if (webRoot) await app.register(fastifyStatic, { root: webRoot })
  app.setNotFoundHandler((req, reply) => {
    // The web app does its own routing, so any page address gets index.html.
    const page = req.method === 'GET' && !req.url.startsWith('/api/') && !/\.\w+$/.test(req.url)
    if (webRoot && page) return reply.sendFile('index.html')
    return reply.code(404).send({ errors: ['Not found'] })
  })
  return app
}

const attachment = (name: string) => `attachment; filename*=UTF-8''${encodeURIComponent(name)}`
