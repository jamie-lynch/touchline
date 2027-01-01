import {
  parseShirt,
  standingBalls,
  voidOf,
  type Ball,
  type CricketBody,
  type CricketEvent,
  type CricketSetup,
  type CricketState,
  type Dismissal,
  type Wicket,
} from '@touchline/core'
import type { Draft } from './client.ts'

/**
 * Where the operator is. W, N, B, L and R say something about the coming ball, and then a number
 * of runs logs it. O asks how someone was out first.
 */
export interface CricketEntry {
  step: 'idle' | 'how' | 'who' | 'ran' | 'fielder' | 'bowler' | 'penalty'
  /** A shirt number being typed. */
  digits: string
  delivery?: 'wide' | 'noBall'
  off?: 'bye' | 'legBye'
  /** All run, so a 4 didn't reach the boundary. */
  run?: boolean
  wicket?: Wicket
  /** Completed before a run out. */
  runs?: number
}
export const ready: CricketEntry = { step: 'idle', digits: '' }

export interface CricketContext {
  setup: CricketSetup
  state: CricketState
  events: readonly CricketEvent[]
  newId: () => string
}
export interface CricketResult {
  entry: CricketEntry
  log: Draft[]
  message?: string
}

export const hows: Record<string, { how: Dismissal; label: string }> = {
  B: { how: 'bowled', label: 'Bowled' },
  C: { how: 'caught', label: 'Caught' },
  L: { how: 'lbw', label: 'LBW' },
  R: { how: 'runOut', label: 'Run out' },
  S: { how: 'stumped', label: 'Stumped' },
  H: { how: 'hitWicket', label: 'Hit wicket' },
  O: { how: 'obstructing', label: 'Obstructing the field' },
  T: { how: 'hitTwice', label: 'Hit the ball twice' },
}

/** What is being waited for before a ball can be logged, or during one. */
export function asking(entry: CricketEntry, { need }: Pick<CricketState, 'need'>) {
  if (entry.step !== 'idle') return entry.step
  return need ?? 'ball'
}

