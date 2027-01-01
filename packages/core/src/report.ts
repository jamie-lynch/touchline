import { z } from 'zod'
import { applyCorrections } from './corrections.ts'
import { describeEvent } from './describe.ts'
import { opponent, type EventOf, type MatchEvent, type PerTeam, type Team } from './events.ts'
import { formatMinute, resultText, sideScore, type Standing } from './format.ts'
import { shirt, sportOf, type MatchSetup } from './match.ts'
import type { Period, Sport } from './sports.ts'
import { deriveMatch, possessionShare, type MatchState, type TimelineEntry } from './state.ts'

/** A report someone has edited or had written. Until then it is worked out from the log. */
export const savedReport = z.strictObject({
  text: z.string().max(50_000),
  /** Last entry in the log when it was written. */
  seq: z.int().nonnegative(),
  /** Words and figures that aren't in the log, but which someone has said are right. */
  accepted: z.array(z.string().max(200)).max(500),
})
export type SavedReport = z.infer<typeof savedReport>

/** The prose, whoever wrote it. Scorers and stats are always added from the log. */
export interface Story {
  headline: string
  paragraphs: string[]
}

const teams: Team[] = ['home', 'away']

/** Player's name, or their number if they aren't in the squad. Empty if nobody was entered. */
export function playerName(setup: MatchSetup, team: Team, player: number | undefined): string {
  if (player === undefined) return ''
  return setup.teams[team].squad.find((p) => p.number === player)?.name ?? `Number ${shirt(player)}`
}

