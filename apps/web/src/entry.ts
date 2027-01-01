import {
  globalKeys,
  opponent,
  parseShirt,
  sportOf,
  undoTarget,
  voidOf,
  type CardKind,
  type EventBody,
  type FoulKind,
  type MatchEvent,
  type MatchSetup,
  type MatchState,
  type Team,
} from '@touchline/core'

/** Where the operator is in the team, action, shirt number sequence. */
export type Entry =
  | { step: 'idle' }
  | { step: 'team'; team: Team }
  /** Already logged. Waiting for a shirt number to add to it. */
  | { step: 'player'; team: Team; eventId: string; label: string; digits: string }
  | { step: 'sub'; team: Team; off?: number; digits: string }

export const idle: Entry = { step: 'idle' }

export interface Draft {
  id: string
  body: EventBody
  /**
   * For starting a period, which has its own place on the clock, and for entries added later,
   * which also need the real time they happened.
   */
  at?: { period: string; clockMs: number; time?: Date }
}

export interface Context {
  setup: MatchSetup
  state: MatchState
  events: readonly MatchEvent[]
  newId: () => string
}

export interface Result {
  entry: Entry
  log: Draft[]
  message?: string
}

const amendPlayer = (ctx: Context, target: string, player: number): Draft => ({
  id: ctx.newId(),
  body: { type: 'amend', target, changes: { player } },
})

/** Handles one key. Pure: the caller logs the drafts and keeps the returned entry. */
export function press(entry: Entry, key: string, ctx: Context): Result {
  const k = key.length === 1 ? key.toUpperCase() : key
  if (entry.step !== 'player' && entry.step !== 'sub') return command(entry, k, ctx)

  if (/^\d$/.test(k)) {
    const digits = entry.digits + k
    const number = parseShirt(digits)
    const zero = digits.startsWith('0') && !sportOf(ctx.setup).zeroShirts
    return { entry: number === null || zero ? entry : { ...entry, digits }, log: [] }
  }
  if (k === 'Backspace') return { entry: { ...entry, digits: entry.digits.slice(0, -1) }, log: [] }
  if (k === 'Escape') return { entry: idle, log: [] }
  if (k === 'Enter' && entry.digits === '')
    return entry.step === 'player' ? { entry: idle, log: [] } : { entry, log: [] }

  if (entry.step === 'player') {
    const log = entry.digits ? [amendPlayer(ctx, entry.eventId, parseShirt(entry.digits)!)] : []
    if (k === 'Enter') return { entry: idle, log }
    // Play has moved on, so keep the number typed so far and handle the new key.
    const next = command(idle, k, ctx)
    return { ...next, log: [...log, ...next.log] }
  }

  if (k === 'Enter') return pickSub(entry, parseShirt(entry.digits)!, ctx)
  const next = command(idle, k, ctx)
  return { ...next, message: next.message ?? 'Substitution not logged' }
}

/** A player chosen with the mouse instead of by number. */
export function pick(entry: Entry, team: Team, player: number, ctx: Context): Result {
  if (entry.step === 'player' && entry.team === team)
    return { entry: idle, log: [amendPlayer(ctx, entry.eventId, player)] }
  if (entry.step === 'sub' && entry.team === team) return pickSub(entry, player, ctx)
  return { entry, log: [] }
}

function pickSub(entry: Extract<Entry, { step: 'sub' }>, player: number, ctx: Context): Result {
  const { team, off } = entry
  if (off === undefined) return { entry: { ...entry, off: player, digits: '' }, log: [] }
  if (off === player)
    return { entry: { ...entry, digits: '' }, log: [], message: 'Choose a different player' }
  return { entry: idle, log: [{ id: ctx.newId(), body: { type: 'sub', team, off, on: player } }] }
}

