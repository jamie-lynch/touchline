import {
  airChange,
  changeAir,
  readContest,
  savedReport,
  shapeOf,
  videoSchema,
  zodMessages,
  type LiveMessage,
  type Contest,
  type ContestEvent,
  type OnAir,
  type SavedReport,
  type Unsaved,
  type Video,
} from '@touchline/core'
import type { z } from 'zod'

export interface MatchSummary {
  setup: Contest
  createdAt: string
  entries: number
}

/** Where matches are kept. Events are only ever added. */
export interface MatchStore {
  /** Newest first. */
  list(): MatchSummary[]
  setup(id: string): Contest | undefined
  create(setup: Contest): void
  update(setup: Contest): void
  events(matchId: string): ContestEvent[]
  /** Adds an event, or returns the stored copy if this one was sent before. */
  append(event: Unsaved<ContestEvent>): { event: ContestEvent; added: boolean }
  onAir(matchId: string): OnAir
  setOnAir(matchId: string, air: OnAir): void
  video(matchId: string): Video
  setVideo(matchId: string, video: Video): void
  /** null while the report is still written from the log. */
  report(matchId: string): SavedReport | null
  setReport(matchId: string, report: SavedReport | null): void
}

export interface Reply {
  status: number
  body: unknown
}
const ok = (body: unknown, status = 200): Reply => ({ status, body })
const refuse = (status: number, ...errors: string[]): Reply => ({ status, body: { errors } })
const invalid = (error: z.ZodError) => refuse(400, ...zodMessages(error))

/**
 * The API, apart from how requests arrive. It runs behind a web server, and inside the page in
 * the demo, so it uses nothing that only one of those has.
 */
export class MatchService {
  #store: MatchStore
  #broadcast: (matchId: string, message: LiveMessage) => void
  #timers = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(store: MatchStore, broadcast: (matchId: string, message: LiveMessage) => void) {
    this.#store = store
    this.#broadcast = broadcast
  }

  close() {
    for (const t of this.#timers.values()) clearTimeout(t)
    this.#timers.clear()
  }

  /** Answers a request. The path starts after /api. */
  handle(method: string, path: string, body?: unknown): Reply {
    const [, area, id, action, extra] = path.split('?')[0]!.split('/')
    const route = `${method} ${area}${id ? '/:id' : ''}${action ? `/${action}` : ''}`
    if (extra !== undefined) return refuse(404, 'Not found')
    if (route === 'GET health') return ok({ ok: true })
    if (route === 'GET matches') return ok(this.#store.list())
    if (route === 'POST matches') return this.#create(body)
    const setup = area === 'matches' && id ? this.#store.setup(id) : undefined
    if (setup)
      switch (route) {
        case 'GET matches/:id':
          return ok({ setup, events: this.#store.events(setup.id) })
        case 'PUT matches/:id':
          return this.#update(setup, body)
        case 'POST matches/:id/events':
          return this.#log(setup, body)
        case 'POST matches/:id/air':
          return this.#changeAir(setup, body)
        case 'PUT matches/:id/video':
          return this.#changeVideo(setup, body)
        case 'GET matches/:id/report':
          return ok(this.#store.report(setup.id))
        case 'PUT matches/:id/report':
          return this.#changeReport(setup, body)
      }
    return refuse(404, 'Not found')
  }

  /** The whole match, for a screen that has just connected. undefined if there is no such match. */
  hello(matchId: string): LiveMessage | undefined {
    const setup = this.#store.setup(matchId)
    return (
      setup && {
        type: 'sync',
        setup,
        events: this.#store.events(matchId),
        air: this.#getAir(matchId),
        video: this.#store.video(matchId),
        now: new Date().toISOString(),
      }
    )
  }

  #create(body: unknown): Reply {
    const parsed = readContest(body)
    if (!parsed.success) return invalid(parsed.error)
    const setup = { ...parsed.data, id: crypto.randomUUID() } as Contest
    this.#store.create(setup)
    return ok(setup, 201)
  }

  #update(current: Contest, body: unknown): Reply {
    const parsed = readContest(body)
    if (!parsed.success) return invalid(parsed.error)
    const setup = { ...parsed.data, id: current.id } as Contest
    if (this.#store.events(current.id).length > 0) {
      if (setup.sport !== current.sport)
        return refuse(409, 'The sport is fixed once a match has entries')
      const fixed = shapeOf(current).fixed(current, setup)
      if (fixed) return refuse(409, fixed)
    }
    this.#store.update(setup)
    this.#broadcast(setup.id, { type: 'setup', setup })
    return ok(setup)
  }

  #log(setup: Contest, body: unknown): Reply {
    if (typeof body !== 'object' || body === null) return refuse(400, 'Send an event')
    // seq is ours to assign, so any value sent is ignored.
    const read = shapeOf(setup).read(setup, { ...body, matchId: setup.id, seq: 0 })
    if ('errors' in read) return refuse(400, ...read.errors)
    const { seq: _, ...unsaved } = read.event
    const { event, added } = this.#store.append(unsaved as Unsaved<ContestEvent>)
    if (added) this.#broadcast(setup.id, { type: 'event', event })
    return ok(event, added ? 201 : 200)
  }

  /** Takes a graphic on or off air. */
  #changeAir(setup: Contest, body: unknown): Reply {
    const parsed = airChange.safeParse(body)
    if (!parsed.success) return invalid(parsed.error)
    const air = changeAir(this.#getAir(setup.id), parsed.data, new Date())
    this.#setAir(setup.id, air)
    return ok(air)
  }

  /** Sync marks and clip choices, replaced as a whole. */
  #changeVideo(setup: Contest, body: unknown): Reply {
    const parsed = videoSchema.safeParse(body)
    if (!parsed.success) return invalid(parsed.error)
    this.#store.setVideo(setup.id, parsed.data)
    this.#broadcast(setup.id, { type: 'video', video: parsed.data })
    return ok(parsed.data)
  }

  /** An edited report, or null to go back to the one written from the log. */
  #changeReport(setup: Contest, body: unknown): Reply {
    const parsed = savedReport.nullable().safeParse(body)
    if (!parsed.success) return invalid(parsed.error)
    this.#store.setReport(setup.id, parsed.data)
    return ok(parsed.data)
  }

  /** Captions with a time limit come off here, so it works even if the control page is closed. */
  #setAir(matchId: string, air: OnAir) {
    clearTimeout(this.#timers.get(matchId))
    this.#timers.delete(matchId)
    this.#store.setOnAir(matchId, air)
    this.#broadcast(matchId, { type: 'air', air })
    const until = air.caption?.until
    if (!until) return
    const off = () => {
      this.#timers.delete(matchId)
      const latest = this.#store.onAir(matchId)
      // In the demo another tab may have put something else up since.
      if (latest.caption?.until === until) this.#setAir(matchId, { ...latest, caption: null })
    }
    this.#timers.set(matchId, setTimeout(off, Date.parse(until) - Date.now()))
  }

  /** After a restart the timer is gone, so a caption past its limit is taken off when next read. */
  #getAir(matchId: string): OnAir {
    const air = this.#store.onAir(matchId)
    if (!air.caption?.until || this.#timers.has(matchId)) return air
    if (Date.parse(air.caption.until) > Date.now()) this.#setAir(matchId, air)
    else this.#setAir(matchId, { ...air, caption: null })
    return this.#store.onAir(matchId)
  }
}
