import { z } from 'zod'
import { inOrder, settle, type Issue } from './corrections.ts'
import { opponent, type BodyOf, type PerTeam, type Team } from './events.ts'
import { zodMessages } from './messages.ts'
import type { ClipSource, Shape } from './shape.ts'
import {
  setText,
  tennisExtras,
  tennisFacts,
  tennisHeadline,
  tennisKnown,
  tennisStory,
} from './tennis-report.ts'

const both = <T>(make: (t: Team) => T): PerTeam<T> => ({ home: make('home'), away: make('away') })
const sides: Team[] = ['home', 'away']

/* Setting up */

const side = z.strictObject({
  /** As it goes on screen: Vale, or Vale / Ito. */
  name: z.string().trim().min(1, 'Enter a name for the screen').max(40),
  colour: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #b3122b'),
  players: z
    .array(z.string().trim().min(1).max(60))
    .min(1, 'Enter a player')
    .max(2, 'Enter one player, or two for doubles'),
})

/** How the last set is settled: as the others, or by a longer or a single tie-break. */
export const finalSets = {
  tiebreak: 'Tie-break to 7 at 6–6',
  tiebreak10: 'Tie-break to 10 at 6–6',
  advantage: 'Play on until two games clear',
  match7: 'A tie-break to 7 instead of a set',
  match10: 'A tie-break to 10 instead of a set',
} as const

const rules = z.strictObject({
  bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]),
  finalSet: z.enum(Object.keys(finalSets) as (keyof typeof finalSets)[]),
  /** At deuce, the next point wins the game. */
  noAd: z.boolean(),
})
export type TennisRules = z.infer<typeof rules>

export const newTennisSchema = z
  .strictObject({
    sport: z.literal('tennis'),
    teams: z.strictObject({ home: side, away: side }),
    settings: rules.partial().optional(),
  })
  .superRefine(({ teams: { home, away } }, ctx) => {
    if (home.players.length !== away.players.length)
      ctx.addIssue({
        code: 'custom',
        path: ['teams'],
        message: 'Enter one player on each side, or two for doubles',
      })
  })
export type NewTennis = z.infer<typeof newTennisSchema>
export type TennisSetup = NewTennis & { id: string }

export const isTennis = (setup: { sport: string }): setup is TennisSetup => setup.sport === 'tennis'
export const usualRules: TennisRules = { bestOf: 3, finalSet: 'tiebreak', noAd: false }
export const rulesOf = (setup: Pick<TennisSetup, 'settings'>): TennisRules => ({
  ...usualRules,
  ...setup.settings,
})

/* The log */

/** How a point was won. For an error, the other side made it. */
export const pointWays = {
  ace: 'Ace',
  doubleFault: 'Double fault',
  winner: 'Winner',
  forced: 'Forced error',
  unforced: 'Unforced error',
} as const
export type PointWay = keyof typeof pointWays
export const penalties = {
  warning: 'Warning',
  point: 'Point penalty',
  game: 'Game penalty',
} as const
export type Penalty = keyof typeof penalties
export const endings = { retired: 'retired', defaulted: 'was defaulted' } as const

const team = z.enum(['home', 'away'])
const player = z.union([z.literal(1), z.literal(2)])
const how = z.enum(Object.keys(pointWays) as PointWay[])
const kind = z.enum(Object.keys(penalties) as Penalty[])
const reason = z.enum(Object.keys(endings) as (keyof typeof endings)[])
/** There is no match clock, so entries have only an order and a real time. */
const stamp = {
  id: z.string().min(1),
  matchId: z.string().min(1),
  seq: z.int().nonnegative(),
  at: z.iso.datetime(),
}

