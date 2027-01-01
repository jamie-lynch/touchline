import { z } from 'zod'
import { settle, type Issue } from './corrections.ts'
import { rankDressage, scoreTest, type TestScore } from './dressage.ts'
import type { BodyOf } from './events.ts'
import { rankJumping, scoreJumping, type JumpScore } from './jumping.ts'

/* Setting up */

const entrant = z.strictObject({
  /** The number the horse wears. It identifies the pair in the log, so it can't change. */
  number: z.int('Use whole numbers').min(1).max(999, 'Numbers go up to 999'),
  rider: z.string().trim().min(1, 'Enter a rider').max(60),
  horse: z.string().trim().min(1, 'Enter a horse').max(60),
})
export type Entrant = z.infer<typeof entrant>

const shared = {
  /** What it is called, such as Harbour Grand Prix. */
  name: z.string().trim().min(1, 'Enter a name for the competition').max(60),
  colour: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #1d4ed8'),
  /** In starting order. */
  entrants: z
    .array(entrant)
    .min(2, 'Enter at least two riders')
    .max(120, 'Enter no more than 120 riders')
    .refine((all) => new Set(all.map((e) => e.number)).size === all.length, {
      message: 'Two horses have the same number',
    }),
}
const fence = z
  .string()
  .regex(/^[1-9]\d?[A-C]?$/, 'Number fences like 7, or 7A and 7B for a combination')
const course = z.strictObject({
  fences: z
    .array(fence)
    .min(1, 'Enter the fences')
    .max(40)
    .refine((all) => new Set(all).size === all.length, { message: 'Two fences are the same' }),
  /** Time allowed. Twice this is the time limit. */
  allowedMs: z.int().min(10_000, 'Enter the time allowed').max(600_000),
})
export type Course = z.infer<typeof course>

export const newJumpingSchema = z.strictObject({
  sport: z.literal('jumping'),
  ...shared,
  course,
  /** null if ties aren't jumped off. */
  jumpOff: course.nullable(),
  /** In the first round, the faster of two equal scores is placed higher. */
  againstClock: z.boolean(),
  /** How many refusals put a horse out. */
  refusals: z.union([z.literal(2), z.literal(3)]),
})
const movement = z.strictObject({
  name: z.string().trim().min(1, 'Enter a name for every movement').max(120),
  /** Coefficient: marks for it count this many times. */
  times: z.int().min(1).max(4),
  /** A mark for the whole test. These settle ties for the first three places. */
  collective: z.literal(true).optional(),
})
export const newDressageSchema = z.strictObject({
  sport: z.literal('dressage'),
  ...shared,
  movements: z.array(movement).min(1, 'Enter the movements').max(60),
  /** The letter each judge sits at, in the order their marks are entered. */
  judges: z
    .array(z.string().regex(/^[A-Z]$/, 'Give each judge one letter, such as C'))
    .min(1, 'Enter at least one judge')
    .max(7, 'Enter no more than seven judges')
    .refine((all) => new Set(all).size === all.length, {
      message: 'Two judges have the same letter',
    }),
  /** What errors of course cost. */
  errors: z.enum(['senior', 'young', 'national']),
})
export type NewJumping = z.infer<typeof newJumpingSchema>
export type NewDressage = z.infer<typeof newDressageSchema>
export type JumpingSetup = NewJumping & { id: string }
export type DressageSetup = NewDressage & { id: string }
export type FieldSetup = JumpingSetup | DressageSetup

export const isField = (setup: { sport: string }): setup is FieldSetup =>
  setup.sport === 'jumping' || setup.sport === 'dressage'

/* The log */

export const faultKinds = {
  down: 'Knocked down',
  refusal: 'Refusal',
  water: 'In the water',
} as const
export type FaultKind = keyof typeof faultKinds
export const outReasons = {
  eliminated: 'Eliminated',
  retired: 'Retired',
  fall: 'Fell',
  withdrawn: 'Withdrawn',
} as const
export type OutReason = keyof typeof outReasons

const kind = z.enum(Object.keys(faultKinds) as FaultKind[])
const reason = z.enum(Object.keys(outReasons) as OutReason[])
const timeMs = z.int().min(1000).max(1_200_000)
/** From 0 to 10 in halves, or null if that judge gave none. */
const marks = z.array(z.number().min(0).max(10).multipleOf(0.5).nullable()).min(1).max(7)
const stamp = {
  id: z.string().min(1),
  matchId: z.string().min(1),
  seq: z.int().nonnegative(),
  at: z.iso.datetime(),
}
const ride = {
  ...stamp,
  entrant: z.int().min(1).max(999),
  /** 2 is the jump-off. */
  round: z.union([z.literal(1), z.literal(2)]),
}

