import {
  deriveTennis,
  describeTennis,
  newVideo,
  offAir,
  setsText,
  type LiveMessage,
  type TennisEvent,
  type TennisSetup,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import { MatchClient, type Draft, type Socket } from '../src/client.ts'
import { pressTennis, ready, restoreTennis, undoTennis } from '../src/tennis-entry.ts'

const { setup } = fixtures.tennis
const pair = (name: string, players: string[]) => ({ name, colour: '#123456', players })
const doubles: TennisSetup = {
  ...setup,
  teams: { home: pair('Vale / Ito', ['Vale', 'Ito']), away: pair('Kerr / Oye', ['Kerr', 'Oye']) },
}

class Operator {
  events: TennisEvent[] = []
  entry = ready
  message: string | undefined
  #setup: TennisSetup
  constructor(s = setup) {
    this.#setup = s
  }
  get state() {
    return deriveTennis(this.#setup, this.events)
  }
  get ctx() {
    let n = this.events.length
    return {
      setup: this.#setup,
      state: this.state,
      events: this.events,
      newId: () => `e${++n}`,
    }
  }
  add({ id, body }: Draft) {
    const seq = this.events.length + 1
    this.events.push({
      ...body,
      id,
      matchId: 'm',
      seq,
      at: '2027-03-13T14:00:00.000Z',
    } as TennisEvent)
  }
  apply(r: ReturnType<typeof pressTennis>) {
    r.log.forEach((d) => this.add(d))
    this.entry = r.entry
    this.message = r.message
    return this
  }
  type(keys: string) {
    for (const k of keys) this.apply(pressTennis(this.entry, k, this.ctx))
    return this
  }
  get said() {
    return this.state.entries.map((e) => describeTennis(this.#setup, e.event))
  }
}

describe('tennis keys', () => {
  it('logs a point with one key, and says how it was won with the next', () => {
    const o = new Operator().type('f').type('fwjufj')
    expect(o.said).toEqual([
      'Winner, Vale',
      'Unforced error, Vale',
      'Point to Vale',
      'Point to Lindqvist',
    ])
    expect(o.state.points).toEqual({ home: '30', away: '30' })
  })

  it('gives aces to the server, and a second fault to the receiver', () => {
    const o = new Operator().type('j').type('a').type('dd').type('df').type('da')
    expect(o.said).toEqual([
      'Ace, Lindqvist',
      'Double fault, Lindqvist',
      'Point to Vale',
      'Ace, Lindqvist',
    ])
    const serves = o.state.entries.map((e) => (e.event.type === 'point' ? e.event.serve : 0))
    expect(serves).toEqual([undefined, 2, 2, 2])
  })

  it('asks who serves first before anything else', () => {
    const o = new Operator().type('a')
    expect(o.events).toEqual([])
    expect(o.message).toBe('Choose who serves first')
    const d = new Operator(doubles).type('j')
    expect(d.events).toEqual([])
    expect(d.type('2').state.server).toEqual({ team: 'away', player: 2 })
    // Kerr takes over before the first point.
    expect(d.type('o').state.server).toEqual({ team: 'away', player: 1 })
    expect(d.state.warnings).toEqual([])
  })

  it('steps through penalties', () => {
    const o = new Operator().type('f').type('vj')
    expect(o.message).toBe('Warning, Lindqvist')
    expect(o.type('vj').state.points.home).toBe('15')
    expect(o.type('vj').state.score.games.home).toBe(1)
  })

  it('undoes a point whole, or only a fault, and restores it', () => {
    const o = new Operator().type('f').type('fw').type('d')
    o.apply(undoTennis(o.entry, o.ctx))
    expect([o.entry.fault, o.said]).toEqual([undefined, ['Winner, Vale']])
    const { undone, ...r } = undoTennis(o.entry, o.ctx)
    o.apply(r)
    expect(o.said).toEqual([])
    restoreTennis(o.ctx, undone!).forEach((d) => o.add(d))
    expect(o.said).toEqual(['Winner, Vale'])
  })

  it('stops at the end of the match, but can still describe the last point', () => {
    const o = new Operator().type('f').type('ffff'.repeat(12))
    expect(setsText(o.state)).toBe('6–0, 6–0')
    const count = o.events.length
    expect(o.type('f').events).toHaveLength(count)
    expect(o.message).toBe('The match is over. Undo to carry on.')
    expect(o.type('w').said.at(-1)).toBe('Winner, Vale')
  })
})

it('sends tennis entries without a match clock', async () => {
  const sent: TennisEvent[] = []
  const hello: LiveMessage = {
    type: 'sync',
    setup,
    events: [],
    air: offAir,
    video: newVideo,
    now: new Date().toISOString(),
  }
  const client = new MatchClient({
    matchId: setup.id,
    openSocket: () => {
      const socket: Socket = { onmessage: null, onclose: null, close: () => {} }
      queueMicrotask(() => socket.onmessage?.({ data: JSON.stringify(hello) }))
      return socket
    },
    fetch: async (_, init) => {
      const event = { ...JSON.parse(init.body as string), seq: sent.length + 1 }
      sent.push(event)
      return Response.json(event)
    },
  })
  client.open()
  await expect.poll(() => client.snapshot()?.connected).toBe(true)
  client.log([{ id: 'a', body: { type: 'start', team: 'home' } }])
  await expect.poll(() => client.snapshot()!.waiting).toBe(0)
  expect(Object.keys(sent[0]!).sort()).toEqual(['at', 'id', 'matchId', 'seq', 'team', 'type'])
  client.close()
})
