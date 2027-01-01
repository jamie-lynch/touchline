import {
  activeSuspensions,
  cardRows,
  formatClock,
  formatMinute,
  opponent,
  playedMs,
  playerCount,
  resultText,
  scorers,
  secondCardName,
  periodScores,
  scoringRuns,
  shirt,
  showClock,
  sideScore,
  possessionShare,
  sportOf,
  type CaptionCue,
  type CardKind,
  type Derived,
  type Sport,
  type FullCue,
  type MatchSetup,
  type MatchState,
  type Standing,
  type Team,
  type TeamSheet,
} from '@touchline/core'
import { cricketBug, cricketCaption, cricketFull, type InningsBug } from './cricket.ts'
import { fieldBug, fieldCaption, fieldFull, type RideBug, type TableFull } from './field.ts'
import { tennisBug, tennisCaption, tennisFull, type RallyBug, type RallyRow } from './tennis.ts'

/** A contest at one moment. clockMs is the match clock, for the ones that have one. */
export type Match = Derived & { clockMs: number }
interface TimedMatch {
  setup: MatchSetup
  state: MatchState
  clockMs: number
}

export type BugContent = ClockBug | RallyBug | RideBug | InningsBug
export function bugContent(m: Match): BugContent {
  if (m.shape === 'field') return fieldBug(m)
  if (m.shape === 'cricket') return cricketBug(m)
  return m.shape === 'tennis' ? tennisBug(m) : timedBug(m)
}
/** null if there is nothing to show, because the entry has been voided or never existed. */
export function captionContent(m: Match, cue: CaptionCue): CaptionContent | null {
  if (m.shape === 'field') return fieldCaption(m, cue)
  if (m.shape === 'cricket') return cricketCaption(m, cue)
  return m.shape === 'tennis' ? tennisCaption(m, cue) : timedCaption(m, cue)
}
export function fullContent(m: Match, cue: FullCue): FullContent {
  if (m.shape === 'field') return fieldFull(m, cue)
  if (m.shape === 'cricket') return cricketFull(m, cue)
  return m.shape === 'tennis' ? tennisFull(m, cue) : timedFull(m, cue)
}

export interface ClockBug {
  kind: 'clock'
  teams: Record<Team, { shortName: string; colour: string; score: string; note: string }>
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
      card?: CardKind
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
  card?: CardKind
}

type Side = Pick<TeamSheet, 'name' | 'shortName' | 'colour'>
export type FullContent =
  | TableFull
  | {
      kind: 'score'
      phase: string
      teams: Record<Team, Side & { score: string; scorers: { label: string; names: string }[] }>
      pens: string
    }
  | {
      kind: 'stats'
      phase: string
      teams: Record<Team, Side & { score: string }>
      rows: { label: string; home: string; away: string; share: number }[]
    }
  | {
      kind: 'timeline'
      phase: string
      teams: Record<Team, Side & { score: string }>
      rows: TimelineRow[]
      pens: string
    }
  | {
      kind: 'sets'
      phase: string
      /** How long it has gone on. */
      length: string
      rows: Record<Team, Omit<RallyRow, 'serving' | 'points'> & { players: string[]; won: boolean }>
    }
  | {
      kind: 'lineup'
      team: Side
      starters: { number: number; name: string }[]
      bench: { number: number; name: string }[]
    }

/** Short text for where the match is: 1st, HT, 2nd, FT and so on. Empty before kick-off. */
export function phase({ setup, state }: Pick<TimedMatch, 'setup' | 'state'>): string {
  const period = sportOf(setup).periods.find((p) => p.id === state.clock.period)
  if (!period) return ''
  // Golden point can finish in either half of extra time.
  if (state.finished && !period.shootout)
    return period.extra ? (sportOf(setup).extraShort ?? 'AET') : 'FT'
  return state.clock.open ? period.short : period.breakShort
}

const pens = ({ shootout }: MatchState) =>
  shootout ? `${shootout.home.scored}–${shootout.away.scored}` : ''

const shootoutLine = (setup: MatchSetup, state: MatchState) =>
  state.shootout ? `${sportOf(setup).periods.find((p) => p.shootout)!.label} ${pens(state)}` : ''

