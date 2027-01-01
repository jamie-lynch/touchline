import { opponent, type Team } from './events.ts'
import type { Known, Report, Story } from './shape.ts'
import {
  describeTennis,
  deriveTennis,
  gainText,
  gamesText,
  pointNames,
  rulesOf,
  setsWon,
  standingPoints,
  type PointEntry,
  type SetScore,
  type TennisEvent,
  type TennisSetup,
  type TennisState,
} from './tennis.ts'

const teams: Team[] = ['home', 'away']
/** Pairs are written with a slash on screen, and with "and" in a sentence. */
const named = (setup: TennisSetup, t: Team) => setup.teams[t].name.replace(/\s*\/\s*/g, ' and ')

/** A finished set from one side's view: 6–4, 7–6(5), or 10–8 for a tie-break played as a set. */
export function setText({ games, tiebreak, short }: SetScore, first: Team = 'home'): string {
  const other = opponent(first)
  if (short) return `${tiebreak![first]}–${tiebreak![other]}`
  const score = `${games[first]}–${games[other]}`
  // Only the loser's points are given, because they say what the winner had.
  return tiebreak ? `${score}(${Math.min(tiebreak.home, tiebreak.away)})` : score
}

/** Every set so far, with the one being played last: 6–4, 3–2. */
export function setsText({ score, finished, end }: TennisState, first: Team = 'home'): string {
  const { games, sets } = score
  const going = (!finished || end) && (games.home + games.away > 0 || sets.length === 0)
  return [
    ...sets.map((s) => setText(s, first)),
    ...(going ? [`${games[first]}–${games[opponent(first)]}`] : []),
  ].join(', ')
}

export function tennisHeadline(setup: TennisSetup, state: TennisState): string {
  if (!state.started) return `${named(setup, 'home')} v ${named(setup, 'away')}`
  const { winner } = state
  if (!winner) return `${named(setup, 'home')} v ${named(setup, 'away')}: ${setsText(state)}`
  return `${named(setup, winner)} beat ${named(setup, opponent(winner))} ${setsText(state, winner)}`
}

/** 2 hours 6 minutes. */
export function lengthText(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  const part = (n: number, unit: string) => (n ? [`${n} ${unit}${n === 1 ? '' : 's'}`] : [])
  return [...part(Math.floor(minutes / 60), 'hour'), ...part(minutes % 60, 'minute')].join(' ')
}

