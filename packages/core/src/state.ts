import { applyCorrections, type Issue } from './corrections.ts'
import {
  opponent,
  type EventOf,
  type FactEvent,
  type MatchEvent,
  type PerTeam,
  type Team,
} from './events.ts'
import { settingsOf, shirt, sportOf, type MatchSetup } from './match.ts'
import { cardKinds, type Card, type CardKind, type Sport } from './sports.ts'

export interface ClockState {
  period: string | null
  /** False before kick-off, between periods and after full time. */
  open: boolean
  running: boolean
  /** Reading at `since` if running, otherwise the current reading. */
  readingMs: number
  since: string | null
}

export interface Suspension {
  eventId: string
  team: Team
  player?: number
  /** Playing time, not clock reading, so a sin bin carries over half-time correctly. */
  fromPlayedMs: number
  /** null means sent off. */
  untilPlayedMs: number | null
}

export interface TimelineEntry {
  event: EventOf<'score' | 'card' | 'foul' | 'sub'>
  /** Score straight after this entry. */
  score: PerTeam<number>
  /** How many goals are in it, for sports that write scores as goals and points. */
  goals: PerTeam<number>
  /** Sent off because of an earlier card, so it counts as a red. */
  secondCard?: boolean
  /** This foul put the player out of the game. */
  fouledOut?: boolean
  /** How many fouls the player has after this one. */
  fouls?: number
}

export interface FoulCount {
  /** In the current period, or the coming one during a break. Overtime carries on from the last. */
  team: number
  /** By shirt number. */
  players: Record<number, number>
  /** Players who can take no further part. */
  out: number[]
}

export interface MatchState {
  clock: ClockState
  score: PerTeam<number>
  goals: PerTeam<number>
  stats: { id: string; label: string; values: PerTeam<number>; unit?: '%' }[]
  /** Only the cards this sport has. */
  cards: PerTeam<Partial<Record<CardKind, number>>>
  /** Possession time banked so far, and who holds the ball now. */
  possession: { bankedMs: PerTeam<number>; team: Team | null; sinceMs: number }
  shootout: PerTeam<{ scored: number; taken: number }> | null
  onPitch: PerTeam<number[]>
  /** null for sports that don't count fouls. */
  fouls: PerTeam<FoulCount> | null
  suspensions: Suspension[]
  timeline: TimelineEntry[]
  highlights: EventOf<'highlight'>[]
  finished: boolean
  /** null while in play. */
  winner: Team | 'draw' | null
  /** Actual length of each period that has started, including added time. */
  periodLengths: Record<string, number>
  voided: Set<string>
  /** Things worth the operator's attention. They never stop an entry from counting. */
  warnings: Issue[]
}

const both = <T>(make: (t: Team) => T): PerTeam<T> => ({ home: make('home'), away: make('away') })

/** Rebuilds the whole match from its log. Pure, and indifferent to the order events arrive in. */
export function deriveMatch(setup: MatchSetup, events: readonly MatchEvent[]): MatchState {
  const sport = sportOf(setup)
  const { facts, voided, issues } = applyCorrections(sport, events)
  const state: MatchState = {
    clock: { period: null, open: false, running: false, readingMs: 0, since: null },
    score: both(() => 0),
    goals: both(() => 0),
    stats: [],
    cards: both(() => Object.fromEntries(shownCards(sport).map(([k]) => [k, 0]))),
    possession: { bankedMs: both(() => 0), team: null, sinceMs: 0 },
    shootout: null,
    onPitch: both((t) => [...setup.teams[t].starters]),
    fouls: sport.fouls ? both(() => ({ team: 0, players: {}, out: [] })) : null,
    suspensions: [],
    timeline: [],
    highlights: [],
    finished: false,
    winner: null,
    periodLengths: {},
    voided,
    warnings: issues,
  }
  const breaks = runClock(sport, facts, state)
  tellStory(setup, sport, facts, state, breaks)

  if (state.finished) {
    const { home, away } = state.score
    const s = state.shootout
    const margin = home - away || (s ? s.home.scored - s.away.scored : 0)
    state.winner = margin > 0 ? 'home' : margin < 0 ? 'away' : 'draw'
  }
  return state
}

/**
 * Clock, periods and possession follow the order things were pressed. Returns the entries made
 * during a break.
 */
