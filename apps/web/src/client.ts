import {
  derive,
  newVideo,
  offAir,
  readClock,
  type LiveMessage,
  type Contest,
  type ContestEvent,
  type CricketBody,
  type Derived,
  type DerivedOf,
  type EventBody,
  type FieldBody,
  type OnAir,
  type ShapeId,
  type TennisBody,
  type Unsaved,
  type Video,
} from '@touchline/core'

/** Something to log. The client adds the time, and for a timed match the clock. */
export interface Draft {
  id: string
  body: EventBody | TennisBody | CricketBody | FieldBody
  /**
   * For starting a period, which has its own place on the clock, and for entries added later,
   * which also need the real time they happened.
   */
  at?: { period?: string; clockMs?: number; time?: Date }
}

/** The match as it stands. Its events are the saved ones, then those still waiting. */
export type Snapshot = Derived & Shared
export type SnapshotOf<T extends ShapeId> = DerivedOf<T> & Shared
interface Shared {
  air: OnAir
  video: Video
  /** False while a change to the video settings has yet to reach the server. */
  videoSaved: boolean
  waiting: number
  connected: boolean
  /** Entries the server refused, which should never happen but must not vanish silently. */
  refused: string[]
}

export interface Socket {
  onmessage: ((m: { data: string }) => void) | null
  onclose: (() => void) | null
  close(): void
}

export interface ClientOptions {
  matchId: string
  fetch: (url: string, init: RequestInit) => Promise<Response>
  openSocket: (path: string) => Socket
  /** Unsent entries are kept here, so they survive a reload. Leave out for screens that only watch. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>
  localTime?: () => Date
  retryMs?: number
}

interface Waiting {
  order: number
  event: Unsaved<ContestEvent>
}

/**
 * Keeps one match up to date. New entries show at once, are saved in the browser, and are sent
 * in order until the server confirms them.
 */
export class MatchClient {
  #o: Required<Omit<ClientOptions, 'storage'>> & Pick<ClientOptions, 'storage'>
  #setup: Contest | undefined
  #saved = new Map<string, ContestEvent>()
  #waiting: Waiting[]
  #refused: string[] = []
  #connected = false
  #snapshot: Snapshot | undefined
  #subscribers = new Set<() => void>()
  #socket: Socket | undefined
  #timers = new Set<ReturnType<typeof setTimeout>>()
  #air = offAir
  #video = newVideo
  /** The server's copy, to go back to if it refuses a change. */
  #savedVideo = newVideo
  #videoChanged = false
  #videoSending = false
  /** How far this computer's clock is behind the server's. */
  #offset = 0
  #sending = false
  #open = false

  constructor(options: ClientOptions) {
    this.#o = { localTime: () => new Date(), retryMs: 1000, ...options }
    this.#waiting = this.#load()
  }

  open() {
    this.#open = true
    this.#connect()
    void this.#send()
    void this.#sendVideo()
  }

