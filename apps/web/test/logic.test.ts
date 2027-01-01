import { deriveMatch, newVideo, offAir, type LiveMessage, type MatchEvent } from '@touchline/core'
import { timedFixtures } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import { MatchClient, type Draft, type Socket } from '../src/client.ts'
import { idle, periodSteps, pick, press, restore, undo, type Entry } from '../src/entry.ts'
import { parseSquad, squadText } from '../src/squad.ts'

/** Types keys into a match, keeping the log the way the app would. */
class Operator {
  events: MatchEvent[] = []
  entry: Entry = idle
  message: string | undefined
  setup
  constructor(sport: keyof typeof timedFixtures = 'rugby') {
    this.setup = timedFixtures[sport].setup
  }
  get state() {
    return deriveMatch(this.setup, this.events)
  }
  get ctx() {
    let n = this.events.length
    return { setup: this.setup, state: this.state, events: this.events, newId: () => `e${++n}` }
  }
  add(id: string, body: Draft['body'], at?: Draft['at']) {
    const { period, readingMs } = this.state.clock
    this.events.push({
      period,
      clockMs: readingMs,
      ...at,
      ...body,
      id,
      matchId: 'm',
      seq: this.events.length + 1,
      at: '2027-01-16T15:00:00.000Z',
    } as MatchEvent)
  }
  step(index = 0) {
    const s = periodSteps(this.ctx)[index]!
    this.add(`e${this.events.length + 1}`, s.body, s.at)
    return this
  }
  type(...keys: string[]) {
    for (const k of keys) this.apply(press(this.entry, k, this.ctx))
    return this
  }
  apply(r: ReturnType<typeof press>) {
    for (const d of r.log) this.add(d.id, d.body, d.at)
    this.entry = r.entry
    this.message = r.message
    return this
  }
}

describe('keyboard entry', () => {
  it('scores on the action key, before the player is known', () => {
    const o = new Operator().step().type('j', 't')
    expect(o.state.score.away).toBe(5)
    expect(o.entry).toMatchObject({ step: 'player', label: 'Try' })
    o.type('1', '4', 'Enter')
    expect(o.state.timeline[0]!.event).toMatchObject({ player: 14 })
    expect(o.entry).toEqual(idle)
  })

  it('keeps a typed number when the operator moves straight on', () => {
    const o = new Operator().step().type('f', 't', '1', '1', 'f', 'k')
    expect(o.state.timeline[0]!.event).toMatchObject({ player: 11 })
    expect(o.state.stats.find((s) => s.id === 'tackles')!.values.home).toBe(1)
  })

  it('logs a substitution only once both numbers are in', () => {
    const o = new Operator().step().type('f', 's', '1', 'Enter', '1', '6')
    expect(o.state.timeline).toHaveLength(0)
    o.type('Enter')
    expect(o.state.timeline[0]!.event).toMatchObject({ type: 'sub', off: 1, on: 16 })
    o.type('f', 's', '2', 'f')
    expect(o.message).toBe('Substitution not logged')
    expect(o.state.timeline).toHaveLength(1)
  })

  it('asks for a team, and for the match to start', () => {
    const o = new Operator().type('f', 't')
    expect(o.message).toBe('Start the match first')
    o.type('Escape').step().type('t')
    expect(o.message).toMatch(/Choose a team/)
    expect(o.state.score).toEqual({ home: 0, away: 0 })
  })

  it('does not wait for a scorer on a penalty try', () => {
    const o = new Operator().step().type('f', 'e')
    expect(o.entry).toEqual(idle)
    expect(o.state.score.home).toBe(7)
  })

  it('passes possession back and forth', () => {
    const o = new Operator().step()
    const holder = () => o.state.possession.team
    expect(o.type(' ') && holder()).toBe('home')
    expect(o.type(' ') && holder()).toBe('away')
    expect(o.type(',') && holder()).toBe(null)
    expect(o.type(' ') && holder()).toBe('home')
    expect(o.type('f', ' ') && holder()).toBe('home')
  })

  it('accepts a mouse click for the player, from the right team only', () => {
    const o = new Operator().step().type('f', 't')
    o.apply(pick(o.entry, 'away', 9, o.ctx))
    expect(o.entry.step).toBe('player')
    o.apply(pick(o.entry, 'home', 9, o.ctx))
    expect(o.state.timeline[0]!.event).toMatchObject({ player: 9 })
  })

  it('undoes a score and its scorer together, and can restore it', () => {
    const o = new Operator().step().type('f', 't', '9', 'Enter')
    const u = undo(o.ctx)
    o.apply(u)
    expect(o.state.score.home).toBe(0)
    for (const d of restore(o.ctx, u.undone!)) o.add(d.id, d.body)
    expect(o.state.timeline[0]!.event).toMatchObject({ kind: 'try', player: 9 })
  })

  it('walks through a football match to penalties', () => {
    const o = new Operator('football')
    const labels = () => periodSteps(o.ctx).map((s) => s.label)
    o.step().step().step()
    expect(labels()).toEqual(['End second half'])
    expect(o.step() && labels()).toEqual(['Full time', 'Start extra time, first half'])
    o.step(1).step().step().step()
    expect(labels()).toEqual(['Start penalty shoot-out', 'Full time'])
    o.step().type('f', 'g', '9', 'Enter', 'j', 'x', '1', '0', 'Enter')
    expect(o.state.shootout).toEqual({
      home: { scored: 1, taken: 1 },
      away: { scored: 0, taken: 1 },
    })
    o.step()
    expect(o.state.winner).toBe('home')
    expect(labels()).toEqual([])
  })
})

