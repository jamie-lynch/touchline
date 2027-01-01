import {
  deriveField,
  fieldErrors,
  fieldEventSchema,
  newDressageSchema,
  newJumpingSchema,
  standingRides,
  type FieldEvent,
  type FieldFact,
  type FieldSetup,
  type FieldState,
  type Ride,
} from './field.ts'
import {
  describeField,
  fieldExtras,
  fieldFacts,
  fieldHeadline,
  fieldKnown,
  fieldStory,
  markText,
  percentText,
  placeText,
  rideResult,
  roundName,
  secondsText,
} from './field-report.ts'
import { zodMessages } from './messages.ts'
import type { ClipSource, Shape } from './shape.ts'

const rideOf = (state: FieldState, e: FieldFact): Ride | undefined =>
  e.type === 'highlight'
    ? undefined
    : state.rides.find((r) => r.entrant.number === e.entrant && r.round === e.round)
const when = (setup: FieldSetup, e: FieldFact) =>
  e.type === 'highlight'
    ? ''
    : setup.sport === 'jumping'
      ? e.round === 2
        ? 'Jump-off'
        : 'Round 1'
      : `No. ${e.entrant}`

const pairColumns = ['Number', 'Rider', 'Horse', 'Action'] as const

/** One pair at a time, in order, ranked against everyone else. */
export const field: Shape<FieldSetup, FieldEvent, FieldState> & {
  sports: { id: FieldSetup['sport']; name: string }[]
} = {
  id: 'field',
  sports: [
    { id: 'jumping', name: 'Show jumping' },
    { id: 'dressage', name: 'Dressage' },
  ],
  schema: newJumpingSchema.or(newDressageSchema),
  sportName: (setup) => (setup.sport === 'jumping' ? 'Show jumping' : 'Dressage'),
  title: (setup) => setup.name,
  colours: (setup) => [setup.colour],
  colour: (setup, e) => (e.type === 'highlight' ? undefined : setup.colour),
  people: 'competition',
  words: (setup) => ({
    captions: 'Riders coming in, and their results,',
    all:
      setup.sport === 'jumping'
        ? 'Show riders coming in, and voided entries'
        : 'Show every mark, and voided entries',
    missed: 'To add something that was missed, open any entry from the same ride.',
    sync: 'the first rider coming in',
  }),
  read(setup, body) {
    const parsed = fieldEventSchema.safeParse(body)
    if (!parsed.success) return { errors: zodMessages(parsed.error) }
    const errors = fieldErrors(setup, parsed.data)
    return errors.length ? { errors } : { event: parsed.data }
  },
  fixed(current, next) {
    const gone = current.entrants.find((e) => !next.entrants.some((n) => n.number === e.number))
    if (gone)
      return `Number ${gone.number} can’t be taken off once the competition has entries. Log them as withdrawn instead.`
    if (current.sport !== 'dressage' || next.sport !== 'dressage') return null
    // Marks are stored by position, so moving a judge or a movement would give them to another.
    return current.movements.length === next.movements.length &&
      current.judges.length === next.judges.length
      ? null
      : 'The number of movements and judges is fixed once a competition has entries'
  },
  derive: deriveField,
  headline: fieldHeadline,
  standing: (setup, events) => standingRides(setup, events).facts,
  describe: (setup, e) => describeField(setup, e as FieldFact),
  when: (setup, _, e) => when(setup, e as FieldFact),
  captions: (setup, state) =>
    state.rides.flatMap((r) => {
      const { rider, horse } = r.entrant
      const shared = { when: when(setup, r.facts[0]!), colour: setup.colour, worth: true }
      const enter = r.facts.find((f) => f.type === 'enter')
      const end = resultEntry(r)
      return [
        ...(enter
          ? [{ ...shared, id: enter.id, seq: enter.seq, what: `${rider} on ${horse}` }]
          : []),
        ...(end
          ? [{ ...shared, id: end.id, seq: end.seq, what: `${rider}, ${rideResult(r)}` }]
          : []),
      ]
    }),
  fulls: (setup) => [
    { key: 'S', label: 'Standings', cue: { type: 'score' } },
    { key: 'L', label: 'Next to ride', cue: { type: 'startlist' } },
    {
      key: 'D',
      label: setup.sport === 'jumping' ? 'Faults at each fence' : 'Marks from each judge',
      cue: { type: 'stats' },
    },
  ],
  clips(setup, events) {
    const state = deriveField(setup, events)
    return state.facts.map((e): ClipSource => {
      const ride = rideOf(state, e)
      const place = state.placings.find((p) => p.entrant === ride?.entrant)
      const ends = ride && resultEntry(ride)?.id === e.id
      return {
        event: e,
        time: Date.parse(e.at),
        // Every mark can have a clip, but only what changed the result starts with one.
        use: e.type !== 'enter' && e.type !== 'go' && e.type !== 'marks',
        when: when(setup, e),
        what: describeField(setup, e),
        result: ends ? rideResult(ride) : '',
        ...(e.type !== 'highlight' && { colour: setup.colour }),
        cells: ride
          ? {
              Round: roundName(ride.round),
              Number: ride.entrant.number,
              Rider: ride.entrant.rider,
              Horse: ride.entrant.horse,
              Action: describeField(setup, e).replace(`, ${ride.entrant.rider}`, ''),
              ...(e.type === 'fault' && {
                Fence: e.fence ?? '',
                Penalties: ride.jump?.costs.get(e.id) ?? '',
              }),
              ...(e.type === 'marks' && {
                Movement: e.movement + 1,
                Marks: e.marks.map(markText).join(' '),
              }),
              ...(ends && {
                ...(ride.jump && { Penalties: ride.jump.total }),
                ...(ride.jump?.timeMs && { Time: secondsText(ride.jump.timeMs) }),
                ...(ride.test?.percent && { Percentage: percentText(ride.test.percent) }),
                Result: ride.status === 'out' ? ride.why : place ? placeText(place) : '',
              }),
            }
          : { Action: 'Highlight' },
      }
    })
  },
  columns: (setup) =>
    setup.sport === 'jumping'
      ? ['Round', ...pairColumns, 'Fence', 'Penalties', 'Time', 'Result']
      : [...pairColumns, 'Movement', 'Marks', 'Percentage', 'Result'],
  story: fieldStory,
  extras: fieldExtras,
  facts: fieldFacts,
  known: fieldKnown,
  result: (_, { placings }) => ({
    placings: placings.map((p) => ({
      place: p.rank,
      equal: p.equal,
      ...p.entrant,
      firstRound: rideResult(p.ride),
      ...(p.jumpOff && { jumpOff: rideResult(p.jumpOff) }),
    })),
  }),
}

/** The entry a ride's result is shown with: the finish, or whatever put the pair out. */
export function resultEntry(r: Ride) {
  if (r.status === 'riding') return undefined
  const end = r.facts.findLast((f) => f.type === 'finish' || f.type === 'out')
  return end ?? r.facts.findLast((f) => f.type === 'fault' || f.type === 'error')
}
