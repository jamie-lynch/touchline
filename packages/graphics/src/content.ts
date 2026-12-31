import {
  activeSuspensions,
  formatClock,
  formatMinute,
  opponent,
  playedMs,
  playerCount,
  possessionShare,
  sportOf,
  type CaptionCue,
  type FullCue,
  type MatchSetup,
  type MatchState,
  type Team,
  type TeamSheet,
} from '@touchline/core'

export interface Match {
  setup: MatchSetup
  state: MatchState
  /** Match clock reading now. */
  clockMs: number
}

export interface BugContent {
  teams: Record<Team, { shortName: string; colour: string; score: number; note: string }>
  clock: string
  added: string
  phase: string
  pens: string
}

export type CaptionContent =
  | {
      kind: 'event'
      colour: string
      number?: number
      title: string
      detail: string
      card?: 'yellow' | 'red'
      result?: string
    }
  | { kind: 'sub'; colour: string; team: string; on: string; off: string }
  | { kind: 'name'; title: string; detail: string }

/** A score or card. An own goal is on the side of the team it counted for. */
export interface TimelineRow {
  id: string
  team: Team
  minute: string
  text: string
  /** Score after it, for scores. */
  score?: string
  card?: 'yellow' | 'red'
}

type Side = Pick<TeamSheet, 'name' | 'shortName' | 'colour'>
export type FullContent =
  | {
      kind: 'score'
      phase: string
      teams: Record<Team, Side & { score: number; scorers: { label: string; names: string }[] }>
      pens: string
    }
  | {
      kind: 'stats'
      phase: string
      teams: Record<Team, Side & { score: number }>
      rows: { label: string; home: string; away: string; share: number }[]
    }
  | {
      kind: 'timeline'
      phase: string
      teams: Record<Team, Side & { score: number }>
      rows: TimelineRow[]
      pens: string
    }
  | {
      kind: 'lineup'
      team: Side
      starters: { number: number; name: string }[]
      bench: { number: number; name: string }[]
    }

/** Short text for where the match is: 1st, HT, 2nd, FT and so on. Empty before kick-off. */
export function phase({ setup, state }: Pick<Match, 'setup' | 'state'>): string {
  const period = sportOf(setup).periods.find((p) => p.id === state.clock.period)
  if (!period) return ''
  if (state.finished && !period.shootout && period.breakShort !== 'AET') return 'FT'
  return state.clock.open ? period.short : period.breakShort
}

const pens = ({ shootout }: MatchState) =>
  shootout ? `${shootout.home.scored}–${shootout.away.scored}` : ''

export function bugContent({ setup, state, clockMs }: Match): BugContent {
  const sport = sportOf(setup)
  const { open, period: id } = state.clock
  const period = sport.periods.find((p) => p.id === id)
  const played = playedMs(sport, state, id, clockMs)
  const side = (t: Team) => {
    const missing = sport.playersPerSide - playerCount(sport, state, t, played)
    const back = activeSuspensions(state, played)
      .filter((s) => s.team === t && s.untilPlayedMs !== null)
      .map((s) => s.untilPlayedMs! - played)
      .sort((a, b) => a - b)[0]
    // Only counts down while the match is going on.
    const timer = back === undefined || state.finished ? '' : ` ${formatClock(back + 999)}`
    return {
      shortName: setup.teams[t].shortName,
      colour: setup.teams[t].colour,
      score: state.score[t],
      note: missing > 0 ? `${sport.playersPerSide - missing} players${timer}` : '',
    }
  }
  const end = period ? period.startMs + period.lengthMs : 0
  const split = sport.separateAddedTime && clockMs > end
  const ticking = open && period && !period.shootout
  return {
    teams: { home: side('home'), away: side('away') },
    clock: ticking ? formatClock(split ? end : clockMs) : '',
    added: ticking && split ? `+${formatClock(clockMs - end)}` : '',
    phase: phase({ setup, state }),
    pens: pens(state),
  }
}

/** null if the entry has been voided or never existed, so there is nothing to show. */
export function captionContent({ setup, state }: Match, cue: CaptionCue): CaptionContent | null {
  if (cue.type === 'name') return { kind: 'name', title: cue.name, detail: cue.role }
  const entry = state.timeline.find((t) => t.event.id === cue.eventId)
  if (!entry) return null
  const { event, score, secondYellow } = entry
  const sport = sportOf(setup)
  const team = setup.teams[event.team]
  const name = (n: number) => team.squad.find((p) => p.number === n)?.name ?? `Number ${n}`
  if (event.type === 'sub')
    return {
      kind: 'sub',
      colour: team.colour,
      team: team.name,
      on: `${event.on} ${name(event.on)}`,
      off: `${event.off} ${name(event.off)}`,
    }
  const known = event.player !== undefined
  const what =
    event.type === 'score'
      ? sport.scores[event.kind]!.label
      : secondYellow
        ? 'Second yellow, sent off'
        : event.kind === 'red'
          ? 'Red card'
          : 'Yellow card'
  const minute = formatMinute(sport, event.period, event.clockMs)
  const listed = team.squad.some((p) => p.number === event.player)
  return {
    kind: 'event',
    colour: team.colour,
    // An unlisted player's number is already in their title.
    number: listed ? event.player : undefined,
    title: known ? name(event.player!) : team.name,
    detail: known ? `${what}, ${team.name} ${minute}` : `${what} ${minute}`,
    ...(event.type === 'card'
      ? { card: event.kind === 'red' || secondYellow ? ('red' as const) : ('yellow' as const) }
      : {
          result: `${setup.teams.home.shortName} ${score.home}–${score.away} ${setup.teams.away.shortName}`,
        }),
  }
}