export const fieldEventSchema = z.discriminatedUnion('type', [
  /** Comes into the arena. */
  z.strictObject({ ...ride, type: z.literal('enter') }),
  /** Crosses the start line, which starts the clock. */
  z.strictObject({ ...ride, type: z.literal('go') }),
  z.strictObject({ ...ride, type: z.literal('fault'), kind, fence: fence.optional() }),
  /** Every judge's mark for one movement, counted from 0. */
  z.strictObject({ ...ride, type: z.literal('marks'), movement: z.int().min(0).max(59), marks }),
  z.strictObject({ ...ride, type: z.literal('error') }),
  /** Jumping needs the official time. What it costs is worked out. */
  z.strictObject({ ...ride, type: z.literal('finish'), timeMs: timeMs.optional() }),
  /** Can't go on, or never started. */
  z.strictObject({ ...ride, type: z.literal('out'), reason }),
  z.strictObject({ ...stamp, type: z.literal('highlight'), note: z.string().optional() }),
  z.strictObject({
    ...stamp,
    type: z.literal('amend'),
    target: z.string().min(1),
    /** null removes something that was entered by mistake. */
    changes: z
      .strictObject({
        entrant: ride.entrant,
        kind,
        fence: fence.nullable(),
        marks,
        timeMs,
        reason,
        note: z.string(),
      })
      .partial(),
  }),
  z.strictObject({ ...stamp, type: z.literal('void'), target: z.string().min(1) }),
])
export type FieldEvent = z.infer<typeof fieldEventSchema>
export type FieldFact = Exclude<FieldEvent, { type: 'amend' | 'void' }>
export type FieldBody = BodyOf<FieldEvent>
export type FieldOf<T extends FieldEvent['type']> = Extract<FieldEvent, { type: T }>
export type RideFact = Exclude<FieldFact, { type: 'highlight' }>

/** Problems that make an entry meaningless for this competition. Empty means it can be stored. */
export function fieldErrors(setup: FieldSetup, e: FieldEvent): string[] {
  if (e.type === 'amend' || e.type === 'void' || e.type === 'highlight') return []
  const errors: string[] = []
  if (!setup.entrants.some((x) => x.number === e.entrant))
    errors.push(`Number ${e.entrant} isn’t in this competition`)
  const jumping = setup.sport === 'jumping'
  if (jumping ? e.type === 'marks' || e.type === 'error' : e.type === 'go' || e.type === 'fault')
    errors.push(`${jumping ? 'Show jumping' : 'Dressage'} has no entry called “${e.type}”`)
  if (e.round === 2 && !(jumping && setup.jumpOff)) errors.push('There is no jump-off')
  if (jumping && e.type === 'finish' && e.timeMs === undefined) errors.push('Enter the time')
  if (jumping && e.type === 'fault' && e.fence !== undefined) {
    const { fences } = courseOf(setup, e.round)
    if (!fences.includes(e.fence)) errors.push(`There is no fence ${e.fence}`)
  }
  if (!jumping && e.type === 'marks') {
    if (!setup.movements[e.movement]) errors.push('There is no such movement')
    if (e.marks.length !== setup.judges.length) errors.push('Enter a mark for each judge')
  }
  return errors
}
export const courseOf = (setup: JumpingSetup, round: 1 | 2): Course =>
  round === 2 && setup.jumpOff ? setup.jumpOff : setup.course

/** Applies corrections, returning the entries that still stand. */
export const standingRides = (setup: FieldSetup, events: readonly FieldEvent[]) =>
  settle<FieldEvent, FieldFact>(events, (fact, changes) => {
    const merged: Record<string, unknown> = { ...fact, ...changes }
    for (const [k, v] of Object.entries(merged)) if (v === null) delete merged[k]
    const parsed = fieldEventSchema.safeParse(merged)
    const errors = parsed.success ? fieldErrors(setup, parsed.data) : ['Fields do not fit']
    return errors.length ? { errors } : { event: parsed.data as FieldFact }
  })

/* Working it out */

/** One pair's turn in the arena. */
export interface Ride {
  entrant: Entrant
  round: 1 | 2
  status: 'riding' | 'done' | 'out'
  /** Why there is no result, if there isn't one. */
  why: string
  /** Real time the clock started, or null before the start line. */
  startedAt: number | null
  facts: RideFact[]
  jump: JumpScore | null
  test: TestScore | null
}
export interface Placing {
  entrant: Entrant
  /** null for a pair that didn't finish. */
  rank: number | null
  /** Shares its place. */
  equal: boolean
  ride: Ride
  jumpOff: Ride | null
}
export interface FieldState {
  started: boolean
  finished: boolean
  rides: Ride[]
  /** In the arena now. */
  current: Ride | null
  round: 1 | 2
  /** Still to ride in this round, in order. */
  waiting: Entrant[]
  /** Pairs in the jump-off, once the first round is over and there is a tie to settle. */
  jumpingOff: Entrant[]
  /** Everyone who has finished, best first, then those who didn't. */
  placings: Placing[]
  /** Entries that count, in order. */
  facts: FieldFact[]
  voided: Set<string>
  issues: Issue[]
  warnings: Issue[]
}

/** A pair's rides, before they are placed. */
export type Entry = Omit<Placing, 'rank' | 'equal'>
export type Compare = (a: Entry, b: Entry) => number

