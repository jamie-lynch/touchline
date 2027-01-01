import {
  deciding,
  fenceStats,
  ordinal,
  percentText,
  placeText,
  resultEntry,
  rideResult,
  secondsText,
  type CaptionCue,
  type FieldSetup,
  type FieldState,
  type FullCue,
} from '@touchline/core'
import type { CaptionContent, FullContent } from './content.ts'

export interface FieldMatch {
  setup: FieldSetup
  state: FieldState
  clockMs: number
}

/** Whoever is in the arena, or the leader between rides. */
export interface RideBug {
  kind: 'ride'
  colour: string
  number: string
  name: string
  /** Penalties or the percentage so far. */
  score: string
  clock: string
  notes: string[]
}
/** A list of pairs, or of fences or judges. */
export interface TableFull {
  kind: 'table'
  title: string
  phase: string
  colour: string
  heads: string[]
  rows: { mark: string; name: string; detail: string; values: string[] }[]
  empty: string
}

/** Tenths while it runs, because hundredths can't be read. */
const running = (ms: number) => (Math.floor(ms / 100) / 10).toFixed(1)

export function fieldBug({ setup, state, clockMs }: FieldMatch): RideBug {
  const { current: r, placings } = state
  const leader = placings.find((p) => p.rank !== null)
  const best =
    leader &&
    `${leader.equal ? 'Joint lead' : leader.entrant.rider} ${rideResult(deciding(leader))}`
  if (!r)
    return {
      kind: 'ride',
      colour: setup.colour,
      number: '',
      name: setup.name,
      score: '',
      clock: '',
      notes: best ? [`${state.finished ? 'Won by' : 'Leading:'} ${best}`] : [],
    }
  return {
    kind: 'ride',
    colour: setup.colour,
    number: String(r.entrant.number),
    name: r.entrant.rider,
    score: r.test
      ? r.test.percent === null
        ? ''
        : percentText(r.test.percent)
      : String(r.jump!.total),
    clock: r.startedAt === null ? '' : running(clockMs),
    notes: [r.entrant.horse, ...(best ? [`To beat: ${best}`] : [])],
  }
}

export function fieldCaption({ setup, state }: FieldMatch, cue: CaptionCue): CaptionContent | null {
  if (cue.type === 'name') return { kind: 'name', title: cue.name, detail: cue.role }
  const r = state.rides.find((r) => r.facts.some((f) => f.id === cue.eventId))
  const fact = r?.facts.find((f) => f.id === cue.eventId)
  if (!r || !fact) return null
  const shared = {
    kind: 'event' as const,
    colour: setup.colour,
    number: r.entrant.number,
    title: r.entrant.rider,
  }
  if (fact.type === 'enter')
    return {
      ...shared,
      detail: [r.entrant.horse, ...(r.round === 2 ? ['jump-off'] : [])].join(', '),
    }
  if (resultEntry(r)?.id !== fact.id) return null
  const place = state.placings.find((p) => p.entrant === r.entrant)
  return {
    ...shared,
    detail:
      place?.rank && r.status === 'done'
        ? `${r.entrant.horse}, ${state.finished ? '' : 'now '}${place.equal ? 'equal ' : ''}${ordinal(place.rank)}`
        : r.entrant.horse,
    result: rideResult(r),
  }
}

/** More rows than this can't be read. */
const MOST_ROWS = 10

export function fieldFull({ setup, state }: FieldMatch, cue: FullCue): FullContent {
  const shared = { kind: 'table' as const, colour: setup.colour }
  const phase = state.finished ? 'Final' : state.round === 2 ? 'Jump-off' : ''
  if (cue.type === 'startlist')
    return {
      ...shared,
      title: 'Next to ride',
      phase: state.round === 2 ? 'Jump-off' : setup.name,
      heads: [],
      rows: state.waiting.slice(0, MOST_ROWS).map((e) => ({
        mark: String(e.number),
        name: e.rider,
        detail: e.horse,
        values: [],
      })),
      empty: 'Everyone has ridden',
    }
  if (cue.type === 'stats' && setup.sport === 'jumping') {
    const all = fenceStats(setup, state)
    const worst = all
      .toSorted((a, b) => b.down + b.refused - a.down - a.refused)
      .slice(0, MOST_ROWS)
    return {
      ...shared,
      title: 'Faults at each fence',
      phase: setup.name,
      heads: ['Faults', 'Refusals'],
      rows: all
        .filter((f) => worst.includes(f))
        .map((f) => ({
          mark: f.fence,
          name: 'Fence',
          detail: '',
          values: [String(f.down), String(f.refused)],
        })),
      empty: 'No faults yet',
    }
  }
  if (cue.type === 'stats' && setup.sport === 'dressage') {
    // The pair being judged now, or the one that leads once nobody is.
    const r = state.current ?? state.placings[0]?.ride
    const marks = r?.test?.judges ?? []
    return {
      ...shared,
      title: r ? r.entrant.rider : setup.name,
      phase: r ? r.entrant.horse : '',
      heads: ['Score'],
      rows: marks.flatMap((p, j) =>
        p === null
          ? []
          : [{ mark: setup.judges[j]!, name: 'Judge', detail: '', values: [percentText(p)] }],
      ),
      empty: 'No marks yet',
    }
  }
  const second = state.rides.some((r) => r.round === 2)
  return {
    ...shared,
    title: setup.name,
    phase,
    heads:
      setup.sport === 'dressage'
        ? ['Score']
        : second
          ? ['First round', 'Jump-off']
          : ['Penalties', 'Time'],
    rows: state.placings
      .filter((p) => p.rank !== null)
      .slice(0, MOST_ROWS)
      .map((p) => ({
        mark: placeText(p).replace('Equal ', '='),
        name: p.entrant.rider,
        detail: p.entrant.horse,
        values: p.ride.test
          ? [rideResult(p.ride)]
          : second
            ? [String(p.ride.jump!.total), p.jumpOff ? rideResult(p.jumpOff) : '']
            : [String(p.ride.jump!.total), secondsText(p.ride.jump!.timeMs!)],
      })),
    empty: 'Nobody has finished yet',
  }
}