describe('other sports', () => {
  const labels = (o: Operator) => periodSteps(o.ctx).map((s) => s.label)
  it('plays four quarters of hockey before it can finish', () => {
    const o = new Operator('hockey')
    for (const n of ['first', 'second', 'third', 'fourth']) {
      expect(labels(o)).toEqual([`Start ${n} quarter`])
      o.step().step()
    }
    expect(labels(o)).toEqual(['Full time', 'Start shoot-out'])
  })
  it('can finish in either half of golden point, once someone leads', () => {
    const o = new Operator('league').step().step().step().step()
    expect(labels(o)).toEqual(['Full time', 'Start golden point, first half'])
    o.step(1).step()
    expect(labels(o)).toEqual(['Start golden point, second half', 'Full time'])
    o.step().type('f', 'd', '7', 'Enter').step()
    expect(labels(o)).toEqual(['Full time'])
  })
  it('logs green and black cards', () => {
    const hockey = new Operator('hockey').step().type('j', 'e', '6', 'Enter')
    expect(hockey.state.cards.away.green).toBe(1)
    const hurling = new Operator('hurling').step().type('f', 'b', '4', 'Enter')
    expect(hurling.state.cards.home.black).toBe(1)
  })
})

describe('squad lists', () => {
  it('reads the ways people write them', () => {
    expect(parseSquad('14 Reid\n 2. Van der Berg \nO’Hara 7\nLowe\nHale\n#9 Bell')).toEqual([
      { number: 14, name: 'Reid' },
      { number: 2, name: 'Van der Berg' },
      { number: 7, name: 'O’Hara' },
      { number: 1, name: 'Lowe' },
      { number: 3, name: 'Hale' },
      { number: 9, name: 'Bell' },
    ])
  })
  it('round-trips', () => {
    const { squad } = timedFixtures.rugby.setup.teams.home
    expect(parseSquad(squadText(squad))).toEqual(squad)
  })
})

/** A stand-in server that can be switched off, or lose its replies. */
class FakeServer {
  events: MatchEvent[] = []
  mode: 'up' | 'down' | 'loses replies' = 'up'
  video = newVideo
  /** How far the server's clock is ahead of the browser's. */
  ahead = 0
  sockets = new Set<Socket>()
  data = new Map<string, string>()
  storage = {
    getItem: (k: string) => this.data.get(k) ?? null,
    setItem: (k: string, v: string) => void this.data.set(k, v),
    removeItem: (k: string) => void this.data.delete(k),
    key: (i: number) => [...this.data.keys()][i] ?? null,
    get length() {
      return 0
    },
  }
  constructor() {
    const { data } = this
    Object.defineProperty(this.storage, 'length', { get: () => data.size })
  }
  client() {
    const client = new MatchClient({
      matchId: 'm',
      storage: this.storage,
      retryMs: 5,
      openSocket: () => {
        const socket: Socket = { onmessage: null, onclose: null, close: () => {} }
        queueMicrotask(() => {
          if (this.mode === 'down') return socket.onclose?.()
          this.sockets.add(socket)
          this.tell(socket, {
            type: 'sync',
            setup: timedFixtures.rugby.setup,
            events: this.events,
            air: offAir,
            video: this.video,
            now: new Date(Date.now() + this.ahead).toISOString(),
          })
        })
        return socket
      },
      fetch: async (_, init) => {
        if (this.mode === 'down') throw new TypeError('offline')
        const sent = JSON.parse(init.body as string)
        if (init.method === 'PUT') return Response.json((this.video = sent))
        if (sent.type === 'score' && sent.kind === 'goal')
          return Response.json({ errors: ['No such score'] }, { status: 400 })
        let stored = this.events.find((e) => e.id === sent.id)
        if (!stored) this.events.push((stored = { ...sent, seq: this.events.length + 1 }))
        if (this.mode === 'loses replies') throw new TypeError('connection reset')
        return Response.json(stored)
      },
    })
    client.open()
    return client
  }
  tell(socket: Socket, message: LiveMessage) {
    socket.onmessage?.({ data: JSON.stringify(message) })
  }
}
const loaded = (c: MatchClient) => expect.poll(() => c.snapshot()?.connected).toBe(true)
const start = {
  id: 'a',
  body: { type: 'period', action: 'start' } as const,
  at: { period: 'first', clockMs: 0 },
}
const tryScored = (id: string) => ({
  id,
  body: { type: 'score', kind: 'try', team: 'home' } as const,
})