export const tennisEventSchema = z.discriminatedUnion('type', [
  /** The player who serves first. */
  z.strictObject({ ...stamp, type: z.literal('start'), team, player: player.optional() }),
  /** Doubles partners choose again who serves first in each set. */
  z.strictObject({ ...stamp, type: z.literal('order'), team, player }),
  z.strictObject({
    ...stamp,
    type: z.literal('point'),
    /** Who won it. Games, sets and the server are all worked out from this. */
    team,
    how: how.optional(),
    /** 2 if the first serve was a fault. */
    serve: z.literal(2).optional(),
    /** For a point that was missed: the entry it came straight after. */
    after: z.string().min(1).optional(),
  }),
  /** team is the side being penalised. */
  z.strictObject({ ...stamp, type: z.literal('penalty'), team, kind }),
  /** team is the side that can't go on. */
  z.strictObject({ ...stamp, type: z.literal('end'), team, reason }),
  z.strictObject({ ...stamp, type: z.literal('highlight'), note: z.string().optional() }),
  z.strictObject({
    ...stamp,
    type: z.literal('amend'),
    target: z.string().min(1),
    /** null removes something that was entered by mistake. */
    changes: z
      .strictObject({
        team,
        player,
        how: how.nullable(),
        serve: z.literal(2).nullable(),
        kind,
        reason,
        note: z.string(),
      })
      .partial(),
  }),
  z.strictObject({ ...stamp, type: z.literal('void'), target: z.string().min(1) }),
])
export type TennisEvent = z.infer<typeof tennisEventSchema>
export type TennisFact = Exclude<TennisEvent, { type: 'amend' | 'void' }>
/** What happened, before it is stamped with when. */
export type TennisBody = BodyOf<TennisEvent>
export type TennisOf<T extends TennisEvent['type']> = Extract<TennisEvent, { type: T }>

/* Scoring */

export interface SetScore {
  games: PerTeam<number>
  /** Points in the tie-break, if it had one. */
  tiebreak?: PerTeam<number>
  /** The tie-break was the whole set. */
  short?: boolean
  winner: Team
}
export interface TennisScore {
  /** Finished sets. */
  sets: SetScore[]
  games: PerTeam<number>
  points: PerTeam<number>
  /** Who served the first game of this set. */
  first: Team
  winner: Team | null
}

const lead = (n: PerTeam<number>, t: Team) => n[t] - n[opponent(t)]
const plus = (n: PerTeam<number>, t: Team) => ({ ...n, [t]: n[t] + 1 })
const nil = (): PerTeam<number> => ({ home: 0, away: 0 })
export const setsWon = (sets: readonly SetScore[]): PerTeam<number> =>
  both((t) => sets.filter((s) => s.winner === t).length)

/** Points needed if a tie-break is being played now, otherwise 0. */
export function tiebreakTo({ sets, games }: TennisScore, { bestOf, finalSet }: TennisRules) {
  const last = sets.length === bestOf - 1
  if (last && finalSet === 'match7') return 7
  if (last && finalSet === 'match10') return 10
  if (games.home !== 6 || games.away !== 6) return 0
  if (!last || finalSet === 'tiebreak') return 7
  return finalSet === 'tiebreak10' ? 10 : 0
}

/** Turns at serve taken in this set. A tie-break starts with one point, then goes in twos. */
function turn(score: TennisScore, r: TennisRules): number {
  const games = score.games.home + score.games.away
  if (!tiebreakTo(score, r)) return games
  return games + Math.floor((score.points.home + score.points.away + 1) / 2)
}
const serving = (score: TennisScore, r: TennisRules): Team =>
  turn(score, r) % 2 ? opponent(score.first) : score.first

function winGame(score: TennisScore, t: Team, r: TennisRules, points = score.points): TennisScore {
  const tiebreak = tiebreakTo(score, r) > 0
  const games = plus(score.games, t)
  const next = { ...score, games, points: nil() }
  if (!tiebreak && !(games[t] >= 6 && lead(games, t) >= 2)) return next
  const short = score.games.home + score.games.away === 0
  const set = { games, winner: t, ...(tiebreak && { tiebreak: points, ...(short && { short }) }) }
  const sets = [...score.sets, set]
  return {
    sets,
    games: nil(),
    points: nil(),
    // Whoever was due to serve next starts the new set.
    first: (games.home + games.away) % 2 ? opponent(score.first) : score.first,
    winner: setsWon(sets)[t] > r.bestOf / 2 ? t : null,
  }
}

function winPoint(score: TennisScore, t: Team, r: TennisRules): TennisScore {
  const points = plus(score.points, t)
  const target = tiebreakTo(score, r)
  const won = points[t] >= (target || 4) && (lead(points, t) >= 2 || (r.noAd && !target))
  return won ? winGame(score, t, r, points) : { ...score, points }
}