const ordinals = ['first', 'second', 'third', 'fourth', 'fifth']
const list = (parts: string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`

export function tennisStory(setup: TennisSetup, events: readonly TennisEvent[]): Story | null {
  const state = deriveTennis(setup, events)
  if (!state.started) return null
  const { score, winner, end } = state
  const paragraphs: string[] = []
  const time = lengthText(state.lengthMs)
  if (winner) {
    const loser = opponent(winner)
    const result = `${named(setup, winner)} beat ${named(setup, loser)} ${setsText(state, winner)}`
    const how = end
      ? `, when ${named(setup, loser)} ${end.reason === 'retired' ? 'retired' : 'was defaulted'}`
      : ''
    const behind = !end && score.sets[0]?.winner === loser ? ', after losing the first set' : ''
    paragraphs.push(`${result}${time && ` in ${time}`}${how}${behind}.`)
  } else {
    const won = setsWon(score.sets)
    const ahead = teams.find((t) => won[t] > won[opponent(t)])
    const games = `${score.games.home}–${score.games.away}`
    paragraphs.push(
      `${ahead ? `${named(setup, ahead)} leads by ${won[ahead]}–${won[opponent(ahead)]} in sets` : won.home ? `It is ${won.home}–${won.away} in sets` : 'The first set is being played'}, and it is ${games} in the ${ordinals[score.sets.length]} set.`,
    )
  }
  for (let i = 0; i <= score.sets.length; i++) {
    const here = state.entries.filter((e) => e.set === i + 1)
    if (here.length) paragraphs.push(setStory(setup, here, score.sets[i], i, state))
  }
  const breaks = state.stats.find((s) => s.id === 'breaks')!
  const stat = (id: string) => state.stats.find((s) => s.id === id)!.values
  const aces = stat('aces')
  const first = winner ?? 'home'
  const second = opponent(first)
  const last = [
    breaks.values.home + breaks.values.away > 0 &&
      `${named(setup, first)} won ${breaks.text![first]} break points, and ${named(setup, second)} ${breaks.text![second]}.`,
    aces.home + aces.away > 0 &&
      `${named(setup, first)} hit ${counted(aces[first], 'ace')} to ${aces[second]} from ${named(setup, second)}.`,
  ].filter(Boolean)
  paragraphs.push(last.join(' '))
  return { headline: tennisHeadline(setup, state), paragraphs: paragraphs.filter(Boolean) }
}

const counted = (n: number, what: string) => `${n === 0 ? 'no' : n} ${what}${n === 1 ? '' : 's'}`

function setStory(
  setup: TennisSetup,
  here: PointEntry[],
  set: SetScore | undefined,
  i: number,
  { finished }: TennisState,
): string {
  const name = ordinals[i]!
  const ours = (e: PointEntry) => {
    const { games } = e.after
    return `${games[e.winner]}–${games[opponent(e.winner)]}`
  }
  const breaks = here.filter((e) => e.gain === 'break')
  const said = breaks.map((e, n) => {
    const back =
      n > 0 && breaks[n - 1]!.winner !== e.winner && e.after.games.home === e.after.games.away
    return `${named(setup, e.winner)} broke ${back ? 'back for' : e.after.games.home === e.after.games.away ? 'for' : 'to lead'} ${ours(e)}`
  })
  const sentences = said.length ? [`In the ${name} set, ${list(said)}.`] : []
  if (!set)
    return [
      ...sentences,
      ...(said.length || finished ? [] : [`Nobody has broken serve in the ${name} set.`]),
    ].join(' ')
  const t = set.winner
  const last = here.at(-1)!
  const score = setText(set, t)
  const saved = here.filter(
    (e) => e.chance && e.chance.kind !== 'break' && e.chance.team !== t && e.winner === t,
  ).length
  const rescue = saved ? `, having saved ${counted(saved, 'set point')}` : ''
  const how = set.short
    ? `won the deciding tie-break ${score}`
    : set.tiebreak
      ? `took the ${name} set ${score.replace(/\(.*/, '')}, winning the tie-break ${set.tiebreak[t]}–${set.tiebreak[opponent(t)]}`
      : last.server.team === t
        ? `served out the ${name} set ${score}`
        : `broke again to take the ${name} set ${score}`
  const first = last.server.team !== t && !breaks.some((e) => e.winner === t)
  sentences.push(
    `${named(setup, t)} ${first ? how.replace('broke again', 'broke') : how}${rescue}.`,
  )
  return sentences.join(' ')
}

export function tennisExtras(setup: TennisSetup, state: TennisState): Report {
  const head = ['', ...teams.map((t) => setup.teams[t].name)]
  const rows = state.stats
    .filter((s) => s.values.home || s.values.away)
    .map((s) => [s.label, ...teams.map((t) => s.text?.[t] ?? String(s.values[t]))])
  return { tables: [{ title: 'Match stats', head, rows }] }
}

/** The log in words, one line for each game rather than each point. */
export function tennisFacts(setup: TennisSetup, events: readonly TennisEvent[]): string[] {
  const state = deriveTennis(setup, events)
  const { facts } = standingPoints(events)
  const games = state.entries.filter((e) => e.gain)
  const r = rulesOf(setup)
  return [
    `First side: ${named(setup, 'home')} (${setup.teams.home.players.join(' and ')})`,
    `Second side: ${named(setup, 'away')} (${setup.teams.away.players.join(' and ')})`,
    `Best of ${r.bestOf} sets.`,
    state.finished ? 'The match has finished.' : 'The match is still being played.',
    'Scores are given with the first side first.',
    '',
    'Every game, in order:',
    ...games.map((e) =>
      [
        `Set ${e.set}`,
        `${named(setup, e.server.team)} serving`,
        `won by ${named(setup, e.winner)}`,
        `score now ${gamesText(e)}`,
        gainText(setup, e),
      ]
        .filter(Boolean)
        .join(' | '),
    ),
    '',
    'Other entries:',
    ...facts
      .filter((e) => e.type !== 'point' && e.type !== 'order')
      .map((e) => describeTennis(setup, e)),
  ]
}

export function tennisKnown(setup: TennisSetup, events: readonly TennisEvent[]): Known {
  const { entries } = deriveTennis(setup, events)
  const r = rulesOf(setup)
  const scores = new Set(['0-0'])
  const add = (n: Record<Team, number | string>) => scores.add(`${n.home}-${n.away}`)
  for (const { after } of entries) {
    add(after.games)
    add(pointNames(after, r))
    add(setsWon(after.sets))
    for (const s of after.sets) {
      add(s.games)
      if (s.tiebreak) add(s.tiebreak)
    }
  }
  return { scores, minutes: new Set(), figures: [] }
}
