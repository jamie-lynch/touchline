import { z } from 'zod'
import { asPlayed, settle, type Issue } from './corrections.ts'
import { opponent, type BodyOf, type PerTeam, type Team } from './events.ts'
import { shirt, teamSheet } from './match.ts'

/* Setting up */

export const newCricketSchema = z
  .strictObject({
    sport: z.literal('cricket'),
    teams: z.strictObject({ home: teamSheet, away: teamSheet }),
    settings: z.strictObject({
      /** In each innings. */
      overs: z.int('Enter the number of overs').min(1, 'Enter the number of overs').max(50),
      /** A tie is settled by Super Overs. */
      superOver: z.boolean(),
    }),
  })
  .superRefine(({ teams }, ctx) => {
    for (const t of ['home', 'away'] as const)
      if (teams[t].starters.length < 2 || teams[t].starters.length > 11)
        ctx.addIssue({
          code: 'custom',
          path: ['teams', t, 'squad'],
          message: 'Enter the players, up to 11 of them in the side',
        })
  })
export type NewCricket = z.infer<typeof newCricketSchema>
export type CricketSetup = NewCricket & { id: string }
export const isCricket = (setup: { sport: string }): setup is CricketSetup =>
  setup.sport === 'cricket'

export const cricketer = (setup: CricketSetup, team: Team, n: number): string =>
  setup.teams[team].squad.find((p) => p.number === n)?.name ?? `Number ${shirt(n)}`

/* The log */

export const dismissals = {
  bowled: 'Bowled',
  caught: 'Caught',
  lbw: 'LBW',
  runOut: 'Run out',
  stumped: 'Stumped',
  hitWicket: 'Hit wicket',
  obstructing: 'Obstructing the field',
  hitTwice: 'Hit the ball twice',
} as const
export type Dismissal = keyof typeof dismissals
export const leaving = { hurt: 'Retired hurt', out: 'Retired out', timedOut: 'Timed out' } as const
export type Leaving = keyof typeof leaving

const team = z.enum(['home', 'away'])
const player = z.int().min(0).max(100)
const wicket = z.strictObject({
  how: z.enum(Object.keys(dismissals) as Dismissal[]),
  /** Who is out, if it isn't the batter facing. */
  out: player.optional(),
  /** Who caught, threw or stumped. */
  fielder: player.optional(),
  /** For a run out: the end where the wicket was put down. That decides who faces next. */
  end: z.enum(['striker', 'bowler']).optional(),
})
export type Wicket = z.infer<typeof wicket>
const runs = z.int().min(0).max(12)
const off = z.enum(['bye', 'legBye'])
const delivery = z.enum(['wide', 'noBall'])
const stamp = {
  id: z.string().min(1),
  matchId: z.string().min(1),
  seq: z.int().nonnegative(),
  at: z.iso.datetime(),
}