/** Points as they are called: 0, 15, 30, 40 and Ad, or plain numbers in a tie-break. */
export function pointNames(score: TennisScore, r: TennisRules): PerTeam<string> {
  const { points } = score
  if (tiebreakTo(score, r)) return both((t) => String(points[t]))
  return both((t) =>
    points[t] > 3 && lead(points, t) > 0 ? 'Ad' : ['0', '15', '30', '40'][Math.min(3, points[t])]!,
  )
}

type Gain = 'game' | 'break' | 'set' | 'match'
/** What winning this point, or game, was worth beyond the point itself. */
function gain(before: TennisScore, after: TennisScore, t: Team, r: TennisRules): Gain | null {
  if (after.winner) return 'match'
  if (after.sets.length > before.sets.length) return 'set'
  if (after.games[t] === before.games[t]) return null
  return serving(before, r) === t ? 'game' : 'break'
}

export interface Chance {
  kind: Exclude<Gain, 'game'>
  team: Team
  /** How many in a row: 3 at 0–40. */
  count: number
}
/** A break, set or match point about to be played. */
function chance(score: TennisScore, r: TennisRules): Chance | null {
  const receiver = opponent(serving(score, r))
  const found = [receiver, opponent(receiver)].flatMap((t): Chance[] => {
    const worth = (s: TennisScore) => gain(s, winPoint(s, t, r), t, r)
    const kind = worth(score)
    if (!kind || kind === 'game') return []
    let count = 0
    for (let s = score; worth(s) === kind;) {
      count++
      const next = winPoint(s, opponent(t), r)
      if (gain(s, next, opponent(t), r)) break
      s = next
    }
    return [{ kind, team: t, count }]
  })
  const worth = ['break', 'set', 'match']
  return found.sort((a, b) => worth.indexOf(b.kind) - worth.indexOf(a.kind))[0] ?? null
}

/* The whole match */

export interface Server {
  team: Team
  player: 1 | 2
}
export interface PointEntry {
  event: TennisOf<'point' | 'penalty'>
  winner: Team
  server: Server
  /** Counting from 1. */
  set: number
  before: TennisScore
  after: TennisScore
  chance: Chance | null
  gain: Gain | null
}
export interface TennisStat {
  id: string
  label: string
  values: PerTeam<number>
  /** How it is written, if not as a plain number. */
  text?: PerTeam<string>
}
export interface TennisState {
  score: TennisScore
  started: boolean
  server: Server
  points: PerTeam<string>
  tiebreak: boolean
  chance: Chance | null
  entries: PointEntry[]
  stats: TennisStat[]
  end: TennisOf<'end'> | null
  finished: boolean
  winner: Team | null
  /** Warnings and penalties given so far, which decide what the next one is. */
  penalties: PerTeam<number>
  /** Real time from the first serve to the latest point. */
  lengthMs: number
  voided: Set<string>
  warnings: Issue[]
}

/** Entries that stand, in the order they were played. */
export function standingPoints(events: readonly TennisEvent[]) {
  const settled = settle<TennisEvent, TennisFact>(events, (fact, changes) => {
    const merged = Object.fromEntries(
      Object.entries({ ...fact, ...changes }).filter(([, v]) => v !== null),
    )
    const parsed = tennisEventSchema.safeParse(merged)
    return parsed.success ? { event: parsed.data as TennisFact } : { errors: ['Fields do not fit'] }
  })
  // A missed point goes where it was played, even if the entry before it has been voided.
  const order: string[] = []
  const anchors = new Map<string, string>()
  for (const e of inOrder(events)) {
    const anchor = e.type === 'point' ? e.after : undefined
    let at = anchor === undefined ? 0 : order.indexOf(anchor) + 1
    if (!at) at = order.length
    // Two points added after the same entry keep the order they were added in.
    else while (anchors.get(order[at]!) === anchor) at++
    order.splice(at, 0, e.id)
    if (anchor) anchors.set(e.id, anchor)
  }
  const place = new Map(order.map((id, i) => [id, i]))
  const facts = settled.facts.toSorted((a, b) => place.get(a.id)! - place.get(b.id)!)
  return { ...settled, facts }
}