/** Puts rides in order. Ones that compare as equal share a place. */
export function placed(rides: Entry[], compare: Compare): Placing[] {
  const sorted = rides.toSorted(compare)
  return sorted.map((p) => ({
    ...p,
    rank: sorted.findIndex((q) => compare(p, q) === 0) + 1,
    equal: sorted.filter((q) => compare(p, q) === 0).length > 1,
  }))
}
export function deriveField(setup: FieldSetup, events: readonly FieldEvent[]): FieldState {
  const { facts, voided, issues } = standingRides(setup, events)
  const warnings: Issue[] = []
  const warn = (eventId: string, code: string, message: string) =>
    warnings.push({ eventId, code, message })
  const rides: Ride[] = []
  for (const e of facts) {
    if (e.type === 'highlight') continue
    let ride = rides.find((r) => r.entrant.number === e.entrant && r.round === e.round)
    if (!ride) {
      const entrant = setup.entrants.find((x) => x.number === e.entrant)
      // Only happens if someone edits the start list by hand.
      if (!entrant) continue
      ride = {
        entrant,
        round: e.round,
        status: 'riding',
        why: '',
        startedAt: null,
        facts: [],
        jump: null,
        test: null,
      }
      rides.push(ride)
    } else if (e.type === 'enter') warn(e.id, 'again', `${ride.entrant.rider} has already ridden`)
    else if (e.type === 'marks') {
      const same = ride.facts.some((f) => f.type === 'marks' && f.movement === e.movement)
      if (same) warn(e.id, 'marked-twice', 'This movement already had marks. These ones count.')
    }
    ride.facts.push(e)
  }
  for (const r of rides) settleRide(setup, r)
  rides.forEach((r, i) => {
    const next = rides[i + 1]
    if (next && r.status === 'riding')
      warn(next.facts[0]!.id, 'unfinished', `${r.entrant.rider} has no result yet`)
  })
  for (const { test, facts: all } of rides) {
    const end = all.find((f) => f.type === 'finish')
    if (test && end && test.missing > 0)
      warn(
        end.id,
        'missing-marks',
        `${test.missing} ${test.missing === 1 ? 'mark is' : 'marks are'} missing`,
      )
  }

  const first = rides.filter((r) => r.round === 1)
  const second = rides.filter((r) => r.round === 2)
  const ridden = (list: Ride[], e: Entrant) => list.some((r) => r.entrant.number === e.number)
  const firstOver =
    first.every((r) => r.status !== 'riding') && setup.entrants.every((e) => ridden(first, e))
  const done = first.filter((r) => r.status === 'done')
  const best = Math.min(...done.map((r) => r.jump?.total ?? 0))
  const tied = done.filter((r) => r.jump?.total === best).map((r) => r.entrant.number)
  const jumpingOff =
    setup.sport === 'jumping' && setup.jumpOff && firstOver && tied.length > 1
      ? setup.entrants.filter((e) => tied.includes(e.number))
      : []
  const round = jumpingOff.length || second.length ? 2 : 1
  const waiting = (round === 2 ? jumpingOff : setup.entrants).filter(
    (e) => !ridden(round === 2 ? second : first, e),
  )
  for (const r of second)
    if (firstOver && !jumpingOff.includes(r.entrant))
      warn(r.facts[0]!.id, 'not-qualified', `${r.entrant.rider} isn’t in the jump-off`)

  const last = rides.at(-1)
  const entries = first.map((ride) => ({
    entrant: ride.entrant,
    ride,
    jumpOff: second.find((r) => r.entrant.number === ride.entrant.number) ?? null,
  }))
  const finishers = entries.filter((p) => p.ride.status === 'done')
  const rank = setup.sport === 'jumping' ? rankJumping(setup, jumpingOff) : rankDressage
  return {
    started: rides.length > 0,
    finished: firstOver && waiting.length === 0 && second.every((r) => r.status !== 'riding'),
    rides,
    current: last?.status === 'riding' ? last : null,
    round,
    waiting,
    jumpingOff,
    placings: [
      ...rank(finishers),
      ...entries
        .filter((p) => p.ride.status === 'out')
        .map((p) => ({ ...p, rank: null, equal: false })),
    ],
    facts,
    voided,
    issues,
    warnings,
  }
}

const isEnd = (e: RideFact) => e.type === 'finish' || e.type === 'out'
/** Adds up one ride, and says whether it is over. */
function settleRide(setup: FieldSetup, r: Ride) {
  const go = r.facts.findLast((f) => f.type === 'go')
  r.startedAt = go ? Date.parse(go.at) : null
  if (setup.sport === 'jumping') r.jump = scoreJumping(setup, r.round, r.facts)
  else r.test = scoreTest(setup, r.facts)
  const out = r.facts.findLast((f) => f.type === 'out')
  const rule = (r.jump ?? r.test)!.eliminated
  if (out || rule) {
    r.status = 'out'
    r.why = out && out.reason !== 'fall' ? outReasons[out.reason] : 'Eliminated'
  } else if (r.facts.some((f) => f.type === 'finish')) r.status = 'done'
}