export const cricketEventSchema = z.discriminatedUnion('type', [
  /** A side starts to bat. */
  z.strictObject({ ...stamp, type: z.literal('innings'), team }),
  /** Comes in to bat. The first one in an innings faces first. */
  z.strictObject({ ...stamp, type: z.literal('batter'), player }),
  z.strictObject({ ...stamp, type: z.literal('bowler'), player }),
  /** Everything else about a ball follows from who was where when it was bowled. */
  z.strictObject({
    ...stamp,
    type: z.literal('ball'),
    /** Runs made, without the extra run that a wide or no-ball is worth by itself. */
    runs,
    /** How the runs came, if not off the bat. */
    off: off.optional(),
    delivery: delivery.optional(),
    /** It reached the boundary, so the batters go back to where they were. */
    boundary: z.literal(true).optional(),
    wicket: wicket.optional(),
    /** For a ball that was missed: the entry it came straight after. */
    after: z.string().min(1).optional(),
  }),
  z.strictObject({
    ...stamp,
    type: z.literal('leave'),
    player,
    how: z.enum(Object.keys(leaving) as Leaving[]),
  }),
  /** Puts right who is on strike. */
  z.strictObject({ ...stamp, type: z.literal('facing'), player }),
  /** Five runs to a side. */
  z.strictObject({ ...stamp, type: z.literal('penalty'), team }),
  /** The umpires have shortened the innings, or set a new target after rain. */
  z.strictObject({
    ...stamp,
    type: z.literal('revise'),
    overs: z.int().min(1).max(50),
    target: z.int().min(1).max(999).optional(),
  }),
  /** The innings stops early, or the match is given up with no result. */
  z.strictObject({ ...stamp, type: z.literal('end'), what: z.enum(['innings', 'match']) }),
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
        runs,
        off: off.nullable(),
        delivery: delivery.nullable(),
        boundary: z.literal(true).nullable(),
        wicket: wicket.nullable(),
        note: z.string(),
      })
      .partial(),
  }),
  z.strictObject({ ...stamp, type: z.literal('void'), target: z.string().min(1) }),
])
export type CricketEvent = z.infer<typeof cricketEventSchema>
export type CricketFact = Exclude<CricketEvent, { type: 'amend' | 'void' }>
export type CricketBody = BodyOf<CricketEvent>
export type CricketOf<T extends CricketEvent['type']> = Extract<CricketEvent, { type: T }>
export type Ball = CricketOf<'ball'>

export function standingBalls(events: readonly CricketEvent[]) {
  const settled = settle<CricketEvent, CricketFact>(events, (fact, changes) => {
    const merged = Object.fromEntries(
      Object.entries({ ...fact, ...changes }).filter(([, v]) => v !== null),
    )
    const parsed = cricketEventSchema.safeParse(merged)
    return parsed.success
      ? { event: parsed.data as CricketFact }
      : { errors: ['Fields do not fit'] }
  })
  return { ...settled, facts: asPlayed(events, settled.facts) }
}

/* Scoring */

export interface Batter {
  player: number
  runs: number
  balls: number
  fours: number
  sixes: number
  status: 'in' | 'out' | 'hurt'
  /** How they were out, with the bowler at the time. */
  out?: { how: Dismissal | Leaving; fielder?: number; bowler?: number }
}
export interface Bowler {
  player: number
  /** Ones that count towards an over. */
  balls: number
  maidens: number
  runs: number
  wickets: number
}
export interface Over {
  bowler: number | null
  /** As a scorer writes them: . 1 4 W wd nb. */
  balls: string[]
  /** Everything the batting side got. */
  runs: number
}
export interface Stand {
  batters: number[]
  runs: number
  balls: number
}
export interface Innings {
  team: Team
  super: boolean
  runs: number
  wickets: number
  balls: number
  extras: { wides: number; noBalls: number; byes: number; legByes: number; penalties: number }
  /** In the order they came in. */
  batters: Batter[]
  bowlers: Bowler[]
  falls: { player: number; wicket: number; runs: number; balls: number }[]
  overs: Over[]
  stands: Stand[]
  limit: number
  /** Runs needed to win, for a side batting second. */
  target: number | null
  /** The umpires set that target, so runs alone don't explain it. */
  revised: boolean
  /** Who is at each end: facing, then not. */
  ends: [number | null, number | null]
  bowler: number | null
  freeHit: boolean
  closed: '' | 'all out' | 'overs' | 'target' | 'ended'
}
export interface Feat {
  team: Team
  player: number
  what: string
}
export interface BallEntry {
  event: Ball
  innings: number
  /** 10.4: ten overs, and the fourth ball of the next. */
  over: string
  batter: number | null
  /** The batter at the other end. */
  partner: number | null
  bowler: number | null
  /** Score after it. */
  runs: number
  wickets: number
  /** What the batting side got from it. */
  total: number
  /** Whoever was out. */
  out: Batter | null
  /** Fifties, hundreds, five wickets and hat-tricks that it brought up. */
  feats: Feat[]
  won: boolean
}
export interface CricketResult {
  winner: Team | null
  /** by 24 runs, by 6 wickets with 3 balls left, in the Super Over. Empty for a tie. No result. */
  by: string
}
/** What has to be logged before the next ball can be. */
export type Need = 'innings' | 'batter' | 'bowler' | null
export interface CricketState {
  innings: Innings[]
  /** The latest innings, even once it has closed. */
  current: Innings | null
  entries: BallEntry[]
  byId: Map<string, BallEntry>
  /** Who was batting when a batter or bowler was logged, by the id of the entry. */
  sides: Map<string, Team>
  need: Need
  /** Who bats in the next innings. null before the first, because the toss decides. */
  next: Team | null
  result: CricketResult | null
  finished: boolean
  facts: CricketFact[]
  voided: Set<string>
  warnings: Issue[]
}