function runClock(sport: Sport, facts: FactEvent[], state: MatchState) {
  const { clock, possession } = state
  const breaks = new Set<string>()
  const bank = (uptoMs: number) => {
    if (possession.team)
      possession.bankedMs[possession.team] += Math.max(0, uptoMs - possession.sinceMs)
    possession.sinceMs = uptoMs
  }
  for (const e of facts) {
    const period = sport.periods.find((p) => p.id === e.period)
    if (!clock.open && clock.period === e.period && e.clockMs >= clock.readingMs) breaks.add(e.id)
    if (period)
      state.periodLengths[period.id] = Math.max(
        state.periodLengths[period.id] ?? 0,
        e.clockMs - period.startMs,
      )
    switch (e.type) {
      case 'period':
        if (e.action === 'start') {
          clock.period = e.period
          clock.open = true
          clock.running = !period?.shootout
          clock.readingMs = e.clockMs
          clock.since = clock.running ? e.at : null
          if (period?.shootout) state.shootout ??= both(() => ({ scored: 0, taken: 0 }))
        } else {
          stop(clock, e.clockMs)
          clock.open = false
          bank(e.clockMs)
        }
        // Nobody has the ball until the operator says so.
        possession.team = null
        possession.sinceMs = e.clockMs
        break
      case 'clock':
        if (e.action === 'stop') stop(clock, e.clockMs)
        else Object.assign(clock, { running: true, readingMs: e.clockMs, since: e.at })
        break
      case 'clockSet':
        bank(e.clockMs)
        possession.sinceMs = e.toMs
        clock.readingMs = e.toMs
        if (clock.running) clock.since = e.at
        if (period) state.periodLengths[period.id] = Math.max(0, e.toMs - period.startMs)
        break
      case 'possession':
        bank(e.clockMs)
        possession.team = e.team
        break
      case 'fullTime':
        stop(clock, e.clockMs)
        clock.open = false
        bank(e.clockMs)
        possession.team = null
        state.finished = true
        break
    }
  }
  return breaks
}

function stop(clock: ClockState, readingMs: number) {
  Object.assign(clock, { running: false, readingMs, since: null })
}

