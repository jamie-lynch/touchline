import { DatabaseSync } from 'node:sqlite'
import {
  newVideo,
  offAir,
  type MatchEvent,
  type MatchSetup,
  type OnAir,
  type UnsavedEvent,
  type Video,
} from '@touchline/core'

export interface MatchSummary {
  setup: MatchSetup
  createdAt: string
  entries: number
}

/** Matches and their logs. Events are only ever added. */
export class Store {
  #db: DatabaseSync

  constructor(path: string) {
    this.#db = new DatabaseSync(path)
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        setup TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS on_air (
        match_id TEXT PRIMARY KEY REFERENCES matches(id),
        state TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS video (
        match_id TEXT PRIMARY KEY REFERENCES matches(id),
        body TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS events (
        match_id TEXT NOT NULL REFERENCES matches(id),
        seq INTEGER NOT NULL,
        id TEXT NOT NULL,
        body TEXT NOT NULL,
        PRIMARY KEY (match_id, seq),
        UNIQUE (match_id, id)
      ) STRICT;
    `)
  }

  list(): MatchSummary[] {
    return this.#db
      .prepare(
        `SELECT setup, created_at, (SELECT count(*) FROM events WHERE match_id = matches.id) AS entries
         FROM matches ORDER BY created_at DESC, rowid DESC`,
      )
      .all()
      .map((r) => ({
        setup: JSON.parse(r.setup as string),
        createdAt: r.created_at as string,
        entries: r.entries as number,
      }))
  }

  setup(id: string): MatchSetup | undefined {
    const row = this.#db.prepare('SELECT setup FROM matches WHERE id = ?').get(id)
    return row && JSON.parse(row.setup as string)
  }

  create(setup: MatchSetup) {
    this.#db
      .prepare('INSERT INTO matches (id, setup, created_at) VALUES (?, ?, ?)')
      .run(setup.id, JSON.stringify(setup), new Date().toISOString())
  }

  update(setup: MatchSetup) {
    this.#db
      .prepare('UPDATE matches SET setup = ? WHERE id = ?')
      .run(JSON.stringify(setup), setup.id)
  }

  events(matchId: string): MatchEvent[] {
    return this.#db
      .prepare('SELECT body FROM events WHERE match_id = ? ORDER BY seq')
      .all(matchId)
      .map((r) => JSON.parse(r.body as string))
  }

  /** Adds an event, or returns the stored copy if this one was sent before. */
  append(event: UnsavedEvent): { event: MatchEvent; added: boolean } {
    // One process with a synchronous driver, so nothing can slip in between these statements.
    const earlier = this.#db
      .prepare('SELECT body FROM events WHERE match_id = ? AND id = ?')
      .get(event.matchId, event.id)
    if (earlier) return { event: JSON.parse(earlier.body as string), added: false }
    const { next } = this.#db
      .prepare('SELECT coalesce(max(seq), 0) + 1 AS next FROM events WHERE match_id = ?')
      .get(event.matchId) as { next: number }
    const stored = { ...event, seq: next } as MatchEvent
    this.#db
      .prepare('INSERT INTO events (match_id, seq, id, body) VALUES (?, ?, ?, ?)')
      .run(event.matchId, next, event.id, JSON.stringify(stored))
    return { event: stored, added: true }
  }

  onAir(matchId: string): OnAir {
    const row = this.#db.prepare('SELECT state FROM on_air WHERE match_id = ?').get(matchId)
    return row ? JSON.parse(row.state as string) : offAir
  }

  setOnAir(matchId: string, air: OnAir) {
    this.#db
      .prepare(
        `INSERT INTO on_air (match_id, state) VALUES (?, ?)
         ON CONFLICT (match_id) DO UPDATE SET state = excluded.state`,
      )
      .run(matchId, JSON.stringify(air))
  }

  video(matchId: string): Video {
    const row = this.#db.prepare('SELECT body FROM video WHERE match_id = ?').get(matchId)
    return row ? JSON.parse(row.body as string) : newVideo
  }

  setVideo(matchId: string, video: Video) {
    this.#db
      .prepare(
        `INSERT INTO video (match_id, body) VALUES (?, ?)
         ON CONFLICT (match_id) DO UPDATE SET body = excluded.body`,
      )
      .run(matchId, JSON.stringify(video))
  }

  close() {
    this.#db.close()
  }
}
