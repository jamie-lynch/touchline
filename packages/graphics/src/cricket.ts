import {
  batterText,
  bowlerText,
  chaseText,
  cricketHeadline,
  cricketStats,
  inningsText,
  opponent,
  outText,
  overCount,
  oversText,
  cricketer,
  rateText,
  sideInnings,
  type CaptionCue,
  type CricketSetup,
  type CricketState,
  type FullCue,
  type Innings,
  type Team,
} from '@touchline/core'
import type { CaptionContent, FullContent } from './content.ts'

export interface CricketMatch {
  setup: CricketSetup
  state: CricketState
}

/** The side batting, with who is at each end. */
export interface InningsBug {
  kind: 'innings'
  shortName: string
  colour: string
  score: string
  overs: string
  batters: { name: string; runs: string; balls: string; facing: boolean }[]
  bowler: { name: string; figures: string } | null
  /** This over: . 1 4 W. */
  balls: string[]
  notes: string[]
}

const teams: Team[] = ['home', 'away']
const sentence = (text: string) => text[0]!.toUpperCase() + text.slice(1)

export function cricketBug({ setup, state }: CricketMatch): InningsBug {
  const { current: i, result } = state
  const team = setup.teams[i?.team ?? 'home']
  const shared = { kind: 'innings' as const, shortName: team.shortName, colour: team.colour }
  if (!i)
    return { ...shared, score: '', overs: '', batters: [], bowler: null, balls: [], notes: [] }
  const playing = !i.closed && !result
  const chase = chaseText(state)
  // The bowler leaves the log at the end of an over, and the last one stays up until the next.
  const last = i.overs.at(-1)
  const bowling = i.bowler ?? last?.bowler ?? null
  const figures = i.bowlers.find((b) => b.player === bowling)
  const rate = rateText(i.runs, i.balls)
  const fresh = i.bowler !== null && i.balls % 6 === 0 && i.balls === counted(last?.balls ?? [], i)
  return {
    ...shared,
    score: inningsText(i),
    overs: oversText(i.balls),
    batters: playing
      ? i.ends
          .flatMap((n, end) => (n === null ? [] : [{ n, facing: end === 0 }]))
          // They stay in the order they came in, and only the marker moves.
          .sort((a, b) => order(i, a.n) - order(i, b.n))
          .map(({ n, facing }) => {
            const b = i.batters.find((x) => x.player === n)!
            return {
              name: cricketer(setup, i.team, n),
              runs: batterText(b).replace('*', ''),
              balls: String(b.balls),
              facing,
            }
          })
      : [],
    bowler:
      playing && bowling !== null
        ? {
            name: cricketer(setup, opponent(i.team), bowling),
            figures: figures ? bowlerText(figures) : '0–0',
          }
        : null,
    balls: playing && last && !fresh ? last.balls : [],
    notes: result
      ? [cricketHeadline(setup, state)]
      : [
          ...(i.super ? ['Super Over'] : []),
          ...(i.freeHit && playing ? ['Free hit'] : []),
          ...(chase
            ? [chase]
            : i.closed
              ? [`Target ${i.runs + 1}`]
              : rate && !i.super
                ? [`Run rate ${rate}`]
                : []),
        ],
  }
}
const order = (i: Innings, n: number) => i.batters.findIndex((b) => b.player === n)
/** Balls in the innings once an over is done, so a new over can start with nothing shown. */
const counted = (balls: string[], i: Innings) =>
  balls.filter((b) => !/wd|nb/.test(b)).length >= 6 ? i.balls : -1

export function cricketCaption(
  { setup, state }: CricketMatch,
  cue: CaptionCue,
): CaptionContent | null {
  if (cue.type === 'name') return { kind: 'name', title: cue.name, detail: cue.role }
  const fact = state.facts.find((f) => f.id === cue.eventId)
  const batting = fact && state.sides.get(fact.id)
  if (!fact || !batting) return null
  const person = (t: Team, n: number) => ({
    kind: 'event' as const,
    colour: setup.teams[t].colour,
    // An unlisted player's number is already in their title.
    ...(setup.teams[t].squad.some((p) => p.number === n) && { number: n }),
    title: cricketer(setup, t, n),
  })
  if (fact.type === 'batter')
    return { ...person(batting, fact.player), detail: `In to bat for ${setup.teams[batting].name}` }
  const entry = state.byId.get(fact.id)
  if (!entry) return null
  const i = state.innings[entry.innings]!
  const score = `${setup.teams[batting].shortName} ${entry.runs}–${entry.wickets}`
  const bowled = entry.feats.find((f) => f.team !== batting)
  if (bowled) {
    const { wickets } = i.bowlers.find((b) => b.player === bowled.player)!
    return {
      ...person(bowled.team, bowled.player),
      detail:
        bowled.what === 'five wickets' && wickets === 5 ? 'Five wickets' : sentence(bowled.what),
      result: score,
    }
  }
  if (entry.out)
    return {
      ...person(batting, entry.out.player),
      detail: outText(setup, i, entry.out),
      result: `${entry.out.runs} from ${entry.out.balls}`,
    }
  const feat = entry.feats[0]
  if (feat) return { ...person(batting, feat.player), detail: feat.what, result: score }
  const { runs, boundary } = entry.event
  if (!boundary || entry.batter === null) return null
  return {
    ...person(batting, entry.batter),
    detail: runs === 6 ? 'Six' : 'Four',
    result: score,
  }
}

