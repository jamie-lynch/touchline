import {
  count,
  deriveCricket,
  dismissals,
  leaving,
  overCount,
  oversText,
  cricketer,
  standingBalls,
  type BallEntry,
  type Batter,
  type Feat,
  type Bowler,
  type CricketEvent,
  type CricketFact,
  type CricketSetup,
  type CricketState,
  type Innings,
} from './cricket.ts'
import { opponent, type PerTeam, type Team } from './events.ts'
import type { Known, Report, Story } from './shape.ts'

const teams: Team[] = ['home', 'away']
const list = (parts: string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
const allOut = (i: Innings) => i.closed === 'all out' && !i.super

/** 143–4, or just 143 once a side is all out. */
export const inningsText = (i: Innings): string =>
  allOut(i) ? `${i.runs}` : `${i.runs}–${i.wickets}`
/** The same in a sentence: 143 for 4, or 143 all out. */
const inningsWords = (i: Innings) =>
  allOut(i) ? `${i.runs} all out` : `${i.runs} for ${i.wickets}`
/** 51* from someone still in. */
export const batterText = (b: Batter): string => `${b.runs}${b.status === 'out' ? '' : '*'}`
/** 2–16: wickets, then runs. */
export const bowlerText = (b: Bowler): string => `${b.wickets}–${b.runs}`
/** Runs an over, or an empty string before there is anything to divide by. */
export const rateText = (runs: number, balls: number): string =>
  balls ? ((runs * 6) / balls).toFixed(2) : ''
/** The side's score over the whole match, leaving out Super Overs: 129–5, or nothing yet. */
export function sideInnings(state: CricketState, t: Team): Innings | undefined {
  return state.innings.find((i) => i.team === t && !i.super)
}

/** How a batter was out, as a scorecard has it: c Voss b Dunne. */
export function outText(setup: CricketSetup, i: Innings, b: Batter): string {
  if (b.status === 'in') return 'not out'
  const how = b.out!
  if (how.how in leaving) return leaving[how.how as keyof typeof leaving].toLowerCase()
  const name = (n: number | undefined) =>
    n === undefined ? '' : cricketer(setup, opponent(i.team), n)
  const by = how.bowler === undefined ? '' : ` b ${name(how.bowler)}`
  const fielder = name(how.fielder)
  switch (how.how) {
    case 'bowled':
      return by.trim() || 'bowled'
    case 'caught':
      return how.fielder !== undefined && how.fielder === how.bowler
        ? `c & b ${fielder}`
        : `${fielder ? `c ${fielder}` : 'caught'}${by}`
    case 'stumped':
      return `${fielder ? `st ${fielder}` : 'stumped'}${by}`
    case 'lbw':
      return `lbw${by}`
    case 'hitWicket':
      return `hit wicket${by}`
    case 'runOut':
      return fielder ? `run out (${fielder})` : 'run out'
    default:
      return dismissals[how.how as keyof typeof dismissals].toLowerCase()
  }
}

/** What a ball brought, without who was involved. */
function ballText({ runs: r, off, delivery, boundary, wicket: w }: BallEntry['event']): string {
  const parts: string[] = []
  const made = count(r, 'run')
  if (delivery === 'wide') parts.push(r ? `Wide, and ${made}` : 'Wide')
  else {
    if (delivery === 'noBall') parts.push('No-ball')
    if (off) parts.push(count(r, off === 'bye' ? 'bye' : 'leg bye'))
    else if (boundary && (r === 4 || r === 6)) parts.push(r === 4 ? 'Four' : 'Six')
    else if (r || (!delivery && !w)) parts.push(r ? made : 'No run')
  }
  if (w) parts.push(dismissals[w.how])
  return parts.map((p, n) => (n ? p[0]!.toLowerCase() + p.slice(1) : p)).join(', ')
}

/** One-line description. The state says who was batting and bowling, which the log doesn't. */
export function describeCricket(setup: CricketSetup, e: CricketFact, state?: CricketState): string {
  const side = (t: Team) => setup.teams[t].name
  const batting = state?.sides.get(e.id)
  const who = (n: number, bowling = false) =>
    batting ? cricketer(setup, bowling ? opponent(batting) : batting, n) : `No. ${n}`
  switch (e.type) {
    case 'innings':
      return `${side(e.team)} bat`
    case 'batter':
      return `${who(e.player)} comes in`
    case 'bowler':
      return `${who(e.player, true)} to bowl`
    case 'facing':
      return `${who(e.player)} on strike`
    case 'leave':
      return `${leaving[e.how]}, ${who(e.player)}`
    case 'penalty':
      return `5 penalty runs to ${side(e.team)}`
    case 'revise':
      return `Innings cut to ${count(e.overs, 'over')}${e.target === undefined ? '' : `, target ${e.target}`}`
    case 'end':
      return e.what === 'innings' ? 'Innings ends' : 'Match ends'
    case 'highlight':
      return e.note ? `Highlight: ${e.note}` : 'Highlight'
    case 'ball': {
      const entry = state?.byId.get(e.id)
      if (!entry || !batting) return ballText(e)
      const i = state!.innings[entry.innings]!
      const said = [ballText(entry.out ? { ...e, wicket: undefined } : e)]
      if (entry.out && said[0] === 'No run') said[0] = 'Wicket'
      if (entry.out)
        said.push(`${who(entry.out.player)} ${outText(setup, i, entry.out)}, ${entry.out.runs}`)
      else if (entry.batter !== null && e.delivery !== 'wide') said.push(who(entry.batter))
      for (const f of entry.feats) said.push(featText(setup, f, entry))
      return said.join(', ')
    }
  }
}
/** reaching 50 from 16 balls, a hat-trick for Hart. */
function featText(setup: CricketSetup, { team, player, what }: Feat, entry: BallEntry): string {
  if (player === entry.batter && !entry.feats.some((f) => f.team !== team))
    return `reaching ${what}`
  return `${what} for ${cricketer(setup, team, player)}`
}

/** Harbour beat Northgate by 7 runs, or the score so far. */
export function cricketHeadline(setup: CricketSetup, state: CricketState): string {
  const name = (t: Team) => setup.teams[t].name
  const { result, current } = state
  if (result) {
    const { winner, by } = result
    if (winner) return `${name(winner)} beat ${name(opponent(winner))} ${by}`
    return `${name('home')} v ${name('away')}: ${by ? by.toLowerCase() : 'match tied'}`
  }
  if (!current) return `${name('home')} v ${name('away')}`
  const sides = teams.flatMap((t) => {
    const i = sideInnings(state, t)
    return i ? [`${name(t)} ${inningsText(i)}`] : []
  })
  return sides.length > 1 ? `${sides.join(', ')}` : `${name('home')} v ${name('away')}: ${sides[0]}`
}

/** Need 21 from 6 balls. Empty unless a side is chasing. */
export function chaseText(state: CricketState): string {
  const i = state.current
  if (!i || i.target === null || i.closed) return ''
  return `Need ${i.target - i.runs} from ${count(i.limit * 6 - i.balls, 'ball')}`
}

const best = (i: Innings) => i.batters.filter((b) => b.runs > 0).toSorted((a, b) => b.runs - a.runs)
const bestBowlers = (i: Innings) =>
  i.bowlers
    .filter((b) => b.wickets > 0)
    .toSorted((a, b) => b.wickets - a.wickets || a.runs - b.runs)

function inningsStory(setup: CricketSetup, state: CricketState, i: Innings): string {
  const bat = (n: number) => cricketer(setup, i.team, n)
  const bowl = (n: number) => cricketer(setup, opponent(i.team), n)
  const name = setup.teams[i.team].name
  const sentences: string[] = []
  const [top, second] = best(i)
  if (top)
    sentences.push(
      `${bat(top.player)} made ${top.runs}${top.status === 'out' ? '' : ' not out'} from ${count(top.balls, 'ball')} in ${name}’s ${inningsWords(i)}${second ? `, and ${bat(second.player)} ${second.runs}` : ''}.`,
    )
  const stand = i.stands.toSorted((a, b) => b.runs - a.runs)[0]
  if (stand && stand.runs >= 30)
    sentences.push(
      `The biggest partnership was ${stand.runs}, between ${list(stand.batters.map(bat))}.`,
    )
  const [first] = bestBowlers(i)
  if (first)
    sentences.push(
      `${bowl(first.player)} took ${count(first.wickets, 'wicket')} for ${count(first.runs, 'run')}.`,
    )
  const at = state.innings.indexOf(i)
  for (const e of state.entries)
    if (e.innings === at)
      for (const f of e.feats)
        if (f.what === 'a hat-trick')
          sentences.push(
            `${f.player === first?.player ? 'That included' : `${bowl(f.player)} took`} a hat-trick, completed with the wicket of ${bat(e.out!.player)}.`,
          )
  return sentences.join(' ')
}

export function cricketStory(setup: CricketSetup, events: readonly CricketEvent[]): Story | null {
  const state = deriveCricket(setup, events)
  if (!state.current) return null
  const name = (t: Team) => setup.teams[t].name
  const main = state.innings.filter((i) => !i.super)
  const [a, b] = main as [Innings, Innings | undefined]
  const { result } = state
  const scores = `${name(a.team)} made ${inningsWords(a)}${b ? ` and ${name(b.team)} ${inningsWords(b)}` : ''}`
  const opening = !result
    ? `${scores} so far.${chaseText(state) ? ` ${name(b!.team)} ${chaseText(state).replace('Need', 'need')}.` : ''}`
    : result.winner
      ? `${cricketHeadline(setup, state)}. ${scores}.`
      : result.by
        ? `The match between ${name('home')} and ${name('away')} ended with no result. ${scores}.`
        : `${name('home')} and ${name('away')} tied. ${scores}.`
  const extra = state.innings.filter((i) => i.super)
  return {
    headline: cricketHeadline(setup, state),
    paragraphs: [
      opening,
      ...main.map((i) => inningsStory(setup, state, i)),
      extra.length
        ? `The scores were level, so it went to a Super Over. ${extra.map((i) => `${name(i.team)} made ${inningsWords(i)}`).join(', then ')}.`
        : '',
    ].filter(Boolean),
  }
}

/** Runs by kind and so on, for both sides. Super Overs are left out. */
export function cricketStats(state: CricketState) {
  const row = (id: string, label: string, get: (i: Innings, balls: BallEntry[]) => number) => {
    const value = (t: Team) => {
      const i = sideInnings(state, t)
      const at = i && state.innings.indexOf(i)
      return i
        ? get(
            i,
            state.entries.filter((e) => e.innings === at),
          )
        : 0
    }
    return { id, label, values: { home: value('home'), away: value('away') } as PerTeam<number> }
  }
  const sum = (i: Innings, of: (b: Batter) => number) => i.batters.reduce((n, b) => n + of(b), 0)
  return [
    row('fours', 'Fours', (i) => sum(i, (b) => b.fours)),
    row('sixes', 'Sixes', (i) => sum(i, (b) => b.sixes)),
    row('dots', 'Dot balls', (_, balls) => balls.filter((e) => e.total === 0).length),
    row('extras', 'Extras', (i) => Object.values(i.extras).reduce((a, b) => a + b, 0)),
    row('rate', 'Runs an over', (i) => Number(rateText(i.runs, i.balls) || 0)),
    row('stand', 'Biggest partnership', (i) => Math.max(0, ...i.stands.map((s) => s.runs))),
  ]
}

const extrasText = ({ extras: x }: Innings) =>
  [
    [x.byes, 'b'],
    [x.legByes, 'lb'],
    [x.wides, 'wd'],
    [x.noBalls, 'nb'],
    [x.penalties, 'pen'],
  ]
    .filter(([n]) => n)
    .map(([n, what]) => `${what} ${n}`)
    .join(', ')

export function cricketExtras(setup: CricketSetup, state: CricketState): Report {
  return {
    tables: state.innings.flatMap((i) => {
      const name = `${setup.teams[i.team].name}${i.super ? ', Super Over' : ''}`
      const extras = Object.values(i.extras).reduce((a, b) => a + b, 0)
      return [
        {
          title: `${name} batting`,
          head: ['Batter', 'Out', 'Runs', 'Balls', 'Fours', 'Sixes'],
          rows: [
            ...i.batters.map((b) => [
              cricketer(setup, i.team, b.player),
              outText(setup, i, b),
              ...[b.runs, b.balls, b.fours, b.sixes].map(String),
            ]),
            ['Extras', extrasText(i), String(extras), '', '', ''],
            ['Total', overCount(i.balls), inningsText(i), '', '', ''],
          ],
        },
        {
          title: `${name} fall of wickets`,
          head: ['Wicket', 'Batter', 'Score', 'Over'],
          rows: i.falls.map((f) => [
            String(f.wicket),
            cricketer(setup, i.team, f.player),
            String(f.runs),
            oversText(f.balls),
          ]),
        },
        {
          title: `${setup.teams[opponent(i.team)].name}${i.super ? ', Super Over' : ''} bowling`,
          head: ['Bowler', 'Overs', 'Maidens', 'Runs', 'Wickets', 'Runs an over'],
          rows: i.bowlers.map((b) => [
            cricketer(setup, opponent(i.team), b.player),
            oversText(b.balls),
            ...[b.maidens, b.runs, b.wickets].map(String),
            rateText(b.runs, b.balls),
          ]),
        },
      ]
    }),
  }
}

/** The log in words, one line for each over. */
export function cricketFacts(setup: CricketSetup, events: readonly CricketEvent[]): string[] {
  const state = deriveCricket(setup, events)
  const { facts } = standingBalls(events)
  const say = (e: CricketFact) => describeCricket(setup, e, state)
  return [
    `Cricket, ${count(setup.settings.overs, 'over')} a side, between ${setup.teams.home.name} and ${setup.teams.away.name}.`,
    state.finished ? 'The match has finished.' : 'The match is still being played.',
    'Scores are runs, then wickets lost.',
    ...state.innings.flatMap((i, n) => {
      const balls = state.entries.filter((e) => e.innings === n)
      return [
        '',
        `${setup.teams[i.team].name}${i.super ? ', Super Over' : ''}, over by over:`,
        ...i.overs.map((o, k) => {
          const here = balls.filter((e) => e.over.startsWith(`${k}.`))
          const last = here.at(-1)!
          const bowler =
            last.bowler === null ? 'unknown' : cricketer(setup, opponent(i.team), last.bowler)
          return [
            `Over ${k + 1}`,
            `bowled by ${bowler}`,
            o.balls.join(' '),
            `score then ${last.runs} for ${last.wickets}`,
            ...here.filter((e) => e.out || e.feats.length).map((e) => `${e.over} ${say(e.event)}`),
          ].join(' | ')
        }),
      ]
    }),
    '',
    'Other entries:',
    ...facts
      .filter(
        (e) =>
          e.type === 'highlight' ||
          e.type === 'revise' ||
          e.type === 'penalty' ||
          e.type === 'leave',
      )
      .map(say),
  ]
}

export function cricketKnown(setup: CricketSetup, events: readonly CricketEvent[]): Known {
  const { entries, innings } = deriveCricket(setup, events)
  const scores = new Set<string>()
  for (const e of entries) scores.add(`${e.runs}-${e.wickets}`)
  for (const i of innings) {
    scores.add(`${i.runs}-${i.wickets}`)
    for (const b of i.bowlers) scores.add(`${b.wickets}-${b.runs}`)
  }
  return { scores, minutes: new Set(), figures: entries.map((e) => String(e.runs)) }
}
