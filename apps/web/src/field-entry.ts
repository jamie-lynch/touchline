import {
  courseOf,
  describeField,
  ordinal,
  outReasons,
  secondsText,
  voidOf,
  type FaultKind,
  type FieldBody,
  type FieldEvent,
  type FieldSetup,
  type FieldState,
  type OutReason,
  type Ride,
} from '@touchline/core'
import type { Draft } from './client.ts'

/** Where the operator is. */
export interface FieldEntry {
  step: 'idle' | 'time' | 'out'
  /** A fence or an official time being typed. */
  typed: string
  /** The finish whose time is being put right, if it is already logged. */
  last?: string
  /** One mark for each judge so far. */
  marks: (number | null)[]
  /** The movement they are for, when it isn't the next one. */
  movement?: number
}
export const atRest: FieldEntry = { step: 'idle', typed: '', marks: [] }

export interface FieldContext {
  setup: FieldSetup
  state: FieldState
  events: readonly FieldEvent[]
  now: Date
  newId: () => string
}
export interface FieldResult {
  entry: FieldEntry
  log: Draft[]
  message?: string
}

export const faultKeys: Record<string, FaultKind> = { D: 'down', R: 'refusal', W: 'water' }
export const outKeys: Record<string, OutReason> = {
  E: 'eliminated',
  F: 'fall',
  R: 'retired',
  W: 'withdrawn',
}

/** The ride that entries go to. Marks often arrive after the final salute, so it can be over. */
export const rideNow = ({ current, rides }: FieldState): Ride | undefined => current ?? rides.at(-1)
/** The first movement that has no marks. */
export function nextMovement(ride: Ride | undefined): number | undefined {
  const next = ride?.test?.rows.findIndex((r) => r === null) ?? -1
  return next < 0 ? undefined : next
}

/** Calls in a pair: the next one in order unless someone else is chosen. */
export function callIn(ctx: FieldContext, number = ctx.state.waiting[0]?.number): FieldResult {
  const { state, setup, newId } = ctx
  const { current } = state
  if (current)
    return {
      entry: atRest,
      log: [],
      message: `${current.entrant.rider} has no result yet. Finish with F, or X if they can’t go on.`,
    }
  const next = setup.entrants.find((e) => e.number === number)
  if (!next) return { entry: atRest, log: [], message: 'Everyone has ridden' }
  const body: FieldBody = { type: 'enter', entrant: next.number, round: state.round }
  return { entry: atRest, log: [{ id: newId(), body }] }
}

