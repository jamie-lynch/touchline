import { errorCosts } from './dressage.ts'
import {
  deriveField,
  faultKinds,
  outReasons,
  type Entrant,
  type FieldEvent,
  type FieldFact,
  type FieldSetup,
  type FieldState,
  type Placing,
  type Ride,
} from './field.ts'
import type { Known, Report, Story } from './shape.ts'

/** 68.42, in seconds, as the scoreboard shows it. */
export const secondsText = (ms: number) => (ms / 1000).toFixed(2)
export const percentText = (n: number) => `${n.toFixed(3)}%`
/** 1st, 2nd, 11th. */
export function ordinal(n: number): string {
  const teen = n % 100 > 10 && n % 100 < 14
  return `${n}${(!teen && ['', 'st', 'nd', 'rd'][n % 10]) || 'th'}`
}
export const placeText = ({ rank, equal }: Pick<Placing, 'rank' | 'equal'>) =>
  rank === null ? '' : `${equal ? 'Equal ' : ''}${ordinal(rank)}`
const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const penalties = (n: number) => (n === 1 ? '1 penalty' : `${n} penalties`)
const pair = (e: Entrant) => `${e.rider} and ${e.horse}`
const list = (parts: string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`

/** How a ride went, as short as it can be: 4 / 68.42, 71.203% or Retired. */
export function rideResult(r: Ride): string {
  if (r.status === 'out') return r.why
  if (r.test) return r.test.percent === null ? '' : percentText(r.test.percent)
  const { total, timeMs } = r.jump!
  return timeMs === null ? String(total) : `${total} / ${secondsText(timeMs)}`
}
/** The same in a sentence: 4 penalties in 68.42 seconds. */
const rideWords = (r: Ride) =>
  r.jump
    ? `${r.jump.total ? penalties(r.jump.total) : 'a clear round'} in ${secondsText(r.jump.timeMs!)} seconds`
    : percentText(r.test!.percent ?? 0)
export const roundName = (round: 1 | 2) => (round === 2 ? 'Jump-off' : 'First round')
/** The ride that decided where someone came. */
export const deciding = (p: Placing) => (p.jumpOff?.status === 'done' ? p.jumpOff : p.ride)

export function describeField(setup: FieldSetup, e: FieldFact): string {
  if (e.type === 'highlight') return e.note ? `Highlight: ${e.note}` : 'Highlight'
  const who = setup.entrants.find((x) => x.number === e.entrant)?.rider ?? `Number ${e.entrant}`
  const say = (what: string) => `${what}, ${who}`
  switch (e.type) {
    case 'enter':
      return say('Enters')
    case 'go':
      return say('Starts')
    case 'fault':
      return say(`${faultKinds[e.kind]}${e.fence ? ` at fence ${e.fence}` : ''}`)
    case 'marks': {
      const name = setup.sport === 'dressage' && setup.movements[e.movement]?.name
      return say(`${name || 'Movement'}: ${e.marks.map(markText).join(', ')}`)
    }
    case 'error':
      return say('Error of course')
    case 'finish':
      return say(e.timeMs === undefined ? 'Finishes' : `Finishes in ${secondsText(e.timeMs)}`)
    case 'out':
      return say(outReasons[e.reason])
  }
}
export const markText = (m: number | null) => (m === null ? 'no mark' : m.toFixed(1))

export function fieldHeadline(setup: FieldSetup, state: FieldState): string {
  const first = state.placings.filter((p) => p.rank === 1)
  if (!state.finished || !first.length) return setup.name
  const names = first.length > 1 ? list(first.map((p) => p.entrant.rider)) : pair(first[0]!.entrant)
  return first.length > 1 ? `${names} share the ${setup.name}` : `${names} win the ${setup.name}`
}

export function fieldStory(setup: FieldSetup, events: readonly FieldEvent[]): Story | null {
  const state = deriveField(setup, events)
  if (!state.started) return null
  const placed = state.placings.filter((p) => p.rank !== null)
  const out = state.placings.filter((p) => p.rank === null)
  const [first, ...rest] = placed
  const paragraphs: string[] = []
  if (!first) paragraphs.push('Nobody has finished yet.')
  else if (!state.finished)
    paragraphs.push(
      first.equal
        ? `${list(placed.filter((p) => p.rank === 1).map((p) => p.entrant.rider))} share the lead with ${counted(state.waiting.length, 'pair')} still to ride.`
        : `${pair(first.entrant)} lead on ${rideWords(deciding(first))}, with ${counted(state.waiting.length, 'pair')} still to ride.`,
    )
  else if (first.equal)
    paragraphs.push(
      `${list(placed.filter((p) => p.rank === 1).map((p) => pair(p.entrant)))} shared first place with ${rideWords(deciding(first))}.`,
    )
  else {
    const second = rest[0]
    const won = `${pair(first.entrant)} won the ${setup.name} with ${rideWords(deciding(first))}${first.jumpOff ? ' in the jump-off' : ''}.`
    const by = second && margin(first, second)
    paragraphs.push([won, by].filter(Boolean).join(' '))
  }

  if (setup.sport === 'jumping') {
    const rides = state.rides.filter((r) => r.round === 1)
    const clear = rides.filter((r) => r.status === 'done' && r.jump!.total === 0)
    const { allowedMs } = setup.course
    paragraphs.push(
      `${clear.length ? `${clear.length} of ${counted(rides.length, 'pair')} jumped clear inside the time allowed of ${allowedMs / 1000} seconds` : `None of the ${counted(rides.length, 'pair')} jumped clear inside the time allowed of ${allowedMs / 1000} seconds`}${state.jumpingOff.length ? `, and ${state.jumpingOff.length} went through to the jump-off` : ''}.`,
    )
    const worst = fenceStats(setup, state).toSorted((a, b) => b.down - a.down)[0]
    if (worst && worst.down > 1)
      paragraphs.push(
        `Fence ${worst.fence} caused the most trouble. It was knocked down ${worst.down} times.`,
      )
  } else if (first?.ride.test && setup.judges.length > 1) {
    const marks = first.ride.test.judges.flatMap((p, j) =>
      p === null ? [] : [{ p, at: setup.judges[j]! }],
    )
    const [low, high] = [
      marks.reduce((a, b) => (b.p < a.p ? b : a)),
      marks.reduce((a, b) => (b.p > a.p ? b : a)),
    ]
    if (low.p !== high.p)
      paragraphs.push(
        `The judges gave ${first.entrant.rider} between ${percentText(low.p)}, from ${low.at}, and ${percentText(high.p)}, from ${high.at}.`,
      )
  }
  if (out.length)
    paragraphs.push(
      `${list(out.map((p) => `${p.entrant.rider} ${p.ride.why === 'Eliminated' ? 'was eliminated' : p.ride.why === 'Retired' ? 'retired' : 'withdrew'}`))}.`,
    )
  return { headline: fieldHeadline(setup, state), paragraphs }
}

function margin(first: Placing, second: Placing): string {
  const [a, b] = [deciding(first), deciding(second)]
  const who = `${pair(second.entrant)} ${second.equal ? 'were among those sharing second' : 'were second'}`
  if (a.jump && b.jump && a.round === b.round && a.jump.total === b.jump.total)
    return `${who}, ${secondsText(b.jump.timeMs! - a.jump.timeMs!)} seconds slower.`
  return `${who} with ${rideWords(b)}.`
}

/** How often each fence came down or was refused, over every round it was in. */
export function fenceStats(setup: FieldSetup, { rides }: FieldState) {
  if (setup.sport !== 'jumping') return []
  const fences = [...new Set([...setup.course.fences, ...(setup.jumpOff?.fences ?? [])])]
  const count = (fence: string, refused: boolean) =>
    rides
      .flatMap((r) => r.facts)
      .filter((f) => f.type === 'fault' && f.fence === fence && (f.kind === 'refusal') === refused)
      .length
  return fences
    .map((fence) => ({ fence, down: count(fence, false), refused: count(fence, true) }))
    .filter((f) => f.down + f.refused > 0)
}

export function fieldExtras(setup: FieldSetup, state: FieldState): Report {
  const jumpOff = state.rides.some((r) => r.round === 2)
  const standings = {
    title: state.finished ? 'Results' : 'Standings',
    head: [
      'Place',
      'Rider',
      'Horse',
      setup.sport === 'dressage' ? 'Score' : 'First round',
      ...(jumpOff ? ['Jump-off'] : []),
    ],
    rows: state.placings.map((p) => [
      placeText(p),
      p.entrant.rider,
      p.entrant.horse,
      rideResult(p.ride),
      ...(jumpOff ? [p.jumpOff ? rideResult(p.jumpOff) : ''] : []),
    ]),
  }
  const fences = fenceStats(setup, state)
  return {
    tables: [
      standings,
      {
        title: 'Fences',
        head: ['Fence', 'Faults', 'Refusals'],
        rows: fences.map((f) => [f.fence, String(f.down), String(f.refused)]),
      },
    ],
  }
}

/** The log in words, one line for each ride. */
export function fieldFacts(setup: FieldSetup, events: readonly FieldEvent[]): string[] {
  const state = deriveField(setup, events)
  const about =
    setup.sport === 'jumping'
      ? [
          `Show jumping over ${setup.course.fences.length} fences, with ${setup.course.allowedMs / 1000} seconds allowed.`,
          'Scores are penalties, then the time in seconds. Fewer is better.',
          ...(setup.jumpOff
            ? [
                `Jump-off over ${setup.jumpOff.fences.length} fences, with ${setup.jumpOff.allowedMs / 1000} seconds allowed.`,
              ]
            : []),
        ]
      : [
          `Dressage with ${setup.movements.length} marks from each of ${setup.judges.length} judges, sitting at ${setup.judges.join(', ')}.`,
          `An error of course costs ${errorCosts[setup.errors].label}.`,
        ]
  return [
    `Competition: ${setup.name}`,
    ...about,
    state.finished ? 'The competition has finished.' : 'The competition is still going on.',
    '',
    'Every ride, in order:',
    ...state.rides.map((r) =>
      [
        ...(r.jump ? [roundName(r.round)] : []),
        `${r.entrant.rider} on ${r.entrant.horse}`,
        rideResult(r) || 'no result yet',
        ...r.facts
          .filter((f) => f.type === 'fault' || f.type === 'error')
          .map((f) => describeField(setup, f).replace(`, ${r.entrant.rider}`, '')),
        ...(r.jump?.timeFaults ? [`${r.jump.timeFaults} for time`] : []),
        ...(r.test
          ? r.test.judges.map(
              (p, j) =>
                `judge ${'judges' in setup ? setup.judges[j] : ''} ${p === null ? 'no marks' : percentText(p)}`,
            )
          : []),
      ].join(' | '),
    ),
    '',
    'Highlights:',
    ...state.facts.filter((f) => f.type === 'highlight').map((f) => describeField(setup, f)),
  ]
}

export const fieldKnown = (_: FieldSetup, __: readonly FieldEvent[]): Known => ({
  scores: new Set(),
  minutes: new Set(),
  figures: [],
})
