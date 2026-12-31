import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ExportList } from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'

type App = Awaited<ReturnType<typeof buildApp>>
let folder: string
let renderer: Server
/** Requests the stand-in renderer has received and not yet answered. */
let asked: ServerResponse[]
const apps: App[] = []

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'touchline-'))
  asked = []
  renderer = createServer((_, res) => void asked.push(res))
  await new Promise<void>((done) => renderer.listen(0, '127.0.0.1', done))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(apps.splice(0).map((a) => a.close()))
  renderer.closeAllConnections()
  renderer.close()
  rmSync(folder, { recursive: true, force: true })
})

async function start(withRenderer = true) {
  const { port } = renderer.address() as AddressInfo
  const app = await buildApp({
    database: join(folder, 'test.db'),
    exportFolder: join(folder, 'exports'),
    renderer: withRenderer ? `http://127.0.0.1:${port}` : undefined,
  })
  apps.push(app)
  return app
}
async function create(app: App) {
  const { id: _, ...payload } = fixtures.rugby.setup
  const id = (await app.inject({ method: 'POST', url: '/api/matches', payload })).json().id
  for (const e of fixtures.rugby.events)
    await app.inject({ method: 'POST', url: `/api/matches/${id}/events`, payload: e })
  return id as string
}
const ask = (app: App, id: string, cue: object, format = 'png') =>
  app.inject({
    method: 'POST',
    url: `/api/matches/${id}/exports`,
    payload: { cue, format, fps: 50, holdMs: 5000 },
  })
const list = async (app: App, id: string) =>
  (await app.inject(`/api/matches/${id}/exports`)).json() as ExportList
const statuses = async (app: App, id: string) => (await list(app, id)).jobs.map((j) => j.status)
const received = (n: number) => expect.poll(() => asked.length).toBe(n)

it('makes files one at a time and serves them under a useful name', async () => {
  const app = await start()
  const id = await create(app)
  await ask(app, id, { type: 'score' })
  await ask(app, id, { type: 'stats' })
  await received(1)
  expect(await statuses(app, id)).toEqual(['working', 'waiting'])
  asked[0]!.end('picture')
  await received(2)
  asked[1]!.end('another')
  await expect.poll(() => statuses(app, id)).toEqual(['done', 'done'])
  const { jobs } = await list(app, id)
  const file = await app.inject(`/api/matches/${id}/exports/${jobs[0]!.id}/file`)
  expect(file.body).toBe('picture')
  expect(file.headers['content-disposition']).toContain(
    'harbour-northgate-2027-01-16-score-and-scorers.png',
  )
  expect((await app.inject(`/api/matches/other/exports/${jobs[0]!.id}/file`)).statusCode).toBe(404)
  const zip = await app.inject(`/api/matches/${id}/exports/all.zip`)
  expect(zip.rawPayload.subarray(0, 2).toString()).toBe('PK')
})

it('reports a failure and carries on with the next', async () => {
  const app = await start()
  const id = await create(app)
  await ask(app, id, { type: 'score' })
  await ask(app, id, { type: 'stats' })
  await received(1)
  asked[0]!.writeHead(500).end('No browser')
  await received(2)
  // Cut off part-way, which must not leave half a file.
  asked[1]!.write('half')
  setTimeout(() => asked[1]!.destroy(), 20)
  await expect.poll(() => statuses(app, id)).toEqual(['failed', 'failed'])
  expect(readdirSync(join(folder, 'exports'))).toEqual([])
})

it('picks up where it left off after a restart', async () => {
  const app = await start()
  const id = await create(app)
  await ask(app, id, { type: 'score' })
  await received(1)
  await app.close()
  apps.length = 0
  const again = await start()
  await received(2)
  asked[1]!.end('picture')
  await expect.poll(() => statuses(again, id)).toEqual(['done'])
})

it('throws away a file that was removed while being made', async () => {
  const app = await start()
  const id = await create(app)
  const job = (await ask(app, id, { type: 'score' })).json()
  await received(1)
  await app.inject({ method: 'DELETE', url: `/api/matches/${id}/exports/${job.id}` })
  await ask(app, id, { type: 'stats' })
  asked[0]!.end('unwanted')
  await received(2)
  expect((await list(app, id)).jobs.map((j) => j.label)).toEqual(['Match stats'])
  expect(readdirSync(join(folder, 'exports'))).toEqual([])
  asked[1]!.end('wanted')
  await expect.poll(() => statuses(app, id)).toEqual(['done'])
})

it('replaces an earlier file of the same graphic, and refuses what it can’t draw', async () => {
  const app = await start()
  const id = await create(app)
  await ask(app, id, { type: 'score' })
  await ask(app, id, { type: 'score' })
  await ask(app, id, { type: 'score' }, 'mov')
  expect((await list(app, id)).jobs.map((j) => j.format)).toEqual(['png', 'mov'])
  const voided = fixtures.rugby.events.find((e) => e.type === 'void')!
  const cue = { type: 'event', eventId: (voided as { target: string }).target }
  expect((await ask(app, id, cue)).statusCode).toBe(400)
})

it('says so when there is no renderer', async () => {
  const app = await start(false)
  const id = await create(app)
  expect(await list(app, id)).toEqual({ available: false, jobs: [] })
  expect((await ask(app, id, { type: 'score' })).statusCode).toBe(503)
})
