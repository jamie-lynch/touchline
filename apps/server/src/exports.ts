import { randomUUID } from 'node:crypto'
import { createWriteStream, mkdirSync, rmSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  cueLabel,
  fileName,
  type ExportJob,
  type ExportList,
  type ExportRequest,
  type MatchSetup,
} from '@touchline/core'
import type { ExportRow, Store } from './store.ts'

/** Turns graphics into files, one at a time, by handing each to the renderer. */
export class Exports {
  #store: Store
  #folder: string
  #renderer: string | undefined
  #busy = false
  #stopping = new AbortController()

  /** renderer is its address. Without one, files can't be made. */
  constructor(store: Store, folder: string, renderer: string | undefined) {
    this.#store = store
    this.#folder = folder
    this.#renderer = renderer
    if (!renderer) return
    mkdirSync(folder, { recursive: true })
    // Anything interrupted by a restart starts again.
    store.requeueExports()
    void this.#work()
  }

  close() {
    this.#stopping.abort()
  }

  list(matchId: string): ExportList {
    const last = this.#store.events(matchId).at(-1)?.seq ?? 0
    return {
      available: this.#renderer !== undefined,
      jobs: this.#store.exports(matchId).map((r) => toJob(r, last)),
    }
  }

  /** Queues a graphic. Asking again for the same one replaces the earlier file. */
  add(setup: MatchSetup, request: ExportRequest): ExportJob | null {
    const events = this.#store.events(setup.id)
    const label = cueLabel(setup, events, request.cue)
    if (label === null) return null
    for (const old of this.#store.exports(setup.id))
      if (
        old.request.format === request.format &&
        JSON.stringify(old.request.cue) === JSON.stringify(request.cue)
      )
        this.remove(old.id)
    const row: ExportRow = {
      id: randomUUID(),
      matchId: setup.id,
      request,
      label,
      file: fileName(setup, events, label, request.format),
      status: 'waiting',
      error: null,
      seq: 0,
    }
    this.#store.addExport(row)
    void this.#work()
    return toJob(row, 0)
  }

  /** If it is being made at the moment, the file is thrown away when it arrives. */
  remove(id: string) {
    this.#store.removeExport(id)
    rmSync(this.path(id), { force: true })
  }

  path = (id: string) => join(this.#folder, id)

  async #work() {
    if (this.#busy || !this.#renderer) return
    this.#busy = true
    try {
      for (let row; !this.#stopping.signal.aborted && (row = this.#store.nextExport());)
        await this.#make(row)
    } finally {
      this.#busy = false
    }
  }

  async #make({ id, matchId, request }: ExportRow) {
    const seq = this.#store.events(matchId).at(-1)?.seq ?? 0
    this.#store.setExport(id, 'working', null, seq)
    const part = `${this.path(id)}.part`
    try {
      const res = await fetch(`${this.#renderer}/render`, {
        method: 'POST',
        body: JSON.stringify({ matchId, ...request }),
        signal: this.#stopping.signal,
      })
      if (!res.ok || !res.body) throw new Error(await res.text())
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(part))
      if (!this.#store.export(id)) return
      await rename(part, this.path(id))
      this.#store.setExport(id, 'done', null, seq)
    } catch (e) {
      // Shutting down. It is picked up again at the next start.
      if (this.#stopping.signal.aborted) return
      console.error('Export failed:', e)
      const lost = e instanceof TypeError
      this.#store.setExport(
        id,
        'failed',
        lost ? 'The renderer isn’t answering' : 'The renderer couldn’t make this file',
        seq,
      )
    } finally {
      rmSync(part, { force: true })
    }
  }
}

const toJob = (r: ExportRow, last: number): ExportJob => ({
  ...r.request,
  id: r.id,
  label: r.label,
  file: r.file,
  status: r.status,
  ...(r.error && { error: r.error }),
  outdated: r.status === 'done' && r.seq < last,
})