/** 10.4 */
export const oversText = (balls: number): string =>
  balls % 6 ? `${Math.floor(balls / 6)}.${balls % 6}` : String(balls / 6)
/** 10.4 overs, or 1 over. */
export const overCount = (balls: number): string =>
  `${oversText(balls)} over${balls === 6 ? '' : 's'}`
/** Wickets that end an innings: one fewer than the side has players, or two in a Super Over. */
export const wicketsIn = (setup: CricketSetup, i: Pick<Innings, 'team' | 'super'>): number =>
  i.super ? 2 : setup.teams[i.team].starters.length - 1
/** The most overs one player may bowl: a fifth of the innings. */
export const mostOvers = (limit: number) => Math.ceil(limit / 5)

/** Ones the bowler is credited with. */
const bowlers: readonly Dismissal[] = ['bowled', 'caught', 'lbw', 'stumped', 'hitWicket']
/** All that can happen off a no-ball or a free hit. */
const always: readonly Dismissal[] = ['runOut', 'obstructing', 'hitTwice']
const offWide: readonly Dismissal[] = ['runOut', 'obstructing', 'stumped', 'hitWicket']

/** How a ball is written in the over: 4, W, 1lb, 2wd, nb, nb+4. */
export function ballMark({ runs: r, off, delivery: d, wicket: w }: Ball): string {
  const made =
    d === 'wide'
      ? `${r ? r + 1 : ''}wd`
      : d === 'noBall'
        ? `nb${r ? `+${r}` : ''}`
        : off
          ? `${r}${off === 'bye' ? 'b' : 'lb'}`
          : r
            ? String(r)
            : w
              ? ''
              : '.'
  return `${made}${w ? `${made ? '+' : ''}W` : ''}`
}

