import { deriveMatch, type MatchEvent } from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { MatchService } from '@touchline/service'
import { afterEach, expect, it, vi } from 'vitest'
import { BrowserStore, memoryStorage } from '../src/demo/store.ts'

afterEach(() => vi.useRealTimers())

function tab(kv = memoryStorage()) {
  const store = new BrowserStore(kv)
  return { kv, store, service: new MatchService(store, () => {}) }
}
const create = (service: MatchService) => {
  const { id: _, ...match } = fixtures.rugby.setup
  return (service.handle('POST', '/matches', match).body as { id: string }).id
}

it('runs a whole match in browser storage', () => {
  const { service, kv } = tab()
  const id = create(service)
  for (const e of fixtures.rugby.events)
    expect(service.handle('POST', `/matches/${id}/events`, e).status).toBe(201)
  // A second tab, or the same one after a reload.
  const { body } = tab(kv).service.handle('GET', `/matches/${id}`)
  const { setup, events } = body as { setup: typeof fixtures.rugby.setup; events: MatchEvent[] }
  expect(deriveMatch(setup, events).score).toEqual({ home: 24, away: 19 })
})

it('numbers entries from two tabs in one sequence, and counts a resend once', () => {
  const one = tab()
  const two = tab(one.kv)
  const id = create(one.service)
  const [a, b] = fixtures.rugby.events
  one.service.handle('POST', `/matches/${id}/events`, a)
  two.service.handle('POST', `/matches/${id}/events`, b)
  expect(two.service.handle('POST', `/matches/${id}/events`, a).status).toBe(200)
  expect(one.store.events(id).map((e) => e.seq)).toEqual([1, 2])
})

it('clears only its own data', () => {
  const { kv, store, service } = tab()
  kv.setItem('another-site', 'keep')
  kv.setItem('touchline:waiting:m:a', '{}')
  create(service)
  store.clear()
  expect(kv.length).toBe(1)
  expect(store.list()).toEqual([])
})

it('does not take off a caption that another tab has replaced', () => {
  vi.useFakeTimers()
  const one = tab()
  const two = tab(one.kv)
  const id = create(one.service)
  const put = (t: typeof one, name: string, holdMs: number) =>
    t.service.handle('POST', `/matches/${id}/air`, {
      slot: 'caption',
      cue: { type: 'name', name, role: '' },
      holdMs,
    })
  put(one, 'First', 2000)
  vi.advanceTimersByTime(1000)
  put(two, 'Second', 5000)
  vi.advanceTimersByTime(2000)
  expect(one.store.onAir(id).caption?.cue).toMatchObject({ name: 'Second' })
  vi.advanceTimersByTime(4000)
  expect(one.store.onAir(id).caption).toBeNull()
})