  close() {
    this.#open = false
    // A socket reports closing late, by which time a new one may be open.
    if (this.#socket) this.#socket.onclose = this.#socket.onmessage = null
    this.#socket?.close()
    this.#connected = false
    for (const t of this.#timers) clearTimeout(t)
    this.#timers.clear()
  }

  subscribe = (fn: () => void) => {
    this.#subscribers.add(fn)
    return () => void this.#subscribers.delete(fn)
  }

  /** undefined until the match has loaded. */
  snapshot = (): Snapshot | undefined => this.#snapshot

  /** The time by the server's clock, so screens on different computers show the same match clock. */
  now = (): Date => new Date(this.#o.localTime().getTime() + this.#offset)

  log(drafts: Draft[]) {
    for (const { id, body, at } of drafts) {
      if (!this.#snapshot) return
      const now = this.now()
      const time = (at?.time ?? now).toISOString()
      const event = {
        ...body,
        id,
        matchId: this.#o.matchId,
        at: time,
        ...this.#place(at, now),
      } as Unsaved<ContestEvent>
      const order = Math.max(now.getTime(), (this.#waiting.at(-1)?.order ?? 0) + 1)
      const item = { order, event }
      this.#waiting.push(item)
      // One key per entry, so two tabs can't overwrite each other's queue.
      this.#o.storage?.setItem(this.#prefix + id, JSON.stringify(item))
      this.#changed()
    }
    void this.#send()
  }

  /** Where the match clock is, for contests that have one. */
  #place(at: Draft['at'], now: Date) {
    if (this.#snapshot?.shape !== 'timed') return {}
    const { clock } = this.#snapshot.state
    return at?.period !== undefined
      ? { period: at.period, clockMs: at.clockMs }
      : { period: clock.period, clockMs: Math.floor(readClock(clock, now)) }
  }

  /** Changes the video settings. Shows at once, and keeps trying to save while the page is open. */
  setVideo(change: (video: Video) => Video) {
    this.#video = change(this.#video)
    this.#videoChanged = true
    this.#changed()
    void this.#sendVideo()
  }

  #receiveVideo(video: Video) {
    this.#savedVideo = video
    // An older copy must not undo a change that is still on its way.
    if (!this.#videoChanged && !this.#videoSending) this.#video = video
  }

  async #sendVideo() {
    if (this.#videoSending) return
    this.#videoSending = true
    while (this.#open && this.#videoChanged) {
      this.#videoChanged = false
      try {
        const res = await this.#o.fetch(`/api/matches/${this.#o.matchId}/video`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(this.#video),
          signal: AbortSignal.timeout(5000),
        })
        if (res.ok) this.#savedVideo = await res.json()
        else if (res.status === 400) {
          const { errors } = (await res.json()) as { errors: string[] }
          this.#refused = [...this.#refused, errors.join('. ')]
          this.#video = this.#savedVideo
          this.#videoChanged = false
        } else throw new Error(`Server answered ${res.status}`)
      } catch {
        this.#videoChanged = true
        this.#videoSending = false
        if (this.#open) this.#later(() => void this.#sendVideo())
        return
      }
    }
    this.#videoSending = false
    this.#changed()
  }

  get #prefix() {
    return `touchline:waiting:${this.#o.matchId}:`
  }

  #load(): Waiting[] {
    const { storage } = this.#o
    const found: Waiting[] = []
    if (!storage) return found
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)!
      if (key.startsWith(this.#prefix)) found.push(JSON.parse(storage.getItem(key)!))
    }
    return found.sort((a, b) => a.order - b.order)
  }

  #settle(id: string) {
    this.#waiting = this.#waiting.filter((w) => w.event.id !== id)
    this.#o.storage?.removeItem(this.#prefix + id)
  }

  #receive(event: ContestEvent) {
    this.#saved.set(event.id, event)
    this.#settle(event.id)
  }

  #changed() {
    if (this.#setup) {
      const saved = [...this.#saved.values()].sort((a, b) => a.seq - b.seq)
      const last = saved.at(-1)?.seq ?? 0
      const waiting = this.#waiting.map(
        (w, i) => ({ ...w.event, seq: last + 1 + i }) as ContestEvent,
      )
      const events = [...saved, ...waiting]
      this.#snapshot = {
        ...derive(this.#setup, events),
        air: this.#air,
        video: this.#video,
        videoSaved: !this.#videoChanged && !this.#videoSending,
        waiting: waiting.length,
        connected: this.#connected,
        refused: this.#refused,
      }
    }
    for (const fn of this.#subscribers) fn()
  }

  #later(fn: () => void) {
    const t = setTimeout(() => {
      this.#timers.delete(t)
      fn()
    }, this.#o.retryMs)
    this.#timers.add(t)
  }

  #connect() {
    const socket = this.#o.openSocket(`/api/matches/${this.#o.matchId}/live`)
    this.#socket = socket
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data) as LiveMessage
      if (message.type === 'event') this.#receive(message.event)
      else if (message.type === 'air') this.#air = message.air
      else if (message.type === 'video') this.#receiveVideo(message.video)
      else this.#setup = message.setup
      if (message.type === 'sync') {
        this.#air = message.air
        this.#receiveVideo(message.video)
        const behind = Date.parse(message.now) - this.#o.localTime().getTime()
        // Small differences are only the time the message took to arrive.
        this.#offset = Math.abs(behind) > 500 ? behind : 0
        this.#connected = true
        for (const e of message.events) this.#receive(e)
      }
      this.#changed()
    }
    socket.onclose = () => {
      this.#connected = false
      this.#changed()
      if (this.#open) this.#later(() => this.#connect())
    }
  }

  async #send() {
    if (this.#sending) return
    this.#sending = true
    while (this.#open && this.#waiting[0]) {
      const { event } = this.#waiting[0]
      try {
        const res = await this.#o.fetch(`/api/matches/${this.#o.matchId}/events`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(event),
          signal: AbortSignal.timeout(5000),
        })
        if (res.ok) {
          this.#receive(await res.json())
        } else if (res.status === 400) {
          const { errors } = (await res.json()) as { errors: string[] }
          this.#refused = [...this.#refused, errors.join('. ')]
          this.#settle(event.id)
        } else throw new Error(`Server answered ${res.status}`)
        this.#changed()
      } catch {
        // Offline, or the server is down. The entry stays queued.
        this.#sending = false
        if (this.#open) this.#later(() => void this.#send())
        return
      }
    }
    this.#sending = false
  }
}
