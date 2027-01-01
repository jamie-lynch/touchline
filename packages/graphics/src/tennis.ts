import {
  describeTennis,
  lengthText,
  opponent,
  setsWon,
  type CaptionCue,
  type FullCue,
  type Team,
  type TennisSetup,
  type TennisState,
} from '@touchline/core'
import type { CaptionContent, FullContent, TimelineRow } from './content.ts'

export interface TennisMatch {
  setup: TennisSetup
  state: TennisState
}

/** One side on the small scoreboard. */
export interface RallyRow {
  name: string
  colour: string
  serving: boolean
  /** Games in each set, with the tie-break points small beside them. */
  sets: { games: string; tiebreak?: string; won: boolean }[]
  /** Empty once the match is over. */
  points: string
}
export interface RallyBug {
  kind: 'rally'
  rows: Record<Team, RallyRow>
  note: string
}

const teams: Team[] = ['home', 'away']
const both = <T>(make: (t: Team) => T): Record<Team, T> => ({
  home: make('home'),
  away: make('away'),
})

/** Break point, or 2 set points. */
export function chanceText({ chance }: Pick<TennisState, 'chance'>): string {
  if (!chance) return ''
  const what = `${chance.kind} point`
  return chance.count > 1 ? `${chance.count} ${what}s` : `${what[0]!.toUpperCase()}${what.slice(1)}`
}

const setsOf = ({ score, finished, end }: TennisState, t: Team): RallyRow['sets'] => [
  ...score.sets.map((s) => ({
    games: String(s.short ? s.tiebreak![t] : s.games[t]),
    won: s.winner === t,
    // Only the side that lost it shows its points, as on television.
    ...(s.tiebreak && !s.short && s.winner !== t && { tiebreak: String(s.tiebreak[t]) }),
  })),
  ...(!finished || end ? [{ games: String(score.games[t]), won: false }] : []),
]

export function tennisBug({ setup, state }: TennisMatch): RallyBug {
  return {
    kind: 'rally',
    rows: both((t) => ({
      name: setup.teams[t].name,
      colour: setup.teams[t].colour,
      serving: state.started && !state.finished && state.server.team === t,
      sets: setsOf(state, t),
      points: state.finished || !state.started ? '' : state.points[t],
    })),
    note: state.finished
      ? 'Final'
      : state.tiebreak && !state.chance
        ? 'Tie-break'
        : chanceText(state),
  }
}

export function tennisCaption(
  { setup, state }: TennisMatch,
  cue: CaptionCue,
): CaptionContent | null {
  if (cue.type === 'name') return { kind: 'name', title: cue.name, detail: cue.role }
  if (state.end?.id === cue.eventId)
    return {
      kind: 'event',
      colour: setup.teams[state.end.team].colour,
      title: setup.teams[state.end.team].name,
      detail: describeTennis(setup, state.end).slice(setup.teams[state.end.team].name.length + 1),
    }
  const entry = state.entries.find((e) => e.event.id === cue.eventId)
  if (!entry?.gain || entry.gain === 'game') return null
  const { winner: t, gain, set, after, before } = entry
  const { name, colour } = setup.teams[t]
  const other = opponent(t)
  const last = after.sets.length > before.sets.length ? after.sets.at(-1)! : undefined
  const won = setsWon(after.sets)
  const games = last?.short ? last.tiebreak! : (last?.games ?? after.games)
  return {
    kind: 'event',
    colour,
    title: name,
    detail:
      gain === 'match'
        ? 'Wins the match'
        : gain === 'set'
          ? `Wins set ${set}, ${games[t]}–${games[other]}`
          : `Breaks serve in set ${set}`,
    result: gain === 'break' ? `${games[t]}–${games[other]}` : `${won[t]}–${won[other]} in sets`,
  }
}

export function tennisFull({ setup, state }: TennisMatch, cue: FullCue): FullContent {
  const won = setsWon(state.score.sets)
  const sides = both((t) => ({
    name: setup.teams[t].name,
    shortName: setup.teams[t].name,
    colour: setup.teams[t].colour,
    score: String(won[t]),
  }))
  const phase = state.finished ? 'Final' : `Set ${state.score.sets.length + 1}`
  if (cue.type === 'stats')
    return {
      kind: 'stats',
      phase,
      teams: sides,
      rows: state.stats
        .filter((s) => s.values.home + s.values.away > 0)
        .map(({ label, values, text }) => ({
          label,
          home: text?.home ?? String(values.home),
          away: text?.away ?? String(values.away),
          share: values.home / (values.home + values.away),
        })),
    }
  if (cue.type === 'timeline')
    return {
      kind: 'timeline',
      phase,
      teams: sides,
      rows: turningPoints({ setup, state }),
      pens: '',
    }
  return {
    kind: 'sets',
    phase,
    length: state.lengthMs >= 60_000 ? lengthText(state.lengthMs) : '',
    rows: both((t) => ({
      name: setup.teams[t].name,
      colour: setup.teams[t].colour,
      players: setup.teams[t].players,
      won: state.winner === t,
      sets: setsOf(state, t),
    })),
  }
}

/** More than this can't be read, so the breaks make way for the sets. */
const MOST_ROWS = 24
function turningPoints({ setup, state }: TennisMatch): TimelineRow[] {
  const rows = state.entries.flatMap((e): (TimelineRow & { set: boolean })[] => {
    if (!e.gain || e.gain === 'game') return []
    const done = e.gain !== 'break' ? e.after.sets.at(-1)! : undefined
    const games = done?.short ? done.tiebreak! : (done?.games ?? e.after.games)
    return [
      {
        id: e.event.id,
        team: e.winner,
        minute: `Set ${e.set}`,
        text: done ? `Won by ${setup.teams[e.winner].name}` : 'Broke serve',
        score: teams.map((t) => games[t]).join('–'),
        set: done !== undefined,
      },
    ]
  })
  return (rows.length > MOST_ROWS ? rows.filter((r) => r.set) : rows).map(
    ({ set: _, ...row }) => row,
  )
}