export function deriveTennis(setup: TennisSetup, events: readonly TennisEvent[]): TennisState {
  const r = rulesOf(setup)
  const { facts, voided, issues } = standingPoints(events)
  const warnings = [...issues]
  const warn = (e: TennisFact, code: string, message: string) =>
    warnings.push({ eventId: e.id, code, message })
  const start = facts.find((e) => e.type === 'start')
  const order = { home: 1, away: 1, ...(start?.player && { [start.team]: start.player }) }
  let score: TennisScore = {
    sets: [],
    games: nil(),
    points: nil(),
    first: start?.team ?? 'home',
    winner: null,
  }
  const entries: PointEntry[] = []
  const given = nil()
  let end: TennisState['end'] = null
  const server = (): Server => {
    const t = serving(score, r)
    const turns = Math.floor(turn(score, r) / 2)
    const player = setup.teams[t].players.length < 2 ? 1 : ((order[t]! - 1 + turns) % 2) + 1
    return { team: t, player: player as 1 | 2 }
  }

  let warned = false
  for (const e of facts) {
    if (e.type === 'start' && e !== start) warn(e, 'again', 'The match had already started')
    if (e.type === 'end') {
      if (score.winner || end) warn(e, 'over', 'The match was already over')
      else end = e
    }
    if (e.type === 'order') {
      // A side's first turn to serve is one of the first two in the set.
      const n = turn(score, r)
      const begun = n > 1 || (n === 1 && e.team === score.first)
      if (begun || (score.points.home + score.points.away > 0 && serving(score, r) === e.team))
        warn(e, 'late', 'Partners can only change their order at the start of a set')
      order[e.team] = e.player
    }
    if (e.type === 'penalty') given[e.team]++
    if (e.type !== 'point' && (e.type !== 'penalty' || e.kind === 'warning')) continue
    if (score.winner || end) {
      warn(e, 'over', 'The match was already over, so this doesn’t count')
      continue
    }
    if (!start && !warned) {
      warned = true
      warn(e, 'no-start', `Nobody was chosen to serve first, so ${setup.teams.home.name} did`)
    }
    const winner = e.type === 'point' ? e.team : opponent(e.team)
    const now = server()
    if (e.type === 'point' && e.how === 'ace' && winner !== now.team)
      warn(e, 'not-server', `${setup.teams[now.team].name} was serving, so this can’t be an ace`)
    if (e.type === 'point' && e.how === 'doubleFault' && winner === now.team)
      warn(e, 'not-server', `${setup.teams[opponent(winner)].name} wasn’t serving`)
    const before = score
    score =
      e.type === 'penalty' && e.kind === 'game'
        ? winGame(score, winner, r)
        : winPoint(score, winner, r)
    entries.push({
      event: e,
      winner,
      server: now,
      set: before.sets.length + 1,
      before,
      after: score,
      chance: chance(before, r),
      gain: gain(before, score, winner, r),
    })
  }

  const winner = score.winner ?? (end ? opponent(end.team) : null)
  const from = start ?? entries[0]?.event
  const last = Math.max(...entries.map((e) => Date.parse(e.event.at)))
  return {
    score,
    started: start !== undefined || entries.length > 0,
    server: server(),
    points: pointNames(score, r),
    tiebreak: tiebreakTo(score, r) > 0,
    chance: winner ? null : chance(score, r),
    entries,
    stats: countUp(entries, r),
    end,
    finished: winner !== null,
    winner,
    penalties: given,
    lengthMs: entries.length && from ? Math.max(0, last - Date.parse(from.at)) : 0,
    voided,
    warnings,
  }
}