/** Scores that counted for a team, grouped by kind: "Tries: Reid 10', 79'". */
export function scorers(
  setup: MatchSetup,
  state: MatchState,
  team: Team,
): { label: string; names: string }[] {
  const sport = sportOf(setup)
  if (sport.highScoring) return pointTotals(setup, sport, state, team)
  if (sport.goalPoints) return totals(setup, sport, state, team)
  return Object.entries(sport.scores).flatMap(([id, kind]) => {
    const by = kind.creditsOpponent ? opponent(team) : team
    const minutes = new Map<string, string[]>()
    for (const { event } of state.timeline) {
      if (event.type !== 'score' || event.kind !== id || event.team !== by) continue
      const name = playerName(setup, by, event.player)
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

/** Everyone's points, most first: "Reid 22, Dunn 14". */
function pointTotals(setup: MatchSetup, sport: Sport, state: MatchState, team: Team) {
  const names = playerPoints(setup, sport, state, team).map(
    (p) => `${p.name || 'Unnamed'} ${p.points}`,
  )
  return names.length ? [{ label: 'Points', names: names.join(', ') }] : []
}

/** Points for each player, most first, in the periods given or the whole match. */
function playerPoints(
  setup: MatchSetup,
  sport: Sport,
  state: MatchState,
  team: Team,
  periods?: readonly string[],
) {
  const by = new Map<string, number>()
  for (const { event: e } of state.timeline)
    if (e.type === 'score' && e.team === team && (!periods || periods.includes(e.period!))) {
      const name = playerName(setup, team, e.player)
      by.set(name, (by.get(name) ?? 0) + sport.scores[e.kind]!.points)
    }
  return [...by].map(([name, points]) => ({ name, points })).sort((a, b) => b.points - a.points)
}

/** Points by one side with none in reply. */
export interface ScoringRun {
  team: Team
  points: number
  /** The score that finished it. */
  last: TimelineEntry
}
/** Shorter runs than this happen all the time. */
const RUN = 8
export function scoringRuns(setup: MatchSetup, state: MatchState): ScoringRun[] {
  const sport = sportOf(setup)
  const runs: ScoringRun[] = []
  for (const entry of state.timeline) {
    const { event: e } = entry
    if (e.type !== 'score') continue
    const { points } = sport.scores[e.kind]!
    const run = runs.at(-1)
    if (run?.team === e.team) Object.assign(run, { points: run.points + points, last: entry })
    else runs.push({ team: e.team, points, last: entry })
  }
  return runs.filter((r) => r.points >= RUN)
}

/** What each side scored in each period that has started. */
export function periodScores(setup: MatchSetup, state: MatchState) {
  const sport = sportOf(setup)
  return sport.periods
    .filter((p) => p.id in state.periodLengths && !p.shootout)
    .map((period) => {
      const score: PerTeam<number> = { home: 0, away: 0 }
      for (const { event: e } of state.timeline)
        if (e.type === 'score' && e.period === period.id) {
          const kind = sport.scores[e.kind]!
          score[kind.creditsOpponent ? opponent(e.team) : e.team] += kind.points
        }
      return { period, score }
    })
}

/** Scorers in Gaelic games, by how much each scored: "Reid 1-4 (0-2f), Dunn 0-3". */
function totals(setup: MatchSetup, sport: Sport, state: MatchState, team: Team) {
  const players = new Map<string, { goals: number; points: number; frees: number }>()
  const own: string[] = []
  for (const { event: e } of state.timeline) {
    if (e.type !== 'score') continue
    const kind = sport.scores[e.kind]!
    if (kind.creditsOpponent) {
      if (e.team !== team)
        own.push(
          `${playerName(setup, e.team, e.player)} ${formatMinute(sport, e.period, e.clockMs)}`.trim(),
        )
      continue
    }
    if (e.team !== team) continue
    const name = playerName(setup, team, e.player) || 'Unnamed'
    const total = players.get(name) ?? { goals: 0, points: 0, frees: 0 }
    if (kind.points === sport.goalPoints) total.goals++
    else total.points += kind.points
    if (kind.free) total.frees += kind.points
    players.set(name, total)
  }
  const worth = (t: { goals: number; points: number }) => t.goals * sport.goalPoints! + t.points
  const names = [...players]
    .toSorted(([, a], [, b]) => worth(b) - worth(a))
    .map(([n, t]) => `${n} ${t.goals}-${t.points}${t.frees ? ` (0-${t.frees}f)` : ''}`)
  return [
    ...(names.length ? [{ label: 'Scorers', names: names.join(', ') }] : []),
    ...(own.length
      ? [{ label: own.length === 1 ? 'Own goal' : 'Own goals', names: own.join(', ') }]
      : []),
  ]
}

/** The whole report as Markdown, written from sentence templates. Empty if nothing has started. */
export function writeReport(setup: MatchSetup, events: readonly MatchEvent[]): string {
  const story = tellStory(setup, events)
  return story ? layOut(setup, events, story) : ''
}

/** Puts a headline and paragraphs together with the date, scorers and stats from the log. */
export function layOut(setup: MatchSetup, events: readonly MatchEvent[], story: Story): string {
  const state = deriveMatch(setup, events)
  const { home, away } = setup.teams
  const share = possessionShare(state)
  const stats = [
    ...state.stats
      .filter((s) => s.values.home || s.values.away)
      .map((s) => [s.label, ...teams.map((t) => `${s.values[t]}${s.unit ?? ''}`)]),
    ...(share ? [['Possession', `${share.home}%`, `${share.away}%`]] : []),
  ]
  const lists = teams.flatMap((t) => {
    const list = scorers(setup, state, t).map((s) =>
      // The heading above says so already.
      s.label === 'Scorers' || s.label === 'Points' ? s.names : `${s.label}: ${s.names}`,
    )
    return list.length ? [`**${plain(setup.teams[t].name)}** ${plain(list.join('. '))}.`] : []
  })
  return [
    `# ${plain(story.headline)}`,
    `*${sportOf(setup).name}, ${longDate(events)}*`,
    ...story.paragraphs.map(plain),
    ...(lists.length ? ['## Scorers', ...lists] : []),
    ...(stats.length
      ? [
          '## Team stats',
          [
            `| | ${cell(home.name)} | ${cell(away.name)} |`,
            '| --- | --- | --- |',
            ...stats.map((r) => `| ${r.join(' | ')} |`),
          ].join('\n'),
        ]
      : []),
  ]
    .join('\n\n')
    .concat('\n')
}

/** Names are typed by people, so nothing in them may turn into formatting. */
const plain = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\*_`<[\]#]/g, '\\$&')
const cell = (text: string) => plain(text).replace(/\|/g, '\\|')

const longDate = (events: readonly MatchEvent[]) =>
  new Date(events[0]!.at).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })

interface Moment {
  event: EventOf<'score' | 'card'>
  before: Standing
  after: Standing
  /** What followed it, as a conversion follows a try. */
  follow?: EventOf<'score'>
  secondCard?: boolean
}

const nil: Standing = { score: { home: 0, away: 0 }, goals: { home: 0, away: 0 } }

/** Scores and cards in match order, with a score and its follow-up as one. */
function moments(setup: MatchSetup, state: MatchState): Moment[] {
  const sport = sportOf(setup)
  const found: Moment[] = []
  let before = nil
  for (const { event, score, goals, secondCard } of state.timeline) {
    const after = { score, goals }
    if (event.type === 'sub' || event.type === 'foul') continue
    const follows = event.type === 'score' ? sport.scores[event.kind]!.follows : undefined
    const last = found.findLast((m) => m.event.type === 'score')
    if (
      event.type === 'score' &&
      last?.event.type === 'score' &&
      follows?.includes(last.event.kind) &&
      last.event.team === event.team &&
      !last.follow
    ) {
      last.follow = event
      last.after = after
    } else found.push({ event, before, after, secondCard })
    before = after
  }
  return found
}

function tellStory(setup: MatchSetup, events: readonly MatchEvent[]): Story | null {
  const sport = sportOf(setup)
  const state = deriveMatch(setup, events)
  const played = sport.periods.filter((p) => p.id in state.periodLengths)
  if (played.length === 0) return null
  const all = moments(setup, state)
  const timed = played.filter((p) => !p.shootout)
  const scoreAfter = (p: Period) => {
    const upto = sport.periods.slice(0, sport.periods.indexOf(p) + 1).map((x) => x.id)
    return all.findLast((m) => upto.includes(m.event.period!))?.after ?? nil
  }

  const paragraphs = [opening(setup, state, timed, scoreAfter)]
  for (const p of timed) {
    if (sport.highScoring) {
      paragraphs.push(periodStory(setup, state, p, scoreAfter(p), p === timed.at(-1)))
      continue
    }
    const here = all.filter((m) => m.event.period === p.id)
    const said = here.map((m) => sentence(setup, m, all)).filter(Boolean)
    const minor = overTheBar(setup, here)
    if (minor) said.push(minor)
    const over = !state.clock.open || state.clock.period !== p.id
    if (!here.some((m) => m.event.type === 'score'))
      said.push(`There ${over ? 'was' : 'has been'} no score in ${p.phrase}.`)
    // The last score of the match is in the opening line already.
    if (over && p !== timed.at(-1))
      said.push(`${standing(setup, scoreAfter(p))} at ${p.breakName}.`)
    paragraphs.push(said.join(' '))
  }
  if (state.shootout) paragraphs.push(shootout(setup, events, state))
  return {
    headline: headlineScore(setup, state),
    paragraphs: paragraphs.filter(Boolean),
  }
}

/** One period of a game with too many scores to tell one by one. */
function periodStory(
  setup: MatchSetup,
  state: MatchState,
  p: Period,
  after: Standing,
  latest: boolean,
): string {
  const sport = sportOf(setup)
  const name = (t: Team) => setup.teams[t].name
  const { score } = periodScores(setup, state).find((x) => x.period === p)!
  const over = !state.clock.open || state.clock.period !== p.id
  const side = leader({ score })
  const big = side ? Math.max(score.home, score.away) : score.home
  const small = side ? Math.min(score.home, score.away) : score.away
  const title = `${p.phrase[0]!.toUpperCase()}${p.phrase.slice(1)}`
  const said = [
    !over
      ? `${title} stands at ${big}–${small}${side ? ` to ${name(side)}` : ''}.`
      : side
        ? `${name(side)} won ${p.phrase} ${big}–${small}.`
        : `${title} was shared ${big}–${small}.`,
  ]
  for (const r of scoringRuns(setup, state).filter((r) => r.last.event.period === p.id)) {
    const minute = ordinal(parseInt(formatMinute(sport, p.id, r.last.event.clockMs)))
    said.push(
      `${name(r.team)} scored ${r.points} points in a row up to the ${minute} minute, making it ${result(setup, r.last)}.`,
    )
  }
  const best = teams
    .flatMap((t) => playerPoints(setup, sport, state, t, [p.id]).map((x) => ({ ...x, t })))
    .filter((x) => x.name)
    .sort((a, b) => b.points - a.points)
  if (best[0] && best[0].points >= 5 && best[0].points > (best[1]?.points ?? 0))
    said.push(`${best[0].name} had ${best[0].points} of ${possessive(name(best[0].t))} points.`)
  for (const t of state.timeline)
    if (t.fouledOut && t.event.type === 'foul' && t.event.period === p.id)
      said.push(
        `${playerName(setup, t.event.team, t.event.player)} was out of the game on fouls for ${name(t.event.team)} in the ${ordinal(parseInt(formatMinute(sport, p.id, t.event.clockMs)))} minute.`,
      )
  // After the first period, the lead is the score already given.
  if (over && !latest && p !== sport.periods[0])
    said.push(`${standing(setup, after)} at ${p.breakName}.`)
  return said.join(' ')
}

/** Harbour 24–19 Northgate, or Harbour 1-12 Northgate 0-13. */
export function headlineScore(setup: MatchSetup, standing: Standing): string {
  const sport = sportOf(setup)
  const { home, away } = setup.teams
  if (!sport.goalPoints) return `${home.name} ${resultText(sport, standing)} ${away.name}`
  return `${home.name} ${sideScore(sport, standing, 'home')} ${away.name} ${sideScore(sport, standing, 'away')}`
}

/** Points are too many to tell one by one, so each period gets a count of them. */
function overTheBar(setup: MatchSetup, here: Moment[]): string {
  const sport = sportOf(setup)
  const sum: PerTeam<number> = { home: 0, away: 0 }
  for (const { event: e } of here)
    if (e.type === 'score' && sport.scores[e.kind]!.minor)
      sum[e.team] += sport.scores[e.kind]!.points
  const most = sum.away > sum.home ? 'away' : 'home'
  const least = opponent(most)
  if (sum[most] === 0) return ''
  const name = (t: Team) => setup.teams[t].name
  return `Over the bar, ${name(most)} scored ${counted(sum[most], 'point')} and ${name(least)} ${sum[least] || 'none'}.`
}
const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

const leader = ({ score: s }: Pick<Standing, 'score'>): Team | null =>
  s.home === s.away ? null : s.home > s.away ? 'home' : 'away'
/** Leading side first, as it is said aloud. */
const result = (setup: MatchSetup, s: Standing) => {
  const sport = sportOf(setup)
  // "1-8 to 1-8" is hard to take in, though 2-5 to 1-8 is level too and needs both.
  if (sport.goalPoints && !leader(s) && s.goals.home === s.goals.away)
    return `${sideScore(sport, s, 'home')} each`
  return resultText(sport, s, leader(s) ?? 'home')
}

function standing(setup: MatchSetup, s: Standing): string {
  const t = leader(s)
  return t ? `${setup.teams[t].name} led ${result(setup, s)}` : `It was ${result(setup, s)}`
}

function opening(
  setup: MatchSetup,
  state: MatchState,
  timed: Period[],
  scoreAfter: (p: Period) => Standing,
): string {
  const { winner, finished } = state
  const name = (t: Team) => setup.teams[t].name
  const ahead = leader(state)
  if (!finished) {
    const last = timed.at(-1)
    const when = state.clock.open ? `in ${last?.phrase}` : `at ${last?.breakName}`
    return ahead
      ? `${name(ahead)} lead ${name(opponent(ahead))} ${result(setup, state)} ${when}.`
      : `${name('home')} and ${name('away')} are level at ${result(setup, state)} ${when}.`
  }
  if (!winner || winner === 'draw')
    return `${name('home')} and ${name('away')} drew ${result(setup, state)}.`
  const beat = `${name(winner)} beat ${name(opponent(winner))}`
  if (!ahead) {
    const s = state.shootout!
    const way = shootoutName(setup).includes('penalty') ? 'on penalties' : 'in a shoot-out'
    const kicks = kicksText({ home: s.home.scored, away: s.away.scored })
    return `${beat} ${kicks} ${way} after a ${result(setup, state)} draw.`
  }
  const extra = timed.some((p) => p.extra)
    ? ` after ${sportOf(setup).extraName ?? 'extra time'}`
    : ''
  const interval = timed.length > 1 ? timed.find((p) => p.breakShort === 'HT') : undefined
  const half = interval && scoreAfter(interval)
  const behind = half && leader(half) === opponent(winner)
  const back = behind ? `, having trailed ${result(setup, half)} at ${interval!.breakName}` : ''
  return `${beat} ${result(setup, state)}${extra}${back}.`
}

/** One score or card. Empty for a card better left to the list of bookings. */
function sentence(setup: MatchSetup, m: Moment, all: Moment[]): string {
  const sport = sportOf(setup)
  const { event: e, before, after } = m
  const who = playerName(setup, e.team, e.player)
  const added = formatMinute(sport, e.period, e.clockMs)
  const when = added.includes('+')
    ? `in added time (${added})`
    : `in the ${ordinal(parseInt(added))} minute`
  if (e.type === 'card') {
    const side = setup.teams[e.team].name
    const off = who ? `${who} was sent off for ${side}` : `${side} had a player sent off`
    const card = sport.cards[e.kind]!
    if (m.secondCard) return `${off} ${when} after a ${secondCardName(sport)}.`
    if (card.off === 'match') return `${off} ${when}.`
    return who
      ? `${who} was ${card.phrase} for ${side} ${when}.`
      : `${side} had a player ${card.phrase} ${when}.`
  }

  const kind = sport.scores[e.kind]!
  if (kind.minor) return ''
  const team = kind.creditsOpponent ? opponent(e.team) : e.team
  const was = leader(before)
  const now = leader(after)
  const text = result(setup, after)
  // "Cut the lead to 1-12 to 0-13" would be hard to follow, so it says how many points.
  const lead = sport.goalPoints
    ? counted(Math.abs(after.score.home - after.score.away), 'point')
    : text
  const effect = !now
    ? `levelled the score at ${text}`
    : now !== team
      ? `cut the lead to ${lead}`
      : was === team
        ? `stretched ${possessive(setup.teams[team].name)} lead to ${lead}`
        : `put ${setup.teams[team].name} ${text} ahead`

  const label = kind.label.toLowerCase()
  const article = /^[aeiou]/.test(label) ? 'an' : 'a'
  const by = m.follow && playerName(setup, e.team, m.follow.player)
  const verb = m.follow && sport.scores[m.follow.kind]!.pastVerb
  if (who && !kind.creditsOpponent) {
    const earlier = all
      .slice(0, all.indexOf(m))
      .filter(
        ({ event: x }) =>
          x.type === 'score' && x.kind === e.kind && x.team === e.team && x.player === e.player,
      ).length
    const what = earlier ? `a ${ordinal(earlier + 1, true)} ${label}` : `${article} ${label}`
    const then = !m.follow ? '' : by ? `, ${verb} by ${by}` : `, ${verb}`
    return `${who} ${effect} with ${what} ${when}${then}.`
  }
  const what = `${article} ${label}${who && ` by ${who}`}`
  const then = !m.follow ? '' : by ? `, ${verb} by ${by},` : `, ${verb},`
  return `${what[0]!.toUpperCase()}${what.slice(1)}${then} ${effect} ${when}.`
}

const shootoutName = (setup: MatchSetup) =>
  sportOf(setup)
    .periods.find((p) => p.shootout)!
    .label.toLowerCase()
/** More kicks scored first. */
const kicksText = (s: PerTeam<number>) => `${Math.max(s.home, s.away)}–${Math.min(s.home, s.away)}`

function shootout(setup: MatchSetup, events: readonly MatchEvent[], state: MatchState): string {
  const kicks = applyCorrections(sportOf(setup), events).facts.filter((e) => e.type === 'shootout')
  const { home, away } = state.shootout!
  const score = { home: home.scored, away: away.scored }
  const t = leader({ score })
  const missed = teams.flatMap((side) => {
    const misses = kicks.filter((k) => k.team === side && !k.scored)
    const names = misses.map((k) => playerName(setup, side, k.player)).filter(Boolean)
    if (misses.length === 0) return []
    return [
      `${names.length === misses.length ? list(names) : plural(misses.length)} missed for ${setup.teams[side].name}`,
    ]
  })
  const now = !state.finished
    ? `The ${shootoutName(setup)} stands at ${score.home}–${score.away}.`
    : t
      ? `${setup.teams[t].name} won the ${shootoutName(setup)} ${kicksText(score)}.`
      : `The ${shootoutName(setup)} finished ${kicksText(score)}.`
  if (missed.length === 0) return now
  const line = missed.join(', and ')
  return `${now} ${line[0]!.toUpperCase()}${line.slice(1)}.`
}

/** What a player's second card is called when it means a red. */
export const secondCardName = (sport: Sport) =>
  sport.cards.black ? 'second card' : 'second yellow card'

const plural = (n: number) => (n === 1 ? 'one player' : `${n} players`)
const possessive = (name: string) => (name.endsWith('s') ? `${name}’` : `${name}’s`)
const list = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

function ordinal(n: number, inWords = false): string {
  const words = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth']
  if (inWords && words[n]) return words[n]
  const teen = n % 100 > 10 && n % 100 < 14
  return `${n}${(!teen && ['th', 'st', 'nd', 'rd'][n % 10]) || 'th'}`
}

/** Everything the log says that a writer could use, in plain lines. */
export function reportFacts(setup: MatchSetup, events: readonly MatchEvent[]): string {
  const sport = sportOf(setup)
  const state = deriveMatch(setup, events)
  const { facts } = applyCorrections(sport, events)
  const order = (p: string | null) => sport.periods.findIndex((x) => x.id === p)
  const scoreAfter = new Map(state.timeline.map((t) => [t.event.id, t]))
  const lines = facts
    .filter((e) =>
      ['period', 'score', 'card', 'foul', 'sub', 'shootout', 'highlight'].includes(e.type),
    )
    .toSorted((a, b) => order(a.period) - order(b.period) || a.clockMs - b.clockMs || a.seq - b.seq)
    .map((e) => {
      const entry = scoreAfter.get(e.id)
      return [
        formatMinute(sport, e.period, e.clockMs),
        'team' in e && e.team && setup.teams[e.team].name,
        describeEvent(setup, e),
        entry?.secondCard && `${secondCardName(sport)}, so sent off`,
        entry?.fouledOut && 'out of the game on fouls',
        entry?.event.type === 'score' && `score now ${resultText(sport, entry)}`,
      ]
        .filter(Boolean)
        .join(' | ')
    })
  return [
    `Home team: ${setup.teams.home.name}`,
    `Away team: ${setup.teams.away.name}`,
    state.finished ? 'The match has finished.' : 'The match is still being played.',
    'Scores are given home team first.',
    ...(sport.goalPoints
      ? [
          `They are goals and points: 1-12 is one goal and 12 points. A goal is worth ${sport.goalPoints} points.`,
        ]
      : []),
    '',
    'What happened, in order:',
    ...lines,
    '',
    'A plain report of the same match:',
    writeReport(setup, events),
  ].join('\n')
}

/** Something in a report that the log doesn't back up. */
export interface Doubt {
  /** Exactly as written, so it can be found. */
  text: string
  kind: 'score' | 'minute' | 'figure' | 'name'
}

/**
 * Finds scores, minutes, figures and names that aren't in the log. It checks that each one exists,
 * not that the sentence around it is true, so it can't replace reading the report.
 */
export function checkReport(
  setup: MatchSetup,
  events: readonly MatchEvent[],
  text: string,
): Doubt[] {
  if (events.length === 0) return []
  const sport = sportOf(setup)
  const state = deriveMatch(setup, events)
  const { facts } = applyCorrections(sport, events)
  const known = reportFacts(setup, events)
  const found = new Map<string, Doubt & { at: number }>()
  const doubt = (kind: Doubt['kind'], what: string, at: number) => {
    if (!found.has(what)) found.set(what, { text: what, kind, at })
  }
  /** Blanks out what has been dealt with, keeping everything else where it was. */
  let rest = text.replace(/\\(.)/g, ' $1').replace(/\r/g, ' ')
  const take = (pattern: RegExp, check: (m: RegExpMatchArray) => void) => {
    rest = rest.replace(pattern, (...args) => {
      const m = args.slice(
        0,
        args.findIndex((a) => typeof a === 'number'),
      ) as RegExpMatchArray
      m.index = args.find((a) => typeof a === 'number')
      check(m)
      return ' '.repeat(m[0].length)
    })
  }

  const scores = new Set(['0-0'])
  for (const entry of state.timeline) {
    scores.add(`${entry.score.home}-${entry.score.away}`)
    // 1-12 is one side's score in Gaelic games, so each side's is checked by itself.
    if (sport.goalPoints) for (const t of teams) scores.add(sideScore(sport, entry, t))
  }
  // Each quarter has a score of its own, and which a report may give.
  if (sport.highScoring)
    for (const { score } of periodScores(setup, state)) scores.add(`${score.home}-${score.away}`)
  // So are the players' own totals, such as "Reid 1-4 (0-2f)".
  if (sport.goalPoints)
    for (const t of teams)
      for (const s of scorers(setup, state, t))
        for (const [total] of s.names.matchAll(/\d+-\d+/g)) scores.add(total)
  const kicks = { home: 0, away: 0 }
  for (const e of facts)
    if (e.type === 'shootout') {
      if (e.scored) kicks[e.team]++
      scores.add(`${kicks.home}-${kicks.away}`)
    }
  // Either way round, because the winner's score is often said first.
  take(/(?<![\d+])(\d{1,3})(?:\s?[-–—]\s?| to )(\d{1,3})(?![\d'’])/g, (m) => {
    if (!scores.has(`${m[1]}-${m[2]}`) && !scores.has(`${m[2]}-${m[1]}`))
      doubt('score', m[0], m.index!)
  })

  const minutes = new Set(
    facts.filter((e) => e.period).map((e) => formatMinute(sport, e.period, e.clockMs).slice(0, -1)),
  )
  take(/(\d{1,3}(?:\+\d{1,2})?)(?:['’′](?!\p{L})|(?:st|nd|rd|th)?[- ]minute\b)/gu, (m) => {
    if (!minutes.has(m[1]!)) doubt('minute', m[0], m.index!)
  })

  const figures = new Set(known.match(/\d+/g))
  for (const p of sport.periods) figures.add(String((p.startMs + p.lengthMs) / 60_000))
  figures.add(String(sport.playersPerSide))
  take(/\d+(?:st|nd|rd|th|%)?/g, (m) => {
    if (!figures.has(String(parseInt(m[0])))) doubt('figure', m[0], m.index!)
  })

  // A squad player only counts if the log has them doing something.
  const names = new Set(words(known).map(fold))
  const isName = (w: string) => /^\p{Lu}/u.test(w)
  const pattern = /\p{L}[\p{L}\p{M}'’-]*/gu
  let run: { from: number; to: number } | null = null
  const end = () => {
    if (run) doubt('name', rest.slice(run.from, run.to), run.from)
    run = null
  }
  for (const m of rest.matchAll(pattern)) {
    const word = m[0].replace(/['’-]+$/, '')
    const base = fold(word)
    const starts = /(?:^|[.!?:|\n]["”’)*]*)[\s*#>"“‘(|-]*$/.test(rest.slice(0, m.index))
    const fine = !isName(word) || names.has(base) || (starts && openers.has(base))
    if (fine) end()
    else if (run && /^[ .]+$/.test(rest.slice(run.to, m.index)) && !starts)
      run.to = m.index + word.length
    else {
      end()
      run = { from: m.index, to: m.index + word.length }
    }
  }
  end()
  return [...found.values()].sort((a, b) => a.at - b.at).map(({ at: _, ...d }) => d)
}

const words = (text: string) => text.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? []
const fold = (word: string) => word.toLowerCase().replace(/’/g, "'").replace(/'s?$/, '')

/** Words that often begin a sentence. Any other capital letter there might be a made-up name. */
const openers = new Set(
  `a about above across added after again against ahead all almost already also although always an
  and another any around as at away back barely because before behind being below best between beyond
  both but by chances clearly coming considering defeat defence deep despite discipline down during
  each earlier early either eight eleven even eventually every extra few final finally first five for
  four from full further given goals going great half halfway hardly having heading here his how
  however i if immediately in indeed inside instead into it its just kicking last late later leading
  less level little long many meanwhile midway moments more most much near nearly needing neither
  never next nine no nobody none nor not nothing now of off on once one only opening or other our
  out over penalties play playing points possession rather reduced restored right scores scoring
  second seven several she short shortly since six so some soon still straight such ten that the
  their then there they third this those though three through throughout time to together too
  towards trailing twelve twice two under undeterred until up victory visitors was we well were
  what whatever when where whether which while who whoever why winning with within without yet
  you he hosts home`.split(/\s+/),
)
