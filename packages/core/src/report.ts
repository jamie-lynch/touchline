import { z } from 'zod'
import { applyCorrections } from './corrections.ts'
import { describeEvent } from './describe.ts'
import { opponent, type EventOf, type MatchEvent, type Team } from './events.ts'
import { formatClock, formatMinute } from './format.ts'
import { settingsOf, sportOf, type MatchSetup } from './match.ts'
import type { Period } from './sports.ts'
import { deriveMatch, possessionShare, type MatchState, type PerTeam } from './state.ts'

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
  return setup.teams[team].squad.find((p) => p.number === player)?.name ?? `Number ${player}`
}

/** Scores that counted for a team, grouped by kind: "Tries: Reid 10', 79'". */
export function scorers(
  setup: MatchSetup,
  state: MatchState,
  team: Team,
): { label: string; names: string }[] {
  const sport = sportOf(setup)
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
      .map((s) => [s.label, s.values.home, s.values.away]),
    ...(share ? [['Possession', `${share.home}%`, `${share.away}%`]] : []),
  ]
  const lists = teams.flatMap((t) => {
    const list = scorers(setup, state, t).map((s) => `${s.label}: ${s.names}`)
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
  before: PerTeam<number>
  after: PerTeam<number>
  /** What followed it, as a conversion follows a try. */
  follow?: EventOf<'score'>
  secondYellow?: boolean
}

/** Scores and cards in match order, with a score and its follow-up as one. */
function moments(setup: MatchSetup, state: MatchState): Moment[] {
  const sport = sportOf(setup)
  const found: Moment[] = []
  let before: PerTeam<number> = { home: 0, away: 0 }
  for (const { event, score, secondYellow } of state.timeline) {
    if (event.type === 'sub') continue
    const follows = event.type === 'score' && sport.scores[event.kind]!.follows
    const last = found.findLast((m) => m.event.type === 'score')
    if (
      event.type === 'score' &&
      last?.event.type === 'score' &&
      last.event.kind === follows &&
      last.event.team === event.team &&
      !last.follow
    ) {
      last.follow = event
      last.after = score
    } else found.push({ event, before, after: score, secondYellow })
    before = score
  }
  return found
}

function tellStory(setup: MatchSetup, events: readonly MatchEvent[]): Story | null {
  const sport = sportOf(setup)
  const state = deriveMatch(setup, events)
  const played = sport.periods.filter((p) => p.id in state.periodLengths)
  if (played.length === 0) return null
  const { home, away } = setup.teams
  const all = moments(setup, state)
  const timed = played.filter((p) => !p.shootout)
  const scoreAfter = (p: Period) => {
    const upto = sport.periods.slice(0, sport.periods.indexOf(p) + 1).map((x) => x.id)
    return all.findLast((m) => upto.includes(m.event.period!))?.after ?? { home: 0, away: 0 }
  }

  const paragraphs = [opening(setup, state, timed, scoreAfter)]
  for (const p of timed) {
    const here = all.filter((m) => m.event.period === p.id)
    const said = here.map((m) => sentence(setup, m, all)).filter(Boolean)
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
    headline: `${home.name} ${state.score.home}–${state.score.away} ${away.name}`,
    paragraphs: paragraphs.filter(Boolean),
  }
}

const leader = (s: PerTeam<number>): Team | null =>
  s.home === s.away ? null : s.home > s.away ? 'home' : 'away'
/** Leading side first, as it is said aloud. */
const result = (s: PerTeam<number>) => `${Math.max(s.home, s.away)}–${Math.min(s.home, s.away)}`

function standing(setup: MatchSetup, s: PerTeam<number>): string {
  const t = leader(s)
  return t ? `${setup.teams[t].name} led ${result(s)}` : `It was ${result(s)}`
}

function opening(
  setup: MatchSetup,
  state: MatchState,
  timed: Period[],
  scoreAfter: (p: Period) => PerTeam<number>,
): string {
  const { score, winner, finished } = state
  const name = (t: Team) => setup.teams[t].name
  const ahead = leader(score)
  if (!finished) {
    const last = timed.at(-1)
    const when = state.clock.open ? `in ${last?.phrase}` : `at ${last?.breakName}`
    return ahead
      ? `${name(ahead)} lead ${name(opponent(ahead))} ${result(score)} ${when}.`
      : `${name('home')} and ${name('away')} are level at ${result(score)} ${when}.`
  }
  if (!winner || winner === 'draw')
    return `${name('home')} and ${name('away')} drew ${result(score)}.`
  const beat = `${name(winner)} beat ${name(opponent(winner))}`
  if (!ahead) {
    const s = state.shootout!
    const kicks = result({ home: s.home.scored, away: s.away.scored })
    return `${beat} ${kicks} on penalties after a ${result(score)} draw.`
  }
  const extra = timed.length > 2 ? ' after extra time' : ''
  const half = timed.length > 1 ? scoreAfter(timed[0]!) : null
  const behind = half && leader(half) === opponent(winner)
  const back = behind ? `, having trailed ${result(half)} at ${timed[0]!.breakName}` : ''
  return `${beat} ${result(score)}${extra}${back}.`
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
    if (m.secondYellow) return `${off} ${when} after a second yellow card.`
    if (e.kind === 'red') return `${off} ${when}.`
    const bin = settingsOf(setup).sinBinMs === null ? 'booked' : 'sent to the sin bin'
    return who ? `${who} was ${bin} for ${side} ${when}.` : `${side} had a player ${bin} ${when}.`
  }

  const kind = sport.scores[e.kind]!
  const team = kind.creditsOpponent ? opponent(e.team) : e.team
  const was = leader(before)
  const now = leader(after)
  const effect = !now
    ? `levelled the score at ${result(after)}`
    : now !== team
      ? `cut the lead to ${result(after)}`
      : was === team
        ? `stretched ${possessive(setup.teams[team].name)} lead to ${result(after)}`
        : `put ${setup.teams[team].name} ${result(after)} ahead`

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

function shootout(setup: MatchSetup, events: readonly MatchEvent[], state: MatchState): string {
  const kicks = applyCorrections(sportOf(setup), events).facts.filter((e) => e.type === 'shootout')
  const { home, away } = state.shootout!
  const score = { home: home.scored, away: away.scored }
  const t = leader(score)
  const missed = teams.flatMap((side) => {
    const misses = kicks.filter((k) => k.team === side && !k.scored)
    const names = misses.map((k) => playerName(setup, side, k.player)).filter(Boolean)
    if (misses.length === 0) return []
    return [
      `${names.length === misses.length ? list(names) : plural(misses.length)} missed for ${setup.teams[side].name}`,
    ]
  })
  const now = !state.finished
    ? `The penalty shoot-out stands at ${score.home}–${score.away}.`
    : t
      ? `${setup.teams[t].name} won the penalty shoot-out ${result(score)}.`
      : `The penalty shoot-out finished ${result(score)}.`
  if (missed.length === 0) return now
  const line = missed.join(', and ')
  return `${now} ${line[0]!.toUpperCase()}${line.slice(1)}.`
}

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
    .filter((e) => ['period', 'score', 'card', 'sub', 'shootout', 'highlight'].includes(e.type))
    .toSorted((a, b) => order(a.period) - order(b.period) || a.clockMs - b.clockMs || a.seq - b.seq)
    .map((e) => {
      const entry = scoreAfter.get(e.id)
      return [
        formatMinute(sport, e.period, e.clockMs),
        'team' in e && e.team && setup.teams[e.team].name,
        describeEvent(setup, e),
        entry?.secondYellow && 'second yellow, so sent off',
        entry?.event.type === 'score' && `score now ${entry.score.home}–${entry.score.away}`,
      ]
        .filter(Boolean)
        .join(' | ')
    })
  return [
    `Home team: ${setup.teams.home.name}`,
    `Away team: ${setup.teams.away.name}`,
    state.finished ? 'The match has finished.' : 'The match is still being played.',
    'Scores are given home team first.',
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
  for (const { score } of state.timeline) scores.add(`${score.home}-${score.away}`)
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