function countUp(entries: readonly PointEntry[], r: TennisRules): TennisStat[] {
  const count = (test: (e: PointEntry, t: Team) => boolean) =>
    both((t) => entries.filter((e) => test(e, t)).length)
  const played = (e: PointEntry) => e.event.type === 'point'
  const way = (e: PointEntry) => (e.event.type === 'point' ? e.event.how : undefined)
  const served = (e: PointEntry, t: Team) => played(e) && e.server.team === t
  const second = (e: PointEntry) =>
    e.event.type === 'point' && (e.event.serve === 2 || e.event.how === 'doubleFault')
  const inGame = (e: PointEntry) => tiebreakTo(e.before, r) === 0
  const share = (id: string, label: string, n: PerTeam<number>, of: PerTeam<number>) => {
    const values = both((t) => (of[t] ? Math.round((n[t] / of[t]) * 100) : 0))
    return { id, label, values, text: both((t) => `${values[t]}%`) }
  }
  const services = count(served)
  const seconds = count((e, t) => served(e, t) && second(e))
  const firsts = both((t) => services[t] - seconds[t])
  const chances = count(
    (e, t) =>
      inGame(e) &&
      e.server.team !== t &&
      ['break', 'set', 'match'].includes(gain(e.before, winPoint(e.before, t, r), t, r) ?? ''),
  )
  const broke = count((e, t) => inGame(e) && e.server.team !== t && e.winner === t && !!e.gain)
  return [
    { id: 'aces', label: 'Aces', values: count((e, t) => way(e) === 'ace' && e.winner === t) },
    {
      id: 'doubleFaults',
      label: 'Double faults',
      values: count((e, t) => way(e) === 'doubleFault' && e.winner !== t),
    },
    // Without a single second serve, faults probably weren't being logged.
    ...(seconds.home + seconds.away
      ? [
          share('firstServes', 'First serves in', firsts, services),
          share(
            'firstWon',
            'Won on first serve',
            count((e, t) => served(e, t) && !second(e) && e.winner === t),
            firsts,
          ),
          share(
            'secondWon',
            'Won on second serve',
            count((e, t) => served(e, t) && second(e) && e.winner === t),
            seconds,
          ),
        ]
      : []),
    {
      id: 'breaks',
      label: 'Break points won',
      values: broke,
      text: both((t) => `${broke[t]} of ${chances[t]}`),
    },
    {
      id: 'winners',
      // An ace is a winner too.
      label: 'Winners',
      values: count((e, t) => (way(e) === 'winner' || way(e) === 'ace') && e.winner === t),
    },
    {
      id: 'unforced',
      label: 'Unforced errors',
      values: count((e, t) => way(e) === 'unforced' && e.winner !== t),
    },
    { id: 'points', label: 'Points won', values: count((e, t) => e.winner === t) },
  ]
}

/** The penalty that comes next for a side: a warning, then a point, then a game each time. */
export const nextPenalty = (state: TennisState, t: Team): Penalty =>
  (['warning', 'point', 'game'] as const)[Math.min(2, state.penalties[t])]!

/* Words */

export function describeTennis(setup: TennisSetup, e: TennisFact): string {
  const name = (t: Team) => setup.teams[t].name
  const who = (t: Team, n: 1 | 2) => setup.teams[t].players[n - 1] ?? name(t)
  switch (e.type) {
    case 'start':
      return `${setup.teams[e.team].players.length > 1 ? who(e.team, e.player ?? 1) : name(e.team)} serves first`
    case 'order':
      return `${who(e.team, e.player)} serves first for ${name(e.team)}`
    case 'point': {
      if (!e.how) return `Point to ${name(e.team)}`
      const by = e.how === 'ace' || e.how === 'winner' ? e.team : opponent(e.team)
      return `${pointWays[e.how]}, ${name(by)}`
    }
    case 'penalty':
      return `${penalties[e.kind]}, ${name(e.team)}`
    case 'end':
      return `${name(e.team)} ${endings[e.reason]}`
    case 'highlight':
      return e.note ? `Highlight: ${e.note}` : 'Highlight'
  }
}

const gains: Partial<Record<Gain, string>> = { break: 'Break of serve', set: 'Set', match: 'Match' }
/** What a point meant, for the ones that changed the match. */
export const gainText = (setup: TennisSetup, e: PointEntry): string =>
  e.gain && gains[e.gain] ? `${gains[e.gain]}, ${setup.teams[e.winner].name}` : ''

/** Games in the set being played, or the final score of the set just won: 3–1, or 7–6(5). */
export function gamesText(entry: Pick<PointEntry, 'before' | 'after'>): string {
  const { before, after } = entry
  if (after.sets.length > before.sets.length) return setText(after.sets.at(-1)!)
  return `${after.games.home}–${after.games.away}`
}
/** The score after a point: 3–1, 40–15. */
function resultAfter(e: PointEntry, r: TennisRules): string {
  const names = pointNames(e.after, r)
  return e.gain ? gamesText(e) : `${gamesText(e)}, ${names.home}–${names.away}`
}

const columns = ['Set', 'Games', 'Points', 'Server', 'Action', 'Point to', 'Won'] as const

