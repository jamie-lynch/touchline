import {
  newVideo,
  offAir,
  type MatchEvent,
  type MatchSetup,
  type OnAir,
  type SavedReport,
  type UnsavedEvent,
  type Video,
} from '@touchline/core'
import type { MatchStore, MatchSummary } from '@touchline/service'

export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

/** Sites on the same address share one storage, so all keys start with this. */
export const PREFIX = 'touchline:'
const DEMO = `${PREFIX}demo:`

interface Entry {
  setup: MatchSetup
  createdAt: string
}

/** Matches kept in the browser. Reads storage every time, because other tabs write to it too. */
export class BrowserStore implements MatchStore {
  #kv: KeyValue

  constructor(kv: KeyValue) {
    this.#kv = kv
  }

  #read<T>(key: string, otherwise: T): T {
    const text = this.#kv.getItem(DEMO + key)
    return text === null ? otherwise : JSON.parse(text)
  }
  #write(key: string, value: unknown) {
    this.#kv.setItem(DEMO + key, JSON.stringify(value))
  }
  #matches = () => this.#read<Entry[]>('matches', [])

  get isNew(): boolean {
    return this.#kv.getItem(`${DEMO}matches`) === null
  }

  /** Removes everything Touchline has stored, including entries waiting to be saved. */
  clear() {
    const keys = Array.from({ length: this.#kv.length }, (_, i) => this.#kv.key(i)!)
    for (const k of keys) if (k.startsWith(PREFIX)) this.#kv.removeItem(k)
  }

  list(): MatchSummary[] {
    return this.#matches()
      .map((m) => ({ ...m, entries: this.events(m.setup.id).length }))
      .reverse()
  }

  setup(id: string): MatchSetup | undefined {
    return this.#matches().find((m) => m.setup.id === id)?.setup
  }

  create(setup: MatchSetup) {
    this.#write('matches', [...this.#matches(), { setup, createdAt: new Date().toISOString() }])
  }

  update(setup: MatchSetup) {
    this.#write(
      'matches',
      this.#matches().map((m) => (m.setup.id === setup.id ? { ...m, setup } : m)),
    )
  }

  events(matchId: string): MatchEvent[] {
    return this.#read(`events:${matchId}`, [])
  }

  append(event: UnsavedEvent): { event: MatchEvent; added: boolean } {
    const events = this.events(event.matchId)
    const earlier = events.find((e) => e.id === event.id)
    if (earlier) return { event: earlier, added: false }
    const stored = { ...event, seq: (events.at(-1)?.seq ?? 0) + 1 } as MatchEvent
    this.#write(`events:${event.matchId}`, [...events, stored])
    return { event: stored, added: true }
  }

  onAir(matchId: string): OnAir {
    return this.#read(`air:${matchId}`, offAir)
  }
  setOnAir(matchId: string, air: OnAir) {
    this.#write(`air:${matchId}`, air)
  }

  video(matchId: string): Video {
    return this.#read(`video:${matchId}`, newVideo)
  }
  setVideo(matchId: string, video: Video) {
    this.#write(`video:${matchId}`, video)
  }

  report(matchId: string): SavedReport | null {
    return this.#read(`report:${matchId}`, null)
  }
  setReport(matchId: string, report: SavedReport | null) {
    this.#write(`report:${matchId}`, report)
  }

  /** Adds a finished match, log and all. */
  import(setup: MatchSetup, events: readonly MatchEvent[], video: Video) {
    this.create(setup)
    this.#write(`events:${setup.id}`, events)
    this.setVideo(setup.id, video)
  }
}

/** Stands in when the browser blocks storage. Works until the page is closed. */
export function memoryStorage(): KeyValue {
  const data = new Map<string, string>()
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size
    },
  }
}
