import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  deriveMatch,
  deriveTennis,
  newVideo,
  setsText,
  type LiveMessage,
  type MatchEvent,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { afterEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'

const open: { close(): Promise<unknown> }[] = []
afterEach(async () => {
  await Promise.all(open.splice(0).map((a) => a.close()))
})

async function start(database = ':memory:') {
  const app = await buildApp({ database })
  open.push(app)
  return app
}
type App = Awaited<ReturnType<typeof start>>

async function create(app: App, name: keyof typeof fixtures = 'rugby') {
  const { id: _, ...payload } = fixtures[name].setup
  const res = await app.inject({ method: 'POST', url: '/api/matches', payload })
  expect(res.statusCode).toBe(201)
  return res.json().id as string
}
const send = (app: App, id: string, payload: object) =>
  app.inject({ method: 'POST', url: `/api/matches/${id}/events`, payload })

it('stores a whole match and gives back the same result', async () => {
  const app = await start()
  const id = await create(app)
  for (const e of fixtures.rugby.events) expect((await send(app, id, e)).statusCode).toBe(201)
  const { setup, events } = (await app.inject(`/api/matches/${id}`)).json()
  expect(deriveMatch(setup, events).score).toEqual({ home: 24, away: 19 })
  expect((await app.inject('/api/matches')).json()).toMatchObject([
    { entries: fixtures.rugby.events.length, setup: { id } },
  ])
})

it('stores a tennis match, and refuses entries from other sports in it', async () => {
  const app = await start()
  const id = await create(app, 'tennis')
  const { events } = fixtures.tennis
  for (const e of events) expect((await send(app, id, e)).statusCode).toBe(201)
  const stored = (await app.inject(`/api/matches/${id}`)).json()
  expect(setsText(deriveTennis(stored.setup, stored.events))).toBe('6–4, 6–7(5), 6–4')
  const kickOff = await send(app, id, { ...fixtures.rugby.events[0]!, id: 'kick-off' })
  expect(kickOff.statusCode).toBe(400)
  const rugby = await create(app)
  expect((await send(app, rugby, events[1]!)).statusCode).toBe(400)
})

it('counts a resent event once', async () => {
  const app = await start()
  const id = await create(app)
  const [first] = fixtures.rugby.events
  const one = await send(app, id, first!)
  const two = await send(app, id, first!)
  expect([one.statusCode, two.statusCode]).toEqual([201, 200])
  expect(two.json()).toEqual(one.json())
  expect((await app.inject(`/api/matches/${id}`)).json().events).toHaveLength(1)
})

it('refuses events that make no sense', async () => {
  const app = await start()
  const id = await create(app)
  const goal = fixtures.football.events.find((e) => e.type === 'score')!
  const bad = await send(app, id, goal)
  expect(bad.statusCode).toBe(400)
  expect(bad.json().errors[0]).toMatch(/no score called "goal"/)
  expect((await send(app, id, { type: 'score' })).statusCode).toBe(400)
  expect((await send(app, 'nope', goal)).statusCode).toBe(404)
})

it('checks team sheets and fixes the sport once play has started', async () => {
  const app = await start()
  const { id: _, ...setup } = structuredClone(fixtures.rugby.setup)
  setup.teams.home.squad[1]!.number = 1
  const bad = await app.inject({ method: 'POST', url: '/api/matches', payload: setup })
  expect(bad.json().errors).toContain('teams.home.squad: Two players wear 1')

  const hockey = await create(app, 'hockey')
  const shorter = () =>
    app.inject({
      method: 'PUT',
      url: `/api/matches/${hockey}`,
      payload: { ...fixtures.hockey.setup, id: undefined, settings: { periodMs: 600_000 } },
    })
  expect((await shorter()).statusCode).toBe(200)
  const other = await create(app, 'hockey')
  await send(app, other, fixtures.hockey.events[0]!)
  const late = await app.inject({
    method: 'PUT',
    url: `/api/matches/${other}`,
    payload: { ...fixtures.hockey.setup, id: undefined, settings: { periodMs: 600_000 } },
  })
  expect(late.json().errors[0]).toMatch(/length of each period/)

  const id = await create(app)
  const { id: _f, ...asFootball } = fixtures.football.setup
  const change = () => app.inject({ method: 'PUT', url: `/api/matches/${id}`, payload: asFootball })
  await send(app, id, fixtures.rugby.events[0]!)
  expect((await change()).statusCode).toBe(409)
})

it('pushes the match, then each change, to live screens', async () => {
  const app = await start()
  const id = await create(app)
  await send(app, id, fixtures.rugby.events[0]!)
  await app.listen({ port: 0, host: '127.0.0.1' })
  const { port } = app.server.address() as { port: number }
  const socket = new WebSocket(`ws://127.0.0.1:${port}/api/matches/${id}/live`)
  const messages: LiveMessage[] = []
  const received = (n: number) => expect.poll(() => messages.length).toBe(n)
  socket.onmessage = (m) => messages.push(JSON.parse(m.data))
  await received(1)
  await send(app, id, fixtures.rugby.events[1]!)
  await send(app, id, fixtures.rugby.events[1]!)
  const { id: _, ...setup } = fixtures.rugby.setup
  await app.inject({ method: 'PUT', url: `/api/matches/${id}`, payload: setup })
  await received(3)
  expect(messages[0]).toMatchObject({ type: 'sync', events: [{ seq: 1 }] })
  expect(messages[1]).toMatchObject({ type: 'event', event: { seq: 2 } })
  expect(messages[2]).toMatchObject({ type: 'setup', setup: { id } })
  socket.close()
})

it('keeps sync marks and clip choices, and shares them with open screens', async () => {
  const app = await start()
  const id = await create(app)
  await app.listen({ port: 0, host: '127.0.0.1' })
  const { port } = app.server.address() as { port: number }
  const listen = () => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/api/matches/${id}/live`)
    const messages: LiveMessage[] = []
    socket.onmessage = (m) => messages.push(JSON.parse(m.data))
    return { socket, messages }
  }
  const one = listen()
  await expect.poll(() => one.messages[0]).toMatchObject({ type: 'sync', video: newVideo })
  const put = (payload: object) =>
    app.inject({ method: 'PUT', url: `/api/matches/${id}/video`, payload })
  const mark = { eventId: 'a', timecode: '10:00:00:00', recording: 'Main' }
  const video = { ...newVideo, marks: [mark], clips: { b: { use: false } } }
  expect((await put(video)).statusCode).toBe(200)
  await expect.poll(() => one.messages[1]).toEqual({ type: 'video', video })
  const bad = await put({ ...video, marks: [{ ...mark, timecode: 'noon' }] })
  expect(bad.statusCode).toBe(400)
  const two = listen()
  await expect.poll(() => two.messages[0]).toMatchObject({ type: 'sync', video })
  one.socket.close()
  two.socket.close()
})

it('keeps matches after a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'touchline-'))
  try {
    const app = await start(join(dir, 'test.db'))
    const id = await create(app)
    await send(app, id, fixtures.rugby.events[0]!)
    await app.close()
    open.length = 0
    const again = await start(join(dir, 'test.db'))
    const events: MatchEvent[] = (await again.inject(`/api/matches/${id}`)).json().events
    expect(events).toHaveLength(1)
    await again.close()
    open.length = 0
  } finally {
    rmSync(dir, { recursive: true })
  }
})

it('takes graphics on and off air, and times captions out', async () => {
  const app = await start()
  const id = await create(app)
  const air = (payload: object) =>
    app.inject({ method: 'POST', url: `/api/matches/${id}/air`, payload })
  expect((await air({ slot: 'bug', on: true })).json()).toMatchObject({ bug: true })
  const cue = { type: 'name', name: 'Ann Ode', role: 'Commentator' }
  expect((await air({ slot: 'caption', cue, holdMs: 1000 })).json().caption.cue).toEqual(cue)
  await expect
    .poll(async () => (await air({ slot: 'bug', on: true })).json().caption, { timeout: 2000 })
    .toBeNull()
  expect((await air({ slot: 'full', cue: { type: 'nonsense' } })).statusCode).toBe(400)
})
