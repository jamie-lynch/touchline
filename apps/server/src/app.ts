import { randomUUID } from 'node:crypto'
import fastifyStatic from '@fastify/static'
import websocket from '@fastify/websocket'
import {
  airChange,
  changeAir,
  eventErrors,
  matchEventSchema,
  newMatchSchema,
  sportOf,
  videoSchema,
  type LiveMessage,
  type OnAir,
  type UnsavedEvent,
} from '@touchline/core'
import Fastify from 'fastify'
import { z } from 'zod'
import { Store } from './store.ts'

export interface AppOptions {
  /** SQLite file, or ":memory:". */
  database: string
  /** Built web app to serve, if any. */
  webRoot?: string
  logger?: boolean
}

type MatchRoute = { Params: { id: string } }
interface Listener {
  send(data: string): void
}

export async function buildApp({ database, webRoot, logger = false }: AppOptions) {
  const app = Fastify({ logger })
  const store = new Store(database)
  const listeners = new Map<string, Set<Listener>>()
  const broadcast = (matchId: string, message: LiveMessage) => {
    const data = JSON.stringify(message)
    for (const socket of listeners.get(matchId) ?? []) socket.send(data)
  }

  /** Captions with a time limit come off here, so it works even if the control page is closed. */
  const timers = new Map<string, NodeJS.Timeout>()
  const setAir = (matchId: string, air: OnAir) => {
    clearTimeout(timers.get(matchId))
    timers.delete(matchId)
    store.setOnAir(matchId, air)
    broadcast(matchId, { type: 'air', air })
    if (!air.caption?.until) return
    const off = () => setAir(matchId, { ...store.onAir(matchId), caption: null })
    timers.set(matchId, setTimeout(off, Date.parse(air.caption.until) - Date.now()))
  }
  /** After a restart the timer is gone, so a caption past its limit is taken off when next read. */
  const getAir = (matchId: string): OnAir => {
    const air = store.onAir(matchId)
    if (!air.caption?.until || timers.has(matchId)) return air
    if (Date.parse(air.caption.until) > Date.now()) setAir(matchId, air)
    else setAir(matchId, { ...air, caption: null })
    return store.onAir(matchId)
  }

  app.addHook('onClose', () => {
    for (const t of timers.values()) clearTimeout(t)
    store.close()
  })
  await app.register(websocket)

  app.get('/api/health', () => ({ ok: true }))
  app.get('/api/matches', () => store.list())

  app.post('/api/matches', (req, reply) => {
    const parsed = newMatchSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ errors: messages(parsed.error) })
    const setup = { ...parsed.data, id: randomUUID() }
    store.create(setup)
    return reply.code(201).send(setup)
  })

  app.get<MatchRoute>('/api/matches/:id', (req, reply) => {
    const setup = store.setup(req.params.id)
    if (!setup) return notFound(reply)
    return { setup, events: store.events(setup.id) }
  })

  app.put<MatchRoute>('/api/matches/:id', (req, reply) => {
    const current = store.setup(req.params.id)
    if (!current) return notFound(reply)
    const parsed = newMatchSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ errors: messages(parsed.error) })
    if (parsed.data.sport !== current.sport && store.events(current.id).length > 0)
      return reply.code(409).send({ errors: ['The sport is fixed once a match has entries'] })
    const setup = { ...parsed.data, id: current.id }
    store.update(setup)
    broadcast(setup.id, { type: 'setup', setup })
    return setup
  })

  app.post<MatchRoute>('/api/matches/:id/events', (req, reply) => {
    const setup = store.setup(req.params.id)
    if (!setup) return notFound(reply)
    if (typeof req.body !== 'object' || req.body === null)
      return reply.code(400).send({ errors: ['Send an event'] })
    // seq is ours to assign, so any value sent is ignored.
    const parsed = matchEventSchema.safeParse({ ...req.body, matchId: setup.id, seq: 0 })
    const errors = parsed.success
      ? eventErrors(sportOf(setup), parsed.data)
      : messages(parsed.error)
    if (!parsed.success || errors.length > 0) return reply.code(400).send({ errors })
    const { seq: _, ...unsaved } = parsed.data
    const { event, added } = store.append(unsaved as UnsavedEvent)
    if (added) broadcast(setup.id, { type: 'event', event })
    return reply.code(added ? 201 : 200).send(event)
  })

  /** Takes a graphic on or off air. */
  app.post<MatchRoute>('/api/matches/:id/air', (req, reply) => {
    const setup = store.setup(req.params.id)
    if (!setup) return notFound(reply)
    const parsed = airChange.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ errors: messages(parsed.error) })
    const air = changeAir(getAir(setup.id), parsed.data, new Date())
    setAir(setup.id, air)
    return air
  })

  /** Sync marks and clip choices, replaced as a whole. */
  app.put<MatchRoute>('/api/matches/:id/video', (req, reply) => {
    const setup = store.setup(req.params.id)
    if (!setup) return notFound(reply)
    const parsed = videoSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ errors: messages(parsed.error) })
    store.setVideo(setup.id, parsed.data)
    broadcast(setup.id, { type: 'video', video: parsed.data })
    return parsed.data
  })

  /** Sends the whole match on connecting, then each change as it happens. */
  app.get<MatchRoute>('/api/matches/:id/live', { websocket: true }, (socket, req) => {
    const setup = store.setup(req.params.id)
    if (!setup) return socket.close(4404, 'No such match')
    const group = listeners.get(setup.id) ?? new Set()
    listeners.set(setup.id, group.add(socket))
    socket.on('close', () => {
      group.delete(socket)
      if (group.size === 0) listeners.delete(setup.id)
    })
    socket.on('error', () => socket.close())
    const hello: LiveMessage = {
      type: 'sync',
      setup,
      events: store.events(setup.id),
      air: getAir(setup.id),
      video: store.video(setup.id),
      now: new Date().toISOString(),
    }
    socket.send(JSON.stringify(hello))
  })

  if (webRoot) await app.register(fastifyStatic, { root: webRoot })
  app.setNotFoundHandler((req, reply) => {
    // The web app does its own routing, so any page address gets index.html.
    const page = req.method === 'GET' && !req.url.startsWith('/api/') && !/\.\w+$/.test(req.url)
    if (webRoot && page) return reply.sendFile('index.html')
    return notFound(reply)
  })
  return app
}

const notFound = (reply: { code(n: number): { send(body: unknown): unknown } }) =>
  reply.code(404).send({ errors: ['Not found'] })

const messages = (error: z.ZodError) =>
  error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
