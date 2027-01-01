import {
  describeTennis,
  nextPenalty,
  opponent,
  standingPoints,
  voidOf,
  type PointWay,
  type Team,
  type TennisEvent,
  type TennisSetup,
  type TennisState,
} from '@touchline/core'
import type { Draft } from './client.ts'

/** Where the operator is. A point is logged by one key, and the next key can say how it was won. */
export interface TennisEntry {
  step: 'idle' | 'server' | 'penalty'
  /** The pair that serves first, while one of them is being chosen. */
  team?: Team
  /** The first serve of the coming point was a fault. */
  fault?: boolean
  /** The point just logged, which can still be described. */
  last?: string
}
export const ready: TennisEntry = { step: 'idle' }

export interface TennisContext {
  setup: TennisSetup
  state: TennisState
  events: readonly TennisEvent[]
  newId: () => string
}
export interface TennisResult {
  entry: TennisEntry
  log: Draft[]
  message?: string
}

export const ways: Record<string, { how: PointWay; label: string }> = {
  W: { how: 'winner', label: 'Winner' },
  E: { how: 'forced', label: 'Forced error' },
  U: { how: 'unforced', label: 'Unforced error' },
}

export function pressTennis(entry: TennisEntry, key: string, ctx: TennisContext): TennisResult {
  const { setup, state, newId } = ctx
  const k = key.toUpperCase()
  const team: Team | undefined = k === 'F' ? 'home' : k === 'J' ? 'away' : undefined
  const stay = (message?: string): TennisResult => ({
    entry,
    log: [],
    ...(message && { message }),
  })
  const start = (t: Team, player?: 1 | 2): TennisResult => ({
    entry: ready,
    log: [{ id: newId(), body: { type: 'start', team: t, ...(player && { player }) } }],
  })

  if (k === 'ESCAPE') return { entry: ready, log: [] }
  if (k === 'H') return { entry, log: [{ id: newId(), body: { type: 'highlight' } }] }

  if (!state.started) {
    if (entry.step === 'server' && (k === '1' || k === '2'))
      return start(entry.team!, Number(k) as 1 | 2)
    if (!team) return stay('Choose who serves first')
    return setup.teams[team].players.length > 1
      ? { entry: { step: 'server', team }, log: [] }
      : start(team)
  }

  const way = ways[k]
  if (way) {
    if (!entry.last) return stay('Log the point first: F or J')
    const changes = { how: way.how }
    return {
      entry,
      log: [{ id: newId(), body: { type: 'amend', target: entry.last, changes } }],
      message: way.label,
    }
  }
  if (state.finished)
    return 'FJADVO'.includes(k) ? stay('The match is over. Undo to carry on.') : stay()

  if (entry.step === 'penalty') {
    if (!team) return stay()
    const kind = nextPenalty(state, team)
    const body = { type: 'penalty', team, kind } as const
    const message = describeTennis(setup, { ...body, id: '', matchId: '', seq: 0, at: '' })
    return { entry: ready, log: [{ id: newId(), body }], message }
  }
  const point = (t: Team, how?: PointWay): TennisResult => {
    const id = newId()
    const serve = entry.fault || how === 'doubleFault' ? { serve: 2 as const } : {}
    return {
      // An ace or double fault has already said how it was won.
      entry: how ? ready : { step: 'idle', last: id },
      log: [{ id, body: { type: 'point', team: t, ...(how && { how }), ...serve } }],
    }
  }
  if (team) return point(team)
  if (k === 'A') return point(state.server.team, 'ace')
  if (k === 'D')
    return entry.fault
      ? point(opponent(state.server.team), 'doubleFault')
      : { entry: { step: 'idle', fault: true }, log: [] }
  if (k === 'V') return { entry: { step: 'penalty' }, log: [] }
  if (k === 'O' && setup.teams.home.players.length > 1) {
    const { team: t, player } = state.server
    return {
      entry: ready,
      log: [{ id: newId(), body: { type: 'order', team: t, player: player === 1 ? 2 : 1 } }],
    }
  }
  return stay()
}

/** Takes back the newest entry that stands, or a fault that hasn't been logged yet. */
export function undoTennis(
  entry: TennisEntry,
  { events, newId }: TennisContext,
): TennisResult & { undone?: string } {
  if (entry.fault || entry.step !== 'idle') return { entry: ready, log: [] }
  const { facts } = standingPoints(events)
  const target = facts.toSorted((a, b) => a.seq - b.seq).at(-1)
  if (!target) return { entry: ready, log: [], message: 'Nothing to undo' }
  return {
    entry: ready,
    log: [{ id: newId(), body: { type: 'void', target: target.id } }],
    undone: target.id,
  }
}

export function restoreTennis({ events, state, newId }: TennisContext, id: string): Draft[] {
  const target = voidOf(events, state.voided, id)
  return target ? [{ id: newId(), body: { type: 'void', target: target.id } }] : []
}