export function fullContent(match: Match, cue: FullCue): FullContent {
  const { setup, state } = match
  const { home, away } = setup.teams
  const side = ({ name, shortName, colour }: TeamSheet): Side => ({ name, shortName, colour })
  switch (cue.type) {
    case 'lineup': {
      const sheet = setup.teams[cue.team]
      const starters = sheet.starters.map((n) => sheet.squad.find((p) => p.number === n)!)
      return {
        kind: 'lineup',
        team: side(sheet),
        starters,
        bench: sheet.squad.filter((p) => !sheet.starters.includes(p.number)),
      }
    }
    case 'score':
      return {
        kind: 'score',
        phase: phase(match),
        teams: {
          home: { ...side(home), score: state.score.home, scorers: scorers(match, 'home') },
          away: { ...side(away), score: state.score.away, scorers: scorers(match, 'away') },
        },
        pens: pens(state),
      }
    case 'timeline':
      return {
        kind: 'timeline',
        phase: phase(match),
        teams: {
          home: { ...side(home), score: state.score.home },
          away: { ...side(away), score: state.score.away },
        },
        rows: timelineRows(match),
        pens: pens(state),
      }
    case 'stats': {
      const share = possessionShare(state, state.clock.running ? match.clockMs : undefined)
      const row = (label: string, h: number, a: number, unit = '') => ({
        label,
        home: `${h}${unit}`,
        away: `${a}${unit}`,
        share: h + a ? h / (h + a) : 0.5,
      })
      return {
        kind: 'stats',
        phase: phase(match),
        teams: {
          home: { ...side(home), score: state.score.home },
          away: { ...side(away), score: state.score.away },
        },
        rows: [
          ...(share ? [row('Possession', share.home, share.away, '%')] : []),
          // Nothing recorded for either side usually means it wasn't being logged.
          ...state.stats
            .filter((s) => s.values.home + s.values.away > 0)
            .map((s) => row(s.label, s.values.home, s.values.away)),
          ...(['yellow', 'red'] as const)
            .filter((c) => state.cards.home[c] + state.cards.away[c] > 0)
            .map((c) =>
              row(
                c === 'yellow' ? 'Yellow cards' : 'Red cards',
                state.cards.home[c],
                state.cards.away[c],
              ),
            ),
        ],
      }
    }
  }
}

/** More than this can't be read, so cards make way for scores. */
const MOST_ROWS = 24

function timelineRows({ setup, state }: Match): TimelineRow[] {
  const sport = sportOf(setup)
  const rows: TimelineRow[] = []
  for (const { event, score, secondYellow } of state.timeline) {
    if (event.type === 'sub') continue
    const result = `${score.home}–${score.away}`
    if (event.type === 'score' && sport.scores[event.kind]!.follows) {
      // A conversion shows as the score after its try, not as a row of its own.
      const first = rows.findLast((r) => r.score)
      if (first?.team === event.team) {
        first.score = result
        continue
      }
    }
    const card = event.type === 'card' && (event.kind === 'red' || secondYellow ? 'red' : 'yellow')
    const what = event.type === 'score' ? sport.scores[event.kind]!.label : ''
    const { squad } = setup.teams[event.team]
    const who =
      event.player === undefined
        ? ''
        : (squad.find((p) => p.number === event.player)?.name ?? `Number ${event.player}`)
    rows.push({
      id: event.id,
      team:
        event.type === 'score' && sport.scores[event.kind]!.creditsOpponent
          ? opponent(event.team)
          : event.team,
      minute: formatMinute(sport, event.period, event.clockMs),
      text: [what, who].filter(Boolean).join(', ') || (card === 'red' ? 'Red card' : 'Yellow card'),
      ...(card ? { card } : { score: result }),
    })
  }
  return rows.length > MOST_ROWS ? rows.filter((r) => r.score) : rows
}

/** Scores that counted for a team, grouped by kind: "Tries: Reid 10', 79'". */
function scorers({ setup, state }: Match, team: Team): { label: string; names: string }[] {
  const sport = sportOf(setup)
  return Object.entries(sport.scores).flatMap(([id, kind]) => {
    const by = kind.creditsOpponent ? opponent(team) : team
    const minutes = new Map<string, string[]>()
    for (const { event } of state.timeline) {
      if (event.type !== 'score' || event.kind !== id || event.team !== by) continue
      const name =
        event.player === undefined
          ? ''
          : (setup.teams[by].squad.find((p) => p.number === event.player)?.name ??
            `Number ${event.player}`)
      minutes.set(name, [
        ...(minutes.get(name) ?? []),
        formatMinute(sport, event.period, event.clockMs),
      ])
    }
    if (minutes.size === 0) return []
    const total = [...minutes.values()].flat().length
    return [
      {
        label: total === 1 ? kind.label : kind.plural,
        names: [...minutes].map(([n, m]) => `${n} ${m.join(', ')}`.trim()).join(', '),
      },
    ]
  })
}

/** Black or white, whichever reads better on a team's colour. */
export function textOn(colour: string): '#ffffff' | '#0b1420' {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(colour.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const light = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.0565 ? '#ffffff' : '#0b1420'
}