export function timedBug({ setup, state, clockMs }: TimedMatch): ClockBug {
  const sport = sportOf(setup)
  const limit = sport.fouls?.teamLimit ?? 0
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
      score: sideScore(sport, state, t),
      note: state.fouls
        ? open && state.fouls[t].team > 0
          ? `Fouls ${state.fouls[t].team}${state.fouls[t].team >= limit ? `, bonus to ${setup.teams[opponent(t)].shortName}` : ''}`
          : ''
        : missing > 0
          ? `${sport.playersPerSide - missing} players${timer}`
          : '',
    }
  }
  const end = period ? period.startMs + period.lengthMs : 0
  const split = sport.separateAddedTime && clockMs > end
  const ticking = open && period && !period.shootout
  return {
    kind: 'clock',
    teams: { home: side('home'), away: side('away') },
    clock: ticking ? showClock(sport, id, split ? end : clockMs) : '',
    added: ticking && split ? `+${formatClock(clockMs - end)}` : '',
    phase: phase({ setup, state }),
    pens: pens(state),
  }
}

function timedCaption({ setup, state }: TimedMatch, cue: CaptionCue): CaptionContent | null {
  if (cue.type === 'name') return { kind: 'name', title: cue.name, detail: cue.role }
  const entry = state.timeline.find((t) => t.event.id === cue.eventId)
  if (!entry) return null
  const { event, secondCard } = entry
  const sport = sportOf(setup)
  const team = setup.teams[event.team]
  const name = (n: number) => team.squad.find((p) => p.number === n)?.name ?? `Number ${shirt(n)}`
  if (event.type === 'sub')
    return {
      kind: 'sub',
      colour: team.colour,
      team: team.name,
      on: `${shirt(event.on)} ${name(event.on)}`,
      off: `${shirt(event.off)} ${name(event.off)}`,
    }
  const known = event.player !== undefined
  const what =
    event.type === 'score'
      ? sport.scores[event.kind]!.label
      : event.type === 'foul'
        ? `${sport.fouls!.kinds[event.kind].label}${entry.fouledOut ? ', out of the game' : ''}`
        : secondCard
          ? `${sentence(secondCardName(sport).replace(' card', ''))}, sent off`
          : sport.cards[event.kind]!.label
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
      ? { card: secondCard ? ('red' as const) : colourOf(sport, event.kind) }
      : event.type === 'foul'
        ? entry.fouls
          ? { result: `${entry.fouls} ${entry.fouls === 1 ? 'foul' : 'fouls'}` }
          : {}
        : { result: standing(setup, entry) }),
  }
}

function timedFull(match: TimedMatch, cue: FullCue): FullContent {
  const { setup, state } = match
  const sport = sportOf(setup)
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
    // These belong to other kinds of sport. Here they mean the score.
    case 'startlist':
    case 'batting':
    case 'bowling':
    case 'score':
      return {
        kind: 'score',
        phase: phase(match),
        teams: {
          home: {
            ...side(home),
            score: sideScore(sport, state, 'home'),
            scorers: scorers(setup, state, 'home'),
          },
          away: {
            ...side(away),
            score: sideScore(sport, state, 'away'),
            scorers: scorers(setup, state, 'away'),
          },
        },
        pens: shootoutLine(setup, state),
      }
    case 'timeline':
      return {
        kind: 'timeline',
        phase: phase(match),
        teams: {
          home: { ...side(home), score: sideScore(sport, state, 'home') },
          away: { ...side(away), score: sideScore(sport, state, 'away') },
        },
        rows: timelineRows(match),
        pens: shootoutLine(setup, state),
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
          home: { ...side(home), score: sideScore(sport, state, 'home') },
          away: { ...side(away), score: sideScore(sport, state, 'away') },
        },
        rows: [
          ...(share ? [row('Possession', share.home, share.away, '%')] : []),
          // Nothing recorded for either side usually means it wasn't being logged.
          ...[...state.stats, ...cardRows(sport, state)]
            .filter((s) => s.values.home + s.values.away > 0)
            .map((s) =>
              row(s.label, s.values.home, s.values.away, 'unit' in s ? s.unit : undefined),
            ),
        ],
      }
    }
  }
}

/** The card held up, whatever length the suspension is. */
const colourOf = (sport: Sport, kind: CardKind) => sport.cards[kind]?.countsAs ?? kind
const sentence = (text: string) => text[0]!.toUpperCase() + text.slice(1)
/** HAR 7–3 NOR, or HAR 1-12 NOR 0-13. */
function standing(setup: MatchSetup, entry: Standing): string {
  const sport = sportOf(setup)
  const { home, away } = setup.teams
  if (!sport.goalPoints) return `${home.shortName} ${resultText(sport, entry)} ${away.shortName}`
  return `${home.shortName} ${sideScore(sport, entry, 'home')} ${away.shortName} ${sideScore(sport, entry, 'away')}`
}