/** Everything else follows match time, so an entry added late lands where it happened. */
function tellStory(
  setup: MatchSetup,
  sport: Sport,
  facts: FactEvent[],
  state: MatchState,
  breaks: Set<string>,
) {
  const { maxSubs, sinBinMs, foulLimit } = settingsOf(setup)
  const periodIndex = (id: string | null) => sport.periods.findIndex((p) => p.id === id)
  const story = facts.toSorted(
    (a, b) =>
      periodIndex(a.period) - periodIndex(b.period) || a.clockMs - b.clockMs || a.seq - b.seq,
  )
  const counts = new Map<string, PerTeam<number>>()
  const count = (what: string, t: Team) => {
    if (!counts.has(what))
      counts.set(
        what,
        both(() => 0),
      )
    counts.get(what)![t]++
  }
  const subs = both(() => 0)
  const warn = (e: FactEvent, code: string, message: string) =>
    state.warnings.push({ eventId: e.id, code, message })
  const label = (t: Team, n: number) => `${setup.teams[t].shortName} ${shirt(n)}`

  /** Overtime counts as part of the last quarter for team fouls. */
  const lastNormal = sport.periods.filter((p) => !p.extra && !p.shootout).length - 1
  const foulPeriod = (e: Pick<FactEvent, 'id' | 'period'>) =>
    Math.min(lastNormal, periodIndex(e.period) + (breaks.has(e.id) ? 1 : 0))
  const { clock } = state
  const foulsNow = Math.min(lastNormal, periodIndex(clock.period) + (clock.open ? 0 : 1))
  const serious = new Map<string, number>()

  const checkPlaying = (e: FactEvent, t: Team, n: number | undefined) => {
    if (n === undefined) return
    if (!setup.teams[t].squad.some((p) => p.number === n))
      warn(e, 'not-in-squad', `${label(t, n)} is not in the squad`)
    else if (!state.onPitch[t].includes(n))
      warn(e, 'not-on-pitch', `${label(t, n)} is not on the ${sport.area ?? 'pitch'}`)
    else if (
      activeSuspensions(state, playedMs(sport, state, e.period, e.clockMs)).some(
        (s) => s.team === t && s.player === n,
      )
    )
      warn(e, 'suspended', `${label(t, n)} is sent off or suspended`)
    else if (state.fouls?.[t].out.includes(n))
      warn(e, 'out', `${label(t, n)} is out of the game on fouls`)
  }

  for (const e of story) {
    const entry = (extra?: Partial<TimelineEntry>) =>
      state.timeline.push({
        event: e as TimelineEntry['event'],
        score: { ...state.score },
        goals: { ...state.goals },
        ...extra,
      })
    switch (e.type) {
      case 'score': {
        const kind = sport.scores[e.kind]
        if (!kind) {
          warn(e, 'unknown-kind', `Unknown score "${e.kind}"`)
          break
        }
        checkPlaying(e, e.team, e.player)
        const credited = kind.creditsOpponent ? opponent(e.team) : e.team
        state.score[credited] += kind.points
        if (kind.points === sport.goalPoints) state.goals[credited]++
        count(e.kind, e.team)
        if (kind.follows) {
          const first = sport.scores[kind.follows[0]!]!.label.toLowerCase()
          const before = kind.follows.reduce((n, k) => n + (counts.get(k)?.[e.team] ?? 0), 0)
          if (counts.get(e.kind)![e.team] > before)
            warn(e, 'nothing-to-follow', `${kind.label} without a ${first} to go with it`)
        }
        entry()
        break
      }
      case 'card': {
        checkPlaying(e, e.team, e.player)
        const card = sport.cards[e.kind]
        if (!card) {
          warn(e, 'unknown-kind', `Unknown card "${e.kind}"`)
          break
        }
        const earlier =
          e.player !== undefined &&
          state.timeline.some(
            ({ event: p }) =>
              p.type === 'card' &&
              card.sendsOffAfter?.includes(p.kind) &&
              p.team === e.team &&
              p.player === e.player,
          )
        if (sport.cardsMustRise && e.player !== undefined) {
          const rank = (kind: CardKind) => cardKinds.indexOf(sport.cards[kind]?.countsAs ?? kind)
          const highest = state.timeline
            .flatMap(({ event: p }) =>
              p.type === 'card' && p.team === e.team && p.player === e.player ? [p.kind] : [],
            )
            .sort((a, b) => rank(b) - rank(a))[0]
          if (highest && rank(e.kind) <= rank(highest)) {
            const had = sport.cards[sport.cards[highest]!.countsAs ?? highest]!.label.toLowerCase()
            warn(
              e,
              'card-not-higher',
              `${label(e.team, e.player)} already has a ${had}, so this should be a higher one`,
            )
          }
        }
        const sentOff = card.off === 'match' || earlier
        const shown = sentOff ? 'red' : (card.countsAs ?? e.kind)
        state.cards[e.team][shown] = (state.cards[e.team][shown] ?? 0) + 1
        const offMs = card.off === 'bin' ? sinBinMs : card.off
        if (sentOff || typeof offMs === 'number') {
          const from = playedMs(sport, state, e.period, e.clockMs)
          state.suspensions.push({
            eventId: e.id,
            team: e.team,
            player: e.player,
            fromPlayedMs: from,
            untilPlayedMs: sentOff ? null : from + (offMs as number),
          })
        }
        entry(earlier ? { secondCard: true } : {})
        break
      }
      case 'foul': {
        const kind = sport.fouls?.kinds[e.kind]
        const side = state.fouls?.[e.team]
        if (!kind || !side) break
        checkPlaying(e, e.team, e.player)
        count(e.kind, e.team)
        if (!kind.bench && foulPeriod(e) === foulsNow) side.team++
        let fouledOut = false
        if (e.player !== undefined && !kind.bench) {
          const n = (side.players[e.player] = (side.players[e.player] ?? 0) + 1)
          const key = `${e.team} ${e.player}`
          if (kind.serious) serious.set(key, (serious.get(key) ?? 0) + 1)
          fouledOut =
            !side.out.includes(e.player) &&
            (kind.out || n >= (foulLimit ?? Infinity) || (serious.get(key) ?? 0) >= 2)
          if (fouledOut) side.out.push(e.player)
        }
        entry({
          ...(fouledOut && { fouledOut }),
          ...(e.player !== undefined && !kind.bench && { fouls: side.players[e.player] }),
        })
        break
      }
      case 'sub': {
        // Someone who has fouled out has to go off, so that is no surprise.
        if (!state.fouls?.[e.team].out.includes(e.off)) checkPlaying(e, e.team, e.off)
        if (state.fouls?.[e.team].out.includes(e.on))
          warn(e, 'out', `${label(e.team, e.on)} is out of the game on fouls`)
        if (!setup.teams[e.team].squad.some((p) => p.number === e.on))
          warn(e, 'not-in-squad', `${label(e.team, e.on)} is not in the squad`)
        else if (state.onPitch[e.team].includes(e.on))
          warn(e, 'already-on', `${label(e.team, e.on)} is already on the ${sport.area ?? 'pitch'}`)
        const extra = sport.periods.find((p) => p.id === e.period)?.extra
        const allowed = maxSubs === null ? Infinity : maxSubs + (extra ? (sport.extraSubs ?? 0) : 0)
        if (++subs[e.team] > allowed)
          warn(e, 'too-many-subs', `${setup.teams[e.team].shortName} have used all ${allowed} subs`)
        state.onPitch[e.team] = state.onPitch[e.team]
          .filter((n) => n !== e.off && n !== e.on)
          .concat(e.on)
        entry()
        break
      }
      case 'tally':
        count(e.stat, e.team)
        for (const { periods, most } of sport.tallies[e.stat]?.limits ?? []) {
          if (!periods.includes(e.period!)) continue
          const used = story.filter(
            (x) =>
              x.type === 'tally' &&
              x.stat === e.stat &&
              x.team === e.team &&
              periods.includes(x.period!) &&
              story.indexOf(x) <= story.indexOf(e),
          ).length
          if (used > most)
            warn(
              e,
              'too-many',
              `${setup.teams[e.team].shortName} have had more than ${most} here: ${sport.tallies[e.stat]!.label.toLowerCase()}`,
            )
        }
        break
      case 'shootout': {
        state.shootout ??= both(() => ({ scored: 0, taken: 0 }))
        state.shootout[e.team].taken++
        if (e.scored) state.shootout[e.team].scored++
        break
      }
      case 'highlight':
        state.highlights.push(e)
        break
    }
  }
  const total = (t: Team, kinds: string[]) =>
    kinds.reduce((n, what) => n + (counts.get(what)?.[t] ?? 0), 0)
  state.stats = sport.stats.map(({ id, label, counts: made, misses }) => {
    if (!misses) return { id, label, values: both((t) => total(t, made)) }
    // With no misses at all, they weren't being logged, and 100% would be wrong.
    const logged = total('home', misses) + total('away', misses) > 0
    const percent = (t: Team) => {
      const all = total(t, [...made, ...misses])
      return logged && all ? Math.round((100 * total(t, made)) / all) : 0
    }
    return { id, label, values: both(percent), unit: '%' as const }
  })
}