describe('saving', () => {
  it('shows entries offline and sends them, in order, when the server is back', async () => {
    const server = new FakeServer()
    const c = server.client()
    await loaded(c)
    server.mode = 'down'
    c.log([start, tryScored('b')])
    c.log([{ id: 'c', body: { type: 'amend', target: 'b', changes: { player: 14 } } }])
    expect(c.snapshot()).toMatchObject({ waiting: 3, state: { score: { home: 5 } } })
    server.mode = 'up'
    await expect.poll(() => c.snapshot()!.waiting).toBe(0)
    expect(server.events.map((e) => e.id)).toEqual(['a', 'b', 'c'])
    expect(server.data.size).toBe(0)
    c.close()
  })

  it('does not count an entry twice when only the reply is lost', async () => {
    const server = new FakeServer()
    const c = server.client()
    await loaded(c)
    server.mode = 'loses replies'
    c.log([start, tryScored('b')])
    await expect.poll(() => server.events.length).toBe(1)
    server.mode = 'up'
    await expect.poll(() => c.snapshot()!.waiting).toBe(0)
    expect(server.events).toHaveLength(2)
    expect(c.snapshot()!.state).toMatchObject({ score: { home: 5 } })
    c.close()
  })

  it('keeps unsent entries through a reload', async () => {
    const server = new FakeServer()
    const before = server.client()
    await loaded(before)
    server.mode = 'down'
    before.log([start, tryScored('b')])
    before.close()
    server.mode = 'up'
    const after = server.client()
    await expect.poll(() => server.events.length).toBe(2)
    await expect.poll(() => after.snapshot()?.state).toMatchObject({ score: { home: 5 } })
    after.close()
  })

  it('opens only one connection when closed and reopened at once', async () => {
    const server = new FakeServer()
    const c = server.client()
    c.close()
    c.open()
    await loaded(c)
    for (const s of server.sockets) s.onclose?.()
    await expect.poll(() => server.sockets.size).toBe(3)
    await new Promise((done) => setTimeout(done, 30))
    expect(server.sockets.size).toBe(3)
    c.close()
  })

  it('stamps entries with the server’s time when this computer’s clock is wrong', async () => {
    const server = new FakeServer()
    server.ahead = 90_000
    const c = server.client()
    await loaded(c)
    c.log([start])
    const stamped = Date.parse(c.snapshot()!.events[0]!.at)
    expect(Math.abs(stamped - Date.now() - 90_000)).toBeLessThan(1000)
    c.close()
  })

  it('reports a refused entry and carries on with the rest', async () => {
    const server = new FakeServer()
    const c = server.client()
    await loaded(c)
    c.log([start, { id: 'x', body: { type: 'score', kind: 'goal', team: 'home' } }, tryScored('b')])
    await expect.poll(() => c.snapshot()!.waiting).toBe(0)
    expect(c.snapshot()!.refused).toEqual(['No such score'])
    expect(server.events.map((e) => e.id)).toEqual(['a', 'b'])
    c.close()
  })

  it('keeps video settings changed offline, and ignores older copies meanwhile', async () => {
    const server = new FakeServer()
    const c = server.client()
    await loaded(c)
    server.mode = 'down'
    c.setVideo((v) => ({ ...v, beforeMs: 20_000 }))
    c.setVideo((v) => ({ ...v, afterMs: 5000 }))
    for (const s of server.sockets) server.tell(s, { type: 'video', video: newVideo })
    expect(c.snapshot()).toMatchObject({ videoSaved: false, video: { beforeMs: 20_000 } })
    server.mode = 'up'
    await expect.poll(() => c.snapshot()!.videoSaved).toBe(true)
    expect(server.video).toMatchObject({ beforeMs: 20_000, afterMs: 5000 })
    c.close()
  })

  it('gives an entry added later the time it happened', async () => {
    const server = new FakeServer()
    const c = server.client()
    await loaded(c)
    const time = new Date('2027-01-16T15:10:00.000Z')
    c.log([start, { ...tryScored('b'), at: { period: 'first', clockMs: 1000, time } }])
    await expect.poll(() => server.events[1]).toMatchObject({ at: time.toISOString() })
    c.close()
  })
})