export function pressField(entry: FieldEntry, key: string, ctx: FieldContext): FieldResult {
  const { setup, state, newId, now } = ctx
  const k = key.length === 1 ? key.toUpperCase() : key
  const stay = (message?: string): FieldResult => ({ entry, log: [], ...(message && { message }) })
  const move = (change: Partial<FieldEntry>): FieldResult => ({
    entry: { ...entry, ...change },
    log: [],
  })

  if (k === 'Escape') return { entry: atRest, log: [] }
  if (entry.step === 'time') {
    if (/^[\d.]$/.test(k)) return move({ typed: entry.typed + k })
    if (k === 'Backspace') return move({ typed: entry.typed.slice(0, -1) })
    if (k === 'Enter') return officialTime(entry, ctx)
    // The time was right, so this key starts something else.
    if (!entry.last) return stay('Type the official time, then Enter')
    return pressField(atRest, key, ctx)
  }
  if (k === 'H') return { entry, log: [{ id: newId(), body: { type: 'highlight' } }] }
  if (k === 'N' && entry.step === 'idle') return callIn(ctx)

  const ride = rideNow(state)
  if (!ride) return k.length === 1 ? stay('Press N when the first pair comes in') : stay()
  const on = { entrant: ride.entrant.number, round: ride.round }
  const log = (body: FieldBody, message?: string, next = atRest): FieldResult => ({
    entry: next,
    log: [{ id: newId(), body }],
    ...(message && { message }),
  })
  const over = () => stay(`${ride.entrant.rider}’s ride is over. Press N for the next pair.`)

  if (entry.step === 'out') {
    const reason = outKeys[k]
    return reason ? log({ type: 'out', reason, ...on }, outReasons[reason]) : stay()
  }
  if (k === 'X') return ride.status === 'riding' ? move({ step: 'out', typed: '' }) : over()

  if (setup.sport === 'jumping') {
    if (/^[\dABC]$/.test(k))
      return ride.status === 'riding' ? move({ typed: entry.typed + k }) : over()
    if (k === 'Backspace') return move({ typed: entry.typed.slice(0, -1) })
    const kind = faultKeys[k]
    if (!kind && k !== 'G' && k !== 'F') return stay()
    if (ride.status !== 'riding') return over()
    if (kind) {
      const { fences } = courseOf(setup, ride.round)
      const fence = entry.typed
      if (fence && !fences.includes(fence)) return stay(`There is no fence ${fence}`)
      return log(
        { type: 'fault', kind, ...(fence && { fence }), ...on },
        fence ? undefined : 'Logged without a fence. Open it in the log to add one.',
      )
    }
    if (k === 'G')
      return ride.startedAt === null
        ? log({ type: 'go', ...on })
        : stay('The clock is already running')
    // Without the start there is nothing to measure from, so the time has to be typed.
    if (ride.startedAt === null) return move({ step: 'time', typed: '' })
    const timeMs = Math.max(1000, Math.floor((now.getTime() - ride.startedAt) / 10) * 10)
    const id = newId()
    return {
      entry: { ...atRest, step: 'time', last: id },
      log: [{ id, body: { type: 'finish', timeMs, ...on } }],
    }
  }

  // Dressage
  const count = setup.judges.length
  const movement = entry.movement ?? nextMovement(ride)
  if (/^[\dT-]$/.test(k)) {
    if (movement === undefined)
      return stay('Every movement has marks. Open one in the log to change it.')
    if (entry.marks.length === count) return stay('Press Enter to log these marks')
    return move({ marks: [...entry.marks, k === '-' ? null : k === 'T' ? 10 : Number(k)] })
  }
  if (k === '.') {
    const last = entry.marks.at(-1)
    if (last === undefined || last === null || last === 10 || last % 1) return stay()
    return move({ marks: [...entry.marks.slice(0, -1), last + 0.5] })
  }
  if (k === 'Backspace') return move({ marks: entry.marks.slice(0, -1) })
  if (k === 'Enter') {
    if (entry.marks.length === 0) return stay()
    const left = count - entry.marks.length
    if (left) return stay(`${left} more to come. Press - for a judge who gave no mark.`)
    return log({ type: 'marks', movement: movement!, marks: entry.marks, ...on })
  }
  if (k === 'E' || k === 'F') {
    if (ride.status !== 'riding') return over()
    if (k === 'F') return log({ type: 'finish', ...on })
    return log({ type: 'error', ...on }, `${ordinal(ride.test!.errors + 1)} error`, entry)
  }
  return stay()
}

function officialTime(entry: FieldEntry, { state, newId }: FieldContext): FieldResult {
  const ride = rideNow(state)!
  if (!entry.typed && entry.last) return { entry: atRest, log: [] }
  const seconds = /^\d{1,4}(\.\d{1,2})?$/.test(entry.typed) ? Number(entry.typed) : 0
  if (seconds < 1 || seconds > 1200)
    return { entry, log: [], message: 'Type the time in seconds, like 68.42' }
  const timeMs = Math.round(seconds * 1000)
  const body: FieldBody = entry.last
    ? { type: 'amend', target: entry.last, changes: { timeMs } }
    : { type: 'finish', timeMs, entrant: ride.entrant.number, round: ride.round }
  return {
    entry: atRest,
    log: [{ id: newId(), body }],
    message: `Official time for ${ride.entrant.rider}: ${secondsText(timeMs)}`,
  }
}

/** Takes back what is being typed, or the newest entry that stands. */
export function undoField(
  entry: FieldEntry,
  { setup, state, newId }: FieldContext,
): FieldResult & { undone?: string } {
  if (entry.typed || entry.marks.length || entry.step === 'out') return { entry: atRest, log: [] }
  const target = state.facts.toSorted((a, b) => a.seq - b.seq).at(-1)
  if (!target) return { entry: atRest, log: [], message: 'Nothing to undo' }
  return {
    entry: atRest,
    log: [{ id: newId(), body: { type: 'void', target: target.id } }],
    message: `Undone: ${describeField(setup, target)}`,
    undone: target.id,
  }
}

export function restoreField(
  { events, state, newId }: Pick<FieldContext, 'events' | 'state' | 'newId'>,
  id: string,
): Draft[] {
  const target = voidOf(events, state.voided, id)
  return target ? [{ id: newId(), body: { type: 'void', target: target.id } }] : []
}