export function pressCricket(entry: CricketEntry, key: string, ctx: CricketContext): CricketResult {
  const { state, newId } = ctx
  const k = key.toUpperCase()
  const team = k === 'F' ? 'home' : k === 'J' ? 'away' : undefined
  const stay = (message?: string): CricketResult => ({
    entry,
    log: [],
    ...(message && { message }),
  })
  const next = (change: Partial<CricketEntry>): CricketResult => ({
    entry: { ...entry, digits: '', ...change },
    log: [],
  })
  const log = (body: CricketBody): CricketResult => ({ entry: ready, log: [{ id: newId(), body }] })
  const ball = (runs: number, wicket?: Wicket): CricketResult => {
    const { delivery, off, run } = entry
    const boundary = !run && !wicket && (runs === 4 || (runs === 6 && !off && delivery !== 'wide'))
    return log({
      type: 'ball',
      runs,
      ...(delivery && { delivery }),
      ...(off && { off }),
      ...(boundary && { boundary }),
      ...(wicket && { wicket }),
    } satisfies Omit<Ball, 'id' | 'matchId' | 'seq' | 'at'>)
  }

  if (k === 'ESCAPE') return { entry: ready, log: [] }
  const step = asking(entry, state)

  // A shirt number, for whoever comes in, bowls or takes a catch.
  if (step === 'batter' || step === 'bowler' || step === 'fielder') {
    if (/^\d$/.test(k)) return entry.digits.length < 2 ? next({ digits: entry.digits + k }) : stay()
    if (k === 'BACKSPACE') return next({ digits: entry.digits.slice(0, -1) })
    if (k === 'ENTER') {
      const player = parseShirt(entry.digits)
      if (step === 'fielder') {
        if (entry.digits && player === null) return stay('That isn’t a shirt number')
        return ball(entry.runs ?? 0, {
          ...entry.wicket!,
          ...(player !== null && { fielder: player }),
        })
      }
      return player === null ? stay('Type a shirt number, then Enter') : log({ type: step, player })
    }
    if (step === 'fielder') return stay()
  }
  if (k === 'H' && step !== 'how')
    return { entry, log: [{ id: newId(), body: { type: 'highlight' } }] }

  if (step === 'penalty') return team ? log({ type: 'penalty', team }) : stay()
  if (step === 'how') {
    const how = hows[k]?.how
    if (!how) return stay()
    const wicket = { how }
    if (how === 'caught' || how === 'stumped') return next({ step: 'fielder', wicket })
    if (how === 'runOut' || how === 'obstructing') return next({ step: 'who', wicket })
    return ball(0, wicket)
  }
  if (step === 'who') {
    if (k !== '1' && k !== '2') return stay()
    const other = state.current!.ends[1]
    return next({
      step: 'ran',
      wicket: { ...entry.wicket!, ...(k === '2' && other !== null && { out: other }) },
    })
  }
  if (step === 'ran') {
    if (!/^[0-6]$/.test(k) && k !== 'ENTER') return stay()
    const runs = Number(/\d/.exec(k)?.[0] ?? 0)
    return entry.wicket!.how === 'runOut'
      ? next({ step: 'fielder', runs })
      : ball(runs, entry.wicket)
  }

  if (k === 'P') return next({ ...ready, step: 'penalty' })
  if (state.finished) return stay('The match is over. Undo to carry on.')
  if (step === 'innings') return team ? log({ type: 'innings', team }) : stay('Who bats: F or J')
  if (step === 'batter') return stay('Choose the batter first')
  if (k === 'S' && state.current!.ends[1] !== null)
    return {
      entry,
      log: [{ id: newId(), body: { type: 'facing', player: state.current!.ends[1] } }],
    }
  if (step === 'bowler') return stay('Choose the bowler first')

  if (k === 'C') return next({ ...ready, step: 'bowler' })
  if (k === 'O') return next({ step: 'how' })
  if (k === 'W')
    return next({ delivery: entry.delivery === 'wide' ? undefined : 'wide', off: undefined })
  if (k === 'N') return next({ delivery: entry.delivery === 'noBall' ? undefined : 'noBall' })
  if (k === 'R') return next({ run: !entry.run })
  if (k === 'B' || k === 'L') {
    // Runs off a wide are all wides, whatever they came off.
    if (entry.delivery === 'wide') return stay('Runs off a wide all count as wides')
    const off = k === 'B' ? 'bye' : 'legBye'
    return next({ off: entry.off === off ? undefined : off })
  }
  if (/^[0-6]$/.test(k)) {
    if (k === '0' && entry.off && !entry.delivery) return stay('How many?')
    return ball(Number(k))
  }
  if (k === '.') return ball(0)
  // A wide or no-ball with nothing run.
  if (k === 'ENTER' && entry.delivery) return ball(0)
  return stay()
}

/** Takes back the newest entry that stands, or what has been typed but not logged. */
export function undoCricket(
  entry: CricketEntry,
  { events, newId }: CricketContext,
): CricketResult & { undone?: string } {
  const { step, digits, delivery, off, run } = entry
  if (step !== 'idle' || digits || delivery || off || run) return { entry: ready, log: [] }
  const { facts } = standingBalls(events)
  const target = facts.toSorted((a, b) => a.seq - b.seq).at(-1)
  if (!target) return { entry: ready, log: [], message: 'Nothing to undo' }
  return {
    entry: ready,
    log: [{ id: newId(), body: { type: 'void', target: target.id } }],
    undone: target.id,
  }
}

export function restoreCricket({ events, state, newId }: CricketContext, id: string): Draft[] {
  const target = voidOf(events, state.voided, id)
  return target ? [{ id: newId(), body: { type: 'void', target: target.id } }] : []
}