/** More than this can't be read, so cards make way for scores. */
const MOST_ROWS = 24
/** Points in Gaelic games go sooner, to keep the goals large. */
const MOST_WITH_POINTS = 14

function timelineRows({ setup, state }: TimedMatch): TimelineRow[] {
  const sport = sportOf(setup)
  if (sport.highScoring) return gameFlow(setup, state)
  const rows: TimelineRow[] = []
  /** Points scored in a row by one side, shown together. */
  const runs = new Map<TimelineRow, number>()
  for (const entry of state.timeline) {
    const { event, secondCard } = entry
    if (event.type === 'sub' || event.type === 'foul') continue
    const result = resultText(sport, entry)
    const minute = formatMinute(sport, event.period, event.clockMs)
    const kind = event.type === 'score' ? sport.scores[event.kind]! : undefined
    if (kind?.follows) {
      // A conversion shows as the score after its try, not as a row of its own.
      const first = rows.findLast((r) => r.score)
      if (first?.team === event.team) {
        first.score = result
        continue
      }
    }
    const last = rows.at(-1)
    const run = last && runs.get(last)
    if (kind?.minor && run && last.team === event.team) {
      runs.set(last, run + kind.points)
      Object.assign(last, { text: `${run + kind.points} points`, minute, score: result })
      continue
    }
    const { squad } = setup.teams[event.team]
    const who =
      event.player === undefined
        ? ''
        : (squad.find((p) => p.number === event.player)?.name ?? `Number ${shirt(event.player)}`)
    const card =
      event.type === 'card' ? (secondCard ? 'red' : colourOf(sport, event.kind)) : undefined
    const row: TimelineRow = {
      id: event.id,
      team: kind?.creditsOpponent ? opponent(event.team) : event.team,
      minute,
      text: [kind?.label, who].filter(Boolean).join(', ') || sport.cards[card!]!.label,
      ...(card ? { card } : { score: result }),
    }
    rows.push(row)
    if (kind?.minor) runs.set(row, kind.points)
  }
  const main = rows.length > MOST_WITH_POINTS ? rows.filter((r) => !runs.has(r)) : rows
  return main.length > MOST_ROWS ? main.filter((r) => r.score) : main
}

/** A game with dozens of scores, as its long runs, players out on fouls, and each period's score. */
function gameFlow(setup: MatchSetup, state: MatchState): TimelineRow[] {
  const sport = sportOf(setup)
  const order = (period: string | null) => sport.periods.findIndex((p) => p.id === period)
  const rows: { period: number; at: number; row: TimelineRow }[] = []
  for (const { team, points, last } of scoringRuns(setup, state)) {
    const { id, period, clockMs } = last.event
    const minute = formatMinute(sport, period, clockMs)
    const row = { id, team, minute, text: `${points} in a row`, score: resultText(sport, last) }
    rows.push({ period: order(period), at: clockMs, row })
  }
  for (const { event: e, fouledOut } of state.timeline)
    if (fouledOut && e.type === 'foul') {
      const { squad } = setup.teams[e.team]
      const who = squad.find((p) => p.number === e.player)?.name ?? `Number ${shirt(e.player!)}`
      const minute = formatMinute(sport, e.period, e.clockMs)
      const row = { id: e.id, team: e.team, minute, text: `${who} out on fouls` }
      rows.push({ period: order(e.period), at: e.clockMs, row })
    }
  for (const { period: p, score } of periodScores(setup, state)) {
    const going = state.clock.open && state.clock.period === p.id
    if (going) continue
    const team = score.away > score.home ? 'away' : 'home'
    const row = {
      id: p.id,
      team: team as Team,
      minute: p.short,
      text: score.home === score.away ? 'Shared' : `Won by ${setup.teams[team].name}`,
      score: `${score.home}–${score.away}`,
    }
    rows.push({ period: order(p.id), at: Infinity, row })
  }
  // A period's score follows everything in it.
  return rows.sort((a, b) => a.period - b.period || a.at - b.at).map((r) => r.row)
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