export function deriveCricket(setup: CricketSetup, events: readonly CricketEvent[]): CricketState {
  const { facts, voided, issues } = standingBalls(events)
  const warnings = [...issues]
  const warn = (e: CricketFact, code: string, message: string) =>
    warnings.push({ eventId: e.id, code, message })
  const innings: Innings[] = []
  const entries: BallEntry[] = []
  const sides = new Map<string, Team>()
  /** Penalty runs for a side that hasn't batted yet. */
  const carried: PerTeam<number> = { home: 0, away: 0 }
  const streaks = new Map<string, number>()
  // Set inside check, which TypeScript can't see.
  let result = null as CricketResult | null

  const nextTeam = () => {
    const last = innings.at(-1)
    if (!last) return null
    // Whoever batted second goes first in the Super Over, and so on.
    return innings.length % 2 ? opponent(last.team) : last.team
  }
  const settleTarget = (i: Innings) => {
    const at = innings.indexOf(i)
    if (at % 2 && !i.revised) i.target = innings[at - 1]!.runs + 1
  }
  /** Closes an innings that is over, and the match with it if that decides it. */
  const check = (i: Innings) => {
    settleTarget(i)
    if (i.target !== null && i.runs >= i.target) i.closed = 'target'
    else if (i.closed === 'ended') i.closed = 'ended'
    else if (i.wickets >= wicketsIn(setup, i)) i.closed = 'all out'
    else if (i.balls >= i.limit * 6) i.closed = 'overs'
    else i.closed = ''
    if (!i.closed || i.target === null) return
    const short = i.target - 1 - i.runs
    if (short === 0 && setup.settings.superOver) return
    const winner = short === 0 ? null : short < 0 ? i.team : opponent(i.team)
    const left = wicketsIn(setup, i) - i.wickets
    const balls = i.limit * 6 - i.balls
    result = {
      winner,
      by: !winner
        ? ''
        : i.super
          ? 'in the Super Over'
          : `${
              short < 0
                ? `by ${count(left, 'wicket')}${balls ? ` with ${count(balls, 'ball')} left` : ''}`
                : `by ${count(short, 'run')}`
            }${i.revised ? ', with a revised target' : ''}`,
    }
  }

  for (const e of facts) {
    const i = innings.at(-1)
    if (i) sides.set(e.id, i.team)
    if (e.type === 'highlight') continue
    if (e.type === 'innings') {
      if (i && !i.closed) warn(e, 'unfinished', 'The last innings hadn’t finished')
      if (result) warn(e, 'over', 'The match was already over')
      const due = nextTeam()
      if (due && e.team !== due) warn(e, 'order', `${setup.teams[due].name} should bat next`)
      const started: Innings = {
        team: e.team,
        super: innings.length > 1,
        runs: carried[e.team],
        wickets: 0,
        balls: 0,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalties: carried[e.team] },
        batters: [],
        bowlers: [],
        falls: [],
        overs: [],
        stands: [],
        // A first innings that was shortened shortens the second as well.
        limit: innings.length > 1 ? 1 : (i?.limit ?? setup.settings.overs),
        target: null,
        revised: false,
        ends: [null, null],
        bowler: null,
        freeHit: false,
        closed: '',
      }
      carried[e.team] = 0
      innings.push(started)
      settleTarget(started)
      sides.set(e.id, e.team)
      continue
    }
    if (e.type === 'end' && e.what === 'match') {
      const level = i?.closed && i.target !== null && i.runs === i.target - 1
      if (!result) result = { winner: null, by: level ? '' : 'No result' }
      if (i && !i.closed) i.closed = 'ended'
      continue
    }
    if (!i) {
      if (e.type === 'penalty') carried[e.team] += 5
      else warn(e, 'early', 'Nobody was batting yet, so this doesn’t count')
      continue
    }
    if (e.type === 'penalty') {
      const before = innings.at(-2)
      const theirs = e.team === i.team ? i : innings.length % 2 === 0 ? before! : undefined
      if (theirs) {
        theirs.runs += 5
        theirs.extras.penalties += 5
        if (theirs === before && i.revised) i.target! += 5
      } else carried[e.team] += 5
      result = null
      check(i)
      continue
    }
    if (e.type === 'revise') {
      i.limit = e.overs
      if (e.target !== undefined && innings.length % 2 === 0) {
        i.target = e.target
        i.revised = true
      }
      result = null
      check(i)
      continue
    }
    if (i.closed) {
      warn(e, 'closed', 'The innings was over, so this doesn’t count')
      continue
    }
    if (e.type === 'end') {
      i.closed = 'ended'
      check(i)
      continue
    }
    if (e.type === 'batter') {
      const known = i.batters.find((b) => b.player === e.player)
      const slot = i.ends.indexOf(null)
      const name = cricketer(setup, i.team, e.player)
      if (slot < 0 || i.ends.includes(e.player)) {
        warn(e, 'two-in', slot < 0 ? 'Two batters were already in' : `${name} was already in`)
        continue
      }
      if (known?.status === 'out') warn(e, 'was-out', `${name} was already out`)
      if (i.super && wasOut(innings.slice(2, -1), i.team, e.player))
        warn(e, 'super-out', `${name} was out in an earlier Super Over, so can’t bat`)
      if (known) {
        known.status = 'in'
        delete known.out
      } else
        i.batters.push({
          player: e.player,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          status: 'in',
        })
      i.ends[slot] = e.player
      if (!i.ends.includes(null))
        i.stands.push({ batters: [i.ends[0]!, i.ends[1]!], runs: 0, balls: 0 })
      continue
    }
    if (e.type === 'bowler') {
      const fresh = i.balls % 6 === 0 && !(i.overs.at(-1) && !complete(i.overs.at(-1)!))
      const name = cricketer(setup, opponent(i.team), e.player)
      const last = i.overs.at(-1)
      if (fresh && last?.bowler === e.player) warn(e, 'twice', `${name} bowled the last over too`)
      const bowled = i.bowlers.find((b) => b.player === e.player)
      if (bowled && bowled.balls >= mostOvers(i.limit) * 6)
        warn(e, 'most-overs', `${name} has bowled all the overs allowed`)
      // Each Super Over is a pair of innings, so the one before is the pair before.
      const pair = (innings.length - 1) >> 1
      const before = innings.filter((x, n) => x.super && n >> 1 === pair - 1)
      if (before.some((x) => x.team === i.team && x.bowlers.some((b) => b.player === e.player)))
        warn(e, 'super-bowler', `${name} bowled in the last Super Over, so can’t bowl in this one`)
      i.bowler = e.player
      continue
    }
    if (e.type === 'facing') {
      if (i.ends[1] === e.player) i.ends.reverse()
      else if (i.ends[0] !== e.player) warn(e, 'not-in', 'That batter isn’t in')
      continue
    }
    if (e.type === 'leave') {
      const slot = i.ends.indexOf(e.player)
      let b = i.batters.find((x) => x.player === e.player)
      if (e.how === 'timedOut' && !b) {
        b = { player: e.player, runs: 0, balls: 0, fours: 0, sixes: 0, status: 'in' }
        i.batters.push(b)
      } else if (slot < 0) {
        warn(e, 'not-in', 'That batter isn’t in')
        continue
      }
      b!.status = e.how === 'hurt' ? 'hurt' : 'out'
      b!.out = { how: e.how }
      if (slot >= 0) i.ends[slot] = null
      if (e.how !== 'hurt') {
        i.wickets++
        i.falls.push({ player: e.player, wicket: i.wickets, runs: i.runs, balls: i.balls })
      }
      check(i)
      continue
    }

    // A ball.
    const { runs: made, off: via, delivery: bad, boundary, wicket: w } = e
    const [striker, partner] = i.ends
    if (i.ends.includes(null)) warn(e, 'no-batter', 'A batter hadn’t been chosen')
    if (i.bowler === null) warn(e, 'no-bowler', 'The bowler hadn’t been chosen')
    const facing = i.batters.find((b) => b.player === striker)
    let bowling = i.bowlers.find((b) => b.player === i.bowler)
    if (!bowling && i.bowler !== null) {
      bowling = { player: i.bowler, balls: 0, maidens: 0, runs: 0, wickets: 0 }
      i.bowlers.push(bowling)
    }
    let over = i.overs.at(-1)
    if (!over || complete(over)) i.overs.push((over = { bowler: i.bowler, balls: [], runs: 0 }))
    // Two bowlers can share an over if one is hurt, and then neither has a maiden.
    if (over.bowler !== i.bowler) over.bowler = null
    const total = made + (bad ? 1 : 0)
    const number = `${Math.floor(i.balls / 6)}.${(i.balls % 6) + 1}`
    const before = { runs: facing?.runs ?? 0, wickets: bowling?.wickets ?? 0 }

    i.runs += total
    over.runs += total
    over.balls.push(ballMark(e))
    if (bad === 'wide') i.extras.wides += total
    else {
      if (bad) i.extras.noBalls++
      if (via === 'bye') i.extras.byes += made
      else if (via === 'legBye') i.extras.legByes += made
      if (facing) {
        facing.balls++
        if (!via) {
          facing.runs += made
          if (boundary && made === 4) facing.fours++
          if (boundary && made === 6) facing.sixes++
        }
      }
    }
    const conceded = total - (via && bad !== 'wide' ? made : 0)
    if (bowling) bowling.runs += conceded
    const stand = i.stands.at(-1)
    if (stand) {
      stand.runs += total
      if (bad !== 'wide') stand.balls++
    }
    if (!bad) {
      i.balls++
      if (bowling) bowling.balls++
    }
    if (!boundary && made % 2) i.ends.reverse()

    const feats: BallEntry['feats'] = []
    let out: Batter | null = null
    if (w) {
      if (bad === 'noBall' || i.freeHit) {
        if (!always.includes(w.how))
          warn(
            e,
            'not-out',
            `Nobody can be out ${phrase(w.how)} off a ${bad === 'noBall' ? 'no-ball' : 'free hit'}`,
          )
      } else if (bad === 'wide' && !offWide.includes(w.how))
        warn(e, 'not-out', `Nobody can be out ${phrase(w.how)} off a wide`)
      const who = w.out ?? striker
      out = i.batters.find((b) => b.player === who && b.status === 'in') ?? null
      if (!out) warn(e, 'not-in', 'The batter given out wasn’t in')
      else {
        const credit = bowlers.includes(w.how)
        out.status = 'out'
        out.out = {
          how: w.how,
          ...(w.fielder !== undefined && { fielder: w.fielder }),
          ...(credit && i.bowler !== null && { bowler: i.bowler }),
        }
        i.wickets++
        i.falls.push({ player: out.player, wicket: i.wickets, runs: i.runs, balls: i.balls })
        if (bowling && credit) bowling.wickets++
        const stays = i.ends.find((n) => n !== out!.player) ?? null
        // Run out while going for another run, so the wicket fell where they were heading.
        const running = i.ends[0] === out.player ? 'bowler' : 'striker'
        const end = always.includes(w.how) && w.how !== 'hitTwice' ? (w.end ?? running) : 'striker'
        i.ends = end === 'striker' ? [null, stays] : [stays, null]
      }
    }
    if (facing && !via && bad !== 'wide')
      for (const n of [50, 100, 150])
        if (before.runs < n && facing.runs >= n)
          feats.push({
            team: i.team,
            player: facing.player,
            what: `${n} from ${facing.balls} balls`,
          })
    if (bowling) {
      const key = `${innings.length}-${bowling.player}`
      const streak = bowling.wickets > before.wickets ? (streaks.get(key) ?? 0) + 1 : 0
      streaks.set(key, streak)
      const by = { team: opponent(i.team), player: bowling.player }
      if (streak === 3) feats.push({ ...by, what: 'a hat-trick' })
      if (bowling.wickets === 5 && before.wickets === 4) feats.push({ ...by, what: 'five wickets' })
    }
    i.freeHit = bad === 'noBall' || (i.freeHit && bad !== undefined)
    if (complete(over)) {
      if (over.bowler !== null && bowling && cost(over) === 0) bowling.maidens++
      i.ends.reverse()
      i.bowler = null
    }
    check(i)
    entries.push({
      event: e,
      innings: innings.length - 1,
      over: number,
      batter: striker,
      partner,
      bowler: bowling?.player ?? null,
      runs: i.runs,
      wickets: i.wickets,
      total,
      out,
      feats,
      won: result !== null,
    })
  }

  const current = innings.at(-1) ?? null
  const need: Need = result
    ? null
    : !current || current.closed
      ? 'innings'
      : current.ends.includes(null)
        ? 'batter'
        : current.bowler === null
          ? 'bowler'
          : null
  return {
    innings,
    current,
    entries,
    byId: new Map(entries.map((x) => [x.event.id, x])),
    sides,
    need,
    next: nextTeam(),
    result,
    finished: result !== null,
    facts,
    voided,
    warnings,
  }
}

const counts = (mark: string) => !/wd|nb/.test(mark)
/** Six balls that count. */
const complete = (o: Over) => o.balls.filter(counts).length >= 6
/** What an over cost the bowler. Byes and leg byes aren't their fault. */
const cost = (o: Over) => o.balls.filter((b) => /wd|nb|^[1-9]\d*(\+W)?$/.test(b)).length
const wasOut = (earlier: Innings[], t: Team, n: number) =>
  earlier.some((x) => x.team === t && x.batters.some((b) => b.player === n && b.status === 'out'))
export const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const phrase = (how: Dismissal) => (how === 'lbw' ? 'LBW' : dismissals[how].toLowerCase())
