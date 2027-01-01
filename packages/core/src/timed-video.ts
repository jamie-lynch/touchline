import { applyCorrections } from './corrections.ts'
import { describeEvent } from './describe.ts'
import type { FactEvent, MatchEvent, PerTeam } from './events.ts'
import { formatMinute, resultText, showClock } from './format.ts'
import { shirt, sportOf, type MatchSetup } from './match.ts'
import type { ClipSource } from './shape.ts'
import type { Sport } from './sports.ts'
import { deriveMatch } from './state.ts'

/** A stretch of the match clock running, and the real time at which it started. */
interface Run {
  period: string | null
  fromMs: number
  toMs: number
  at: number
}

function clockRuns(facts: readonly FactEvent[]): Run[] {
  const runs: Run[] = []
  let open: Run | undefined
  const stop = (e: FactEvent) => {
    if (open) open.toMs = e.clockMs
    open = undefined
  }
  const start = (e: FactEvent, fromMs: number) => {
    open = { period: e.period, fromMs, toMs: Infinity, at: Date.parse(e.at) }
    runs.push(open)
  }
  for (const e of facts) {
    if (e.type === 'period' || e.type === 'clock') {
      stop(e)
      if (e.action === 'start') start(e, e.clockMs)
    } else if (e.type === 'fullTime') stop(e)
    else if (e.type === 'clockSet' && open) {
      stop(e)
      start(e, e.toMs)
    }
  }
  return runs
}

/**
 * The real time at which the clock showed a reading. While the clock is stopped one reading
 * covers a range of times, so the end nearest to `near` is used.
 */
function timeOfReading(
  runs: readonly Run[],
  period: string | null,
  clockMs: number,
  near?: number,
): number | undefined {
  const found = runs
    .filter((r) => r.period === period)
    .map((r) => ({
      time: r.at + clockMs - r.fromMs,
      // Correcting the clock forwards leaves readings it never showed.
      outside: Math.max(0, r.fromMs - clockMs, clockMs - r.toMs),
    }))
  const least = Math.min(...found.map((f) => f.outside))
  return found
    .filter((f) => f.outside === least)
    .map((f) => f.time)
    .sort((a, b) => (near === undefined ? a - b : Math.abs(a - near) - Math.abs(b - near)))[0]
}

/** Real time of a clock reading, for an entry that was missed and is being added afterwards. */
export function realTimeAt(
  setup: MatchSetup,
  events: readonly MatchEvent[],
  period: string,
  clockMs: number,
): Date | undefined {
  const { facts } = applyCorrections(sportOf(setup), events)
  const time = timeOfReading(clockRuns(facts), period, clockMs)
  return time === undefined ? undefined : new Date(time)
}

const clipTypes = ['score', 'card', 'foul', 'sub', 'shootout', 'highlight'] as const
/** Kinds of entry that can have a clip. Substitutions and fouls start switched off. */
export const canClip = (e: FactEvent): boolean => (clipTypes as readonly string[]).includes(e.type)

export const timedColumns = [
  'Minute',
  'Clock',
  'Period',
  'Team',
  'Action',
  'Number',
  'Player',
  'Home score',
  'Away score',
] as const
type Cells = Record<(typeof timedColumns)[number], string | number>

function cells(setup: MatchSetup, sport: Sport, e: FactEvent, score?: PerTeam<number>): Cells {
  const side = 'team' in e && e.team ? setup.teams[e.team] : undefined
  const named = (n: number) => side?.squad.find((p) => p.number === n)?.name ?? ''
  const number = e.type === 'sub' ? e.on : 'player' in e ? e.player : undefined
  return {
    Minute: e.period ? formatMinute(sport, e.period, e.clockMs) : '',
    Clock: e.period ? showClock(sport, e.period, e.clockMs) : '',
    Period: sport.periods.find((p) => p.id === e.period)?.label ?? '',
    Team: side?.name ?? '',
    Action:
      e.type === 'sub'
        ? 'Substitution'
        : e.type === 'highlight'
          ? 'Highlight'
          : e.type === 'shootout'
            ? `Shoot-out, ${e.scored ? 'scored' : 'missed'}`
            : // Without a player, the description is only the action.
              describeEvent(setup, { ...e, player: undefined } as FactEvent),
    Number: number === undefined ? '' : shirt(number),
    Player: number === undefined ? '' : named(number),
    'Home score': score?.home ?? '',
    'Away score': score?.away ?? '',
  }
}

/** Every entry that stands, with the real time it happened. */
export function timedClips(setup: MatchSetup, events: readonly MatchEvent[]): ClipSource[] {
  const sport = sportOf(setup)
  const { facts } = applyCorrections(sport, events)
  const usual = (e: FactEvent) =>
    e.type === 'score' ? !sport.scores[e.kind]?.noClip : e.type !== 'sub' && e.type !== 'foul'
  const runs = clockRuns(facts)
  const logged = new Map(events.map((e) => [e.id, e]))
  /** When the entry was pressed, unless its match time has been corrected since. */
  const realTime = (e: MatchEvent): number => {
    const pressed = Date.parse(e.at)
    const first = logged.get(e.id) as FactEvent
    if (first.clockMs === e.clockMs && first.period === e.period) return pressed
    return timeOfReading(runs, e.period, e.clockMs, pressed) ?? pressed
  }
  const standings = new Map(deriveMatch(setup, events).timeline.map((t) => [t.event.id, t]))
  return facts.map((e) => {
    const standing = standings.get(e.id)
    const side = 'team' in e && e.team ? setup.teams[e.team] : undefined
    const named = (n: number) => side?.squad.find((p) => p.number === n)?.name ?? ''
    return {
      event: e,
      time: realTime(e),
      use: canClip(e) ? usual(e) : null,
      when: e.period ? formatMinute(sport, e.period, e.clockMs) : '',
      what: describeEvent(setup, e),
      result: standing ? resultText(sport, standing) : '',
      colour: side?.colour,
      score: standing?.score ?? null,
      cells: cells(setup, sport, e, standing?.score),
      ...(e.type === 'sub' && { note: `On for ${shirt(e.off)} ${named(e.off)}`.trim() }),
    }
  })
}