/** Playing time so far at a clock reading, counting the added time of earlier periods. */
export function playedMs(
  sport: Sport,
  state: Pick<MatchState, 'periodLengths'>,
  period: string | null,
  clockMs: number,
): number {
  const index = sport.periods.findIndex((p) => p.id === period)
  if (index < 0) return 0
  const before = sport.periods
    .slice(0, index)
    .reduce((sum, p) => sum + (state.periodLengths[p.id] ?? 0), 0)
  return before + Math.max(0, clockMs - sport.periods[index]!.startMs)
}

/** The match clock at a moment in real time. */
export function readClock(clock: ClockState, now: Date): number {
  if (!clock.running || !clock.since) return clock.readingMs
  return clock.readingMs + Math.max(0, now.getTime() - Date.parse(clock.since))
}

/** Who is off the pitch at a point in playing time. */
export const activeSuspensions = (
  state: Pick<MatchState, 'suspensions'>,
  played: number,
): Suspension[] =>
  state.suspensions
    .filter(
      (s) => s.fromPlayedMs <= played && (s.untilPlayedMs === null || played < s.untilPlayedMs),
    )
    // A further card takes over from one still being served, so only the longer is left.
    .filter(
      (s, _, all) =>
        s.player === undefined ||
        !all.some(
          (o) => o !== s && o.team === s.team && o.player === s.player && outlasts(all, o, s),
        ),
    )
const outlasts = (all: Suspension[], a: Suspension, b: Suspension) => {
  const [x, y] = [a.untilPlayedMs ?? Infinity, b.untilPlayedMs ?? Infinity]
  return x > y || (x === y && all.indexOf(a) < all.indexOf(b))
}

/** Players a side has on the pitch, allowing for red cards and the sin bin. */
export function playerCount(sport: Sport, state: MatchState, team: Team, played: number): number {
  const missing = new Set(
    activeSuspensions(state, played)
      .filter((s) => s.team === team)
      .map((s) => s.player ?? s.eventId),
  )
  return sport.playersPerSide - missing.size
}

/** Possession as whole percentages adding to 100, or null before anyone has had the ball. */
export function possessionShare(state: MatchState, clockMs?: number): PerTeam<number> | null {
  const { bankedMs, team, sinceMs } = state.possession
  const ms = { ...bankedMs }
  if (team && clockMs !== undefined) ms[team] += Math.max(0, clockMs - sinceMs)
  const total = ms.home + ms.away
  if (total === 0) return null
  const home = Math.round((ms.home / total) * 100)
  return { home, away: 100 - home }
}

/** Cards that look different, so leaving out ones that only differ in length. */
const shownCards = (sport: Sport) =>
  (Object.entries(sport.cards) as [CardKind, Card][]).filter(([, c]) => !c.countsAs)

/** Cards shown to each side, one row for each kind the sport has. */
export const cardRows = (sport: Sport, state: Pick<MatchState, 'cards'>) =>
  shownCards(sport).map(([kind, card]) => {
    return {
      id: kind,
      label: card.plural,
      values: { home: state.cards.home[kind] ?? 0, away: state.cards.away[kind] ?? 0 },
    }
  })