function command(entry: Entry, k: string, ctx: Context): Result {
  const sport = sportOf(ctx.setup)
  const { clock, possession } = ctx.state
  const team = entry.step === 'team' ? entry.team : undefined
  const one = (body: EventBody, next: Entry = idle): Result => ({
    entry: next,
    log: [{ id: ctx.newId(), body }],
  })
  const no = (message?: string): Result => ({ entry, log: [], message })
  const shootout = sport.periods.find((p) => p.id === clock.period)?.shootout ?? false

  if (k === 'Escape') return { entry: idle, log: [] }
  const global = Object.hasOwn(globalKeys, k) ? globalKeys[k as keyof typeof globalKeys] : undefined
  switch (global) {
    case 'home':
    case 'away':
      return { entry: { step: 'team', team: global }, log: [] }
    case 'highlight':
      return one({ type: 'highlight' })
    case 'clock':
      if (!clock.open || shootout) return no('The clock only runs during a period')
      return one({ type: 'clock', action: clock.running ? 'stop' : 'start' }, entry)
    case 'dead ball':
      return clock.open ? one({ type: 'possession', team: null }) : no('Play has not started')
    case 'switch possession': {
      if (!clock.open) return no('Play has not started')
      // Naming a team first gives them the ball. Otherwise it changes hands.
      const last = possession.team ?? lastHolder(ctx.events)
      return one({ type: 'possession', team: team ?? (last ? opponent(last) : 'home') })
    }
  }

  const keys = shootout && sport.shootoutKeys
  const kick = keys ? (k === keys.scored ? true : k === keys.missed ? false : undefined) : undefined
  const score = keys ? undefined : Object.entries(sport.scores).find(([, s]) => s.key === k)
  const tally = keys ? undefined : Object.entries(sport.tallies).find(([, t]) => t.key === k)
  const card = Object.entries(sport.cards).find(([, c]) => c.key === k)
  const foul = Object.entries(sport.fouls?.kinds ?? {}).find(([, f]) => f.key === k)
  const isSub = k === sport.subKey
  if (kick === undefined && !score && !tally && !card && !foul && !isSub) return no()
  if (!team) return no('Choose a team first: F or J')
  if (!clock.period && !card && !foul && !isSub) return no('Start the match first')

  if (isSub) return { entry: { step: 'sub', team, digits: '' }, log: [] }
  if (tally) return one({ type: 'tally', stat: tally[0], team })
  const id = ctx.newId()
  const awaiting = (label: string): Entry => ({
    step: 'player',
    team,
    eventId: id,
    label,
    digits: '',
  })
  if (score) {
    const [kind, { label, teamAward }] = score
    return {
      entry: teamAward ? idle : awaiting(label),
      log: [{ id, body: { type: 'score', kind, team } }],
    }
  }
  if (foul) {
    const [kind, { label, bench }] = foul
    return {
      entry: bench ? idle : awaiting(label),
      log: [{ id, body: { type: 'foul', kind: kind as FoulKind, team } }],
    }
  }
  if (card) {
    const [kind, { label }] = card
    return {
      entry: awaiting(label),
      log: [{ id, body: { type: 'card', kind: kind as CardKind, team } }],
    }
  }
  return {
    entry: awaiting(kick ? 'Scored' : 'Missed'),
    log: [{ id, body: { type: 'shootout', team, scored: kick! } }],
  }
}

function lastHolder(events: readonly MatchEvent[]): Team | undefined {
  const last = events.findLast((e) => e.type === 'possession' && e.team !== null)
  return last?.type === 'possession' ? (last.team ?? undefined) : undefined
}

export function undo(ctx: Context): Result & { undone?: string } {
  const target = undoTarget(sportOf(ctx.setup), ctx.events)
  if (!target) return { entry: idle, log: [], message: 'Nothing to undo' }
  return {
    entry: idle,
    log: [{ id: ctx.newId(), body: { type: 'void', target: target.id } }],
    undone: target.id,
  }
}

export function restore(ctx: Context, id: string): Draft[] {
  const target = voidOf(sportOf(ctx.setup), ctx.events, id)
  return target ? [{ id: ctx.newId(), body: { type: 'void', target: target.id } }] : []
}

export interface PeriodStep {
  label: string
  body: EventBody
  at?: Draft['at']
}

/** What can happen next: kick off, end the period, or finish. The first is the usual one. */
export function periodSteps({ setup, state }: Pick<Context, 'setup' | 'state'>): PeriodStep[] {
  if (state.finished) return []
  const { periods, noDraws } = sportOf(setup)
  const { clock, score } = state
  const index = periods.findIndex((p) => p.id === clock.period)
  const current = periods[index]
  const next = periods[index + 1]
  const fullTime: PeriodStep = { label: 'Full time', body: { type: 'fullTime' } }
  if (current?.shootout) return [fullTime]
  if (current && clock.open)
    return [
      { label: `End ${current.label.toLowerCase()}`, body: { type: 'period', action: 'end' } },
    ]
  const start: PeriodStep[] = next
    ? [
        {
          label: `Start ${next.label.toLowerCase()}`,
          body: { type: 'period', action: 'start' },
          at: { period: next.id, clockMs: next.startMs },
        },
      ]
    : []
  if (!current?.canEnd) return start
  // Extra time was only played to find a winner, so a level score means carrying on.
  return (current.extra || noDraws) && score.home === score.away
    ? [...start, fullTime]
    : [fullTime, ...start]
}