/** More rows than this can't be read. */
const MOST_ROWS = 11

export function cricketFull({ setup, state }: CricketMatch, cue: FullCue): FullContent {
  const { current } = state
  const phase = state.finished ? 'Final' : current?.super ? 'Super Over' : ''
  if (cue.type === 'lineup') {
    const { name, shortName, colour, squad, starters } = setup.teams[cue.team]
    return {
      kind: 'lineup',
      team: { name, shortName, colour },
      starters: starters.map((n) => squad.find((p) => p.number === n)!),
      bench: squad.filter((p) => !starters.includes(p.number)),
    }
  }
  if (cue.type === 'batting') {
    const i = sideInnings(state, cue.team)
    const { name, colour } = setup.teams[cue.team]
    return {
      kind: 'table',
      title: name,
      colour,
      phase: i ? `${inningsText(i)} (${overCount(i.balls)})` : '',
      heads: ['Runs', 'Balls'],
      rows: (i?.batters ?? []).slice(0, MOST_ROWS).map((b) => ({
        mark: String(i!.batters.indexOf(b) + 1),
        name: cricketer(setup, cue.team, b.player),
        detail: outText(setup, i!, b),
        values: [String(b.runs), String(b.balls)],
      })),
      empty: 'Yet to bat',
    }
  }
  if (cue.type === 'bowling') {
    const i = sideInnings(state, opponent(cue.team))
    const { name, colour } = setup.teams[cue.team]
    return {
      kind: 'table',
      title: `${name} bowling`,
      colour,
      phase: '',
      heads: ['Overs', 'Maidens', 'Runs', 'Wickets'],
      rows: (i?.bowlers ?? []).slice(0, MOST_ROWS).map((b) => ({
        mark: '',
        name: cricketer(setup, cue.team, b.player),
        detail: '',
        values: [oversText(b.balls), ...[b.maidens, b.runs, b.wickets].map(String)],
      })),
      empty: 'Yet to bowl',
    }
  }
  const lead = setup.teams[state.result?.winner ?? current?.team ?? 'home']
  if (cue.type === 'timeline') {
    const stands = current?.stands ?? []
    return {
      kind: 'table',
      title: 'Partnerships',
      colour: setup.teams[current?.team ?? 'home'].colour,
      phase: current ? `${setup.teams[current.team].name} ${inningsText(current)}` : '',
      heads: ['Runs', 'Balls'],
      rows: stands.slice(0, MOST_ROWS).map((s, n) => ({
        mark: String(n + 1),
        name: s.batters.map((b) => cricketer(setup, current!.team, b)).join(' and '),
        detail: '',
        values: [String(s.runs), String(s.balls)],
      })),
      empty: 'Nobody has batted yet',
    }
  }
  if (cue.type === 'stats') {
    const side = (t: Team) => {
      const { name, shortName, colour } = setup.teams[t]
      const i = sideInnings(state, t)
      // Written with a hyphen so that it gets the room a two-part score needs.
      return { name, shortName, colour, score: i ? inningsText(i).replace('–', '-') : '' }
    }
    return {
      kind: 'stats',
      phase,
      teams: { home: side('home'), away: side('away') },
      rows: cricketStats(state)
        .filter((s) => s.values.home + s.values.away > 0)
        .map(({ id, label, values: { home, away } }) => {
          const say = (n: number) => (id === 'rate' ? n.toFixed(2) : String(n))
          return { label, home: say(home), away: say(away), share: home / (home + away) }
        }),
    }
  }
  return {
    kind: 'table',
    title: state.result
      ? sentence(cricketHeadline(setup, state))
      : state.current?.super
        ? 'Super Over'
        : 'Score',
    colour: lead.colour,
    phase: state.result ? '' : chaseText(state),
    heads: ['Overs', 'Score'],
    rows: state.innings.length
      ? state.innings.slice(-6).map((i) => ({
          mark: setup.teams[i.team].shortName,
          name: setup.teams[i.team].name,
          detail: i.super ? 'Super Over' : '',
          values: [oversText(i.balls), inningsText(i)],
        }))
      : teams.map((t) => ({
          mark: setup.teams[t].shortName,
          name: setup.teams[t].name,
          detail: 'yet to bat',
          values: ['', ''],
        })),
    empty: '',
  }
}
