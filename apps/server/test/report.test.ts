import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { json } from 'node:stream/consumers'
import { fixtures } from '@touchline/fixtures'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'

type App = Awaited<ReturnType<typeof buildApp>>
let api: Server
let app: App
/** What the stand-in for Claude was sent, and how it answers. */
let sent: any[]
let answer: { status: number; body: unknown }

const message = (story: object | null, stop_reason = 'end_turn') => ({
  status: 200,
  body: {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'stand-in',
    content: story ? [{ type: 'text', text: JSON.stringify(story) }] : [],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  },
})

beforeEach(async () => {
  sent = []
  api = createServer(async (req, res) => {
    sent.push(await json(req))
    res.writeHead(answer.status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(answer.body))
  })
  await new Promise<void>((done) => api.listen(0, '127.0.0.1', done))
  const { port } = api.address() as AddressInfo
  app = await buildApp({
    database: ':memory:',
    claude: { apiKey: 'made-up', baseURL: `http://127.0.0.1:${port}` },
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  vi.restoreAllMocks()
  await app.close()
  api.closeAllConnections()
  api.close()
})

async function create(log = true, on = app) {
  const { id: _, ...payload } = fixtures.rugby.setup
  const id = (await on.inject({ method: 'POST', url: '/api/matches', payload })).json().id
  for (const e of log ? fixtures.rugby.events : [])
    await on.inject({ method: 'POST', url: `/api/matches/${id}/events`, payload: e })
  return `/api/matches/${id}/report`
}
const ask = (url: string) => app.inject({ method: 'POST', url: `${url}/claude`, payload: {} })

it('adds the scorers and stats to what Claude writes, and saves nothing itself', async () => {
  const url = await create()
  answer = message({ headline: 'Reid double sinks Northgate', paragraphs: ['Harbour held on.'] })
  const res = await ask(url)
  expect(res.statusCode).toBe(200)
  expect(res.json().seq).toBe(fixtures.rugby.events.length)
  expect(res.json().text).toMatch(/^# Reid double sinks Northgate\n[^]*Harbour held on\.\n/)
  expect(res.json().text).toContain('| Tries | 3 | 2 |')
  expect((await app.inject(url)).json()).toBeNull()
  // Only players in the log are sent.
  const facts = sent[0].messages[0].content as string
  expect(facts).toContain("24' | Northgate | Try, Sharp | score now 7–8")
  expect(facts).toContain('Length of the field')
  expect(facts).not.toMatch(/Cobb|Vale|Ruddock/)
})

it('explains what went wrong', async () => {
  const url = await create()
  const error = (status: number, type: string) => ({
    status,
    body: { type: 'error', error: { type, message: 'No' } },
  })
  answer = error(401, 'authentication_error')
  expect((await ask(url)).json().errors[0]).toMatch(/API key/)
  answer = error(400, 'invalid_request_error')
  expect((await ask(url)).statusCode).toBe(502)
  for (const reason of ['refusal', 'schema_enforcement_failed']) {
    answer = message(null, reason)
    expect((await ask(url)).json().errors[0]).toMatch(/didn’t finish/)
  }
  answer = {
    ...message(null),
    body: {
      ...message(null).body,
      stop_reason: 'max_tokens',
      content: [{ type: 'text', text: '{"headline":"Cut sh' }],
    },
  }
  expect((await ask(url)).statusCode).toBe(502)
})

it('asks nothing of Claude for an empty match, or without a key', async () => {
  expect((await ask(await create(false))).statusCode).toBe(400)
  const plain = await buildApp({ database: ':memory:' })
  expect((await plain.inject('/api/writer')).json()).toEqual({ available: false })
  const url = `${await create(true, plain)}/claude`
  expect((await plain.inject({ method: 'POST', url, payload: {} })).statusCode).toBe(503)
  await plain.close()
  expect(sent).toEqual([])
})

it('keeps an edited report until it is put back', async () => {
  const url = await create()
  const report = { text: 'Mine', seq: 4, accepted: ['Riverside'] }
  const put = (body: unknown) =>
    app.inject({
      method: 'PUT',
      url,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(body),
    })
  expect((await put(report)).statusCode).toBe(200)
  expect((await app.inject(url)).json()).toEqual(report)
  expect((await put({ text: 5 })).statusCode).toBe(400)
  expect((await put(null)).statusCode).toBe(200)
  expect((await app.inject(url)).json()).toBeNull()
})