export const tennis: Shape<TennisSetup, TennisEvent, TennisState> & {
  sports: { id: 'tennis'; name: string }[]
} = {
  id: 'tennis',
  sports: [{ id: 'tennis', name: 'Tennis' }],
  schema: newTennisSchema,
  sportName: () => 'Tennis',
  title: ({ teams }) => `${teams.home.name} v ${teams.away.name}`,
  colours: ({ teams }) => [teams.home.colour, teams.away.colour],
  people: 'players',
  colour: ({ teams }, e) => ('team' in e && e.team ? teams[e.team].colour : undefined),
  words: () => ({
    captions: 'Breaks of serve and sets',
    all: 'Show every point, and voided entries',
    missed: 'To add a missed point, open the one before it.',
    sync: 'the first point',
  }),
  read(_, body) {
    const parsed = tennisEventSchema.safeParse(body)
    return parsed.success ? { event: parsed.data } : { errors: zodMessages(parsed.error) }
  },
  // Everything is worked out from the points, so a wrong format can be put right at any time.
  fixed: () => null,
  derive: deriveTennis,
  headline: tennisHeadline,
  describe: (setup, e) => describeTennis(setup, e as TennisFact),
  standing: (_, events) => standingPoints(events).facts,
  when: (_, state, e) => {
    const entry = state.entries.find((x) => x.event.id === e.id)
    return entry ? `Set ${entry.set}` : ''
  },
  captions: (setup, state) => [
    ...state.entries
      .filter((e) => e.gain && e.gain !== 'game')
      .map((e) => ({
        id: e.event.id,
        seq: e.event.seq,
        when: `Set ${e.set}`,
        what: gainText(setup, e),
        colour: setup.teams[e.winner].colour,
        worth: true,
      })),
    ...(state.end
      ? [
          {
            id: state.end.id,
            seq: state.end.seq,
            when: `Set ${state.score.sets.length + 1}`,
            what: describeTennis(setup, state.end),
            colour: setup.teams[state.end.team].colour,
            worth: true,
          },
        ]
      : []),
  ],
  fulls: () => [
    { key: 'S', label: 'Score by sets', cue: { type: 'score' } },
    { key: 'D', label: 'Match stats', cue: { type: 'stats' } },
    { key: 'T', label: 'Breaks and sets', cue: { type: 'timeline' } },
  ],
  clips(setup, events) {
    const r = rulesOf(setup)
    const entries = new Map(deriveTennis(setup, events).entries.map((e) => [e.event.id, e]))
    return standingPoints(events).facts.map((e): ClipSource => {
      const entry = entries.get(e.id)
      const names = entry && pointNames(entry.before, r)
      const big = entry?.gain && entry.gain !== 'game'
      const t = 'team' in e ? e.team : undefined
      return {
        event: e,
        time: Date.parse(e.at),
        // Every point can have a clip, but only the ones that mattered start with one.
        use: entry ? Boolean(big) : e.type === 'highlight' || e.type === 'end' ? true : null,
        when: entry ? `Set ${entry.set}` : '',
        // What it meant comes after what it was: Winner, Vale. Break of serve.
        what: [describeTennis(setup, e), entry?.gain && gains[entry.gain]]
          .filter(Boolean)
          .join('. '),
        result: entry ? resultAfter(entry, r) : '',
        ...(t && { colour: setup.teams[t].colour }),
        cells: entry
          ? {
              Set: entry.set,
              Games: `${entry.before.games.home}–${entry.before.games.away}`,
              Points: `${names!.home}–${names!.away}`,
              Server: setup.teams[entry.server.team].players[entry.server.player - 1]!,
              Action: describeTennis(setup, e),
              'Point to': setup.teams[entry.winner].name,
              Won: entry.gain
                ? { game: 'Game', break: 'Break', set: 'Set', match: 'Match' }[entry.gain]
                : '',
            }
          : { Action: e.type === 'highlight' ? 'Highlight' : describeTennis(setup, e) },
      }
    })
  },
  columns: () => columns,
  story: tennisStory,
  extras: tennisExtras,
  facts: tennisFacts,
  known: tennisKnown,
  result: (_, { score, stats, winner, end, lengthMs }) => ({
    sets: score.sets,
    games: score.games,
    winner,
    ended: end?.reason ?? null,
    lengthMs,
    stats,
  }),
}
