import { DatabaseSync } from 'node:sqlite'
import {
  newVideo,
  offAir,
  type ExportJob,
  type ExportRequest,
  type MatchEvent,
  type MatchSetup,
  type OnAir,
  type SavedReport,
  type UnsavedEvent,
  type Video,
} from '@touchline/core'
import type { MatchStore, MatchSummary } from '@touchline/service'

/** A file made, or to be made, from a graphic. */
export interface ExportRow {
  id: string
  matchId: string
  request: ExportRequest
  label: string
  file: string
  status: ExportJob['status']
  error: string | null
  /** Last entry in the log when it was made. */
  seq: number
}

/** Matches in an SQLite file. */
export class Store implements MatchStore {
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
      CREATE TABLE IF NOT EXISTS reports (
        match_id TEXT PRIMARY KEY REFERENCES matches(id),
        body TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS exports (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL REFERENCES matches(id),
        request TEXT NOT NULL,
        label TEXT NOT NULL,
        file TEXT NOT NULL,
        status TEXT NOT NULL,
        error TEXT,
        seq INTEGER NOT NULL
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

  report(matchId: string): SavedReport | null {
    const row = this.#db.prepare('SELECT body FROM reports WHERE match_id = ?').get(matchId)
    return row ? JSON.parse(row.body as string) : null
  }

  setReport(matchId: string, report: SavedReport | null) {
    this.#db
      .prepare(
        `INSERT INTO reports (match_id, body) VALUES (?, ?)
         ON CONFLICT (match_id) DO UPDATE SET body = excluded.body`,
      )
      .run(matchId, JSON.stringify(report))
  }

  /** Files for a match, oldest first. */
  exports(matchId: string): ExportRow[] {
    return this.#db
      .prepare('SELECT * FROM exports WHERE match_id = ? ORDER BY rowid')
      .all(matchId)
      .map(exportRow)
  }

  export(id: string): ExportRow | undefined {
    const row = this.#db.prepare('SELECT * FROM exports WHERE id = ?').get(id)
    return row && exportRow(row)
  }

  nextExport(): ExportRow | undefined {
    const row = this.#db
      .prepare("SELECT * FROM exports WHERE status = 'waiting' ORDER BY rowid LIMIT 1")
      .get()
    return row && exportRow(row)
  }

  addExport(r: ExportRow) {
    this.#db
      .prepare(
        `INSERT INTO exports (id, match_id, request, label, file, status, error, seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(r.id, r.matchId, JSON.stringify(r.request), r.label, r.file, r.status, r.error, r.seq)
  }

  setExport(id: string, status: ExportRow['status'], error: string | null, seq: number) {
    this.#db
      .prepare('UPDATE exports SET status = ?, error = ?, seq = ? WHERE id = ?')
      .run(status, error, seq, id)
  }

  removeExport(id: string) {
    this.#db.prepare('DELETE FROM exports WHERE id = ?').run(id)
  }

  requeueExports() {
    this.#db.exec("UPDATE exports SET status = 'waiting' WHERE status = 'working'")
  }

  close() {
    this.#db.close()
  }
}

const exportRow = (r: Record<string, unknown>): ExportRow => ({
  id: r.id as string,
  matchId: r.match_id as string,
  request: JSON.parse(r.request as string),
  label: r.label as string,
  file: r.file as string,
  status: r.status as ExportRow['status'],
  error: r.error as string | null,
  seq: r.seq as number,
})
