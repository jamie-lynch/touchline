import fastifyStatic from '@fastify/static'
import websocket from '@fastify/websocket'
import { MatchService } from '@touchline/service'
import Fastify from 'fastify'
import { Store } from './store.ts'

export interface AppOptions {
  /** SQLite file, or ":memory:". */
  database: string
  /** Built web app to serve, if any. */
  webRoot?: string
  logger?: boolean
}

interface Listener {
  send(data: string): void
}

/** Puts the match service on the network. What each request does is in packages/service. */
export async function buildApp({ database, webRoot, logger = false }: AppOptions) {
  const app = Fastify({ logger })
  const store = new Store(database)
  const listeners = new Map<string, Set<Listener>>()
  const service = new MatchService(store, (matchId, message) => {
    const data = JSON.stringify(message)
    for (const socket of listeners.get(matchId) ?? []) socket.send(data)
  })
  app.addHook('onClose', () => {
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
