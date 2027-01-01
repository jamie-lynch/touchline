import type {
  DressageSetup,
  FaultKind,
  FieldBody,
  FieldEvent,
  JumpingSetup,
  OutReason,
} from '@touchline/core'

export const jumpingSetup: JumpingSetup = {
  id: 'harbour-jumping',
  sport: 'jumping',
  name: 'Harbour Grand Prix',
  colour: '#1d4ed8',
  entrants: [
    { number: 12, rider: 'Imogen Vale', horse: 'Harbour Light' },
    { number: 27, rider: 'Tomas Reyes', horse: 'Copper Kettle' },
    { number: 31, rider: 'Rosa Lindqvist', horse: 'Nightjar' },
    { number: 45, rider: 'Ade Okafor', horse: 'Second Tide' },
    { number: 58, rider: 'Hana Ito', horse: 'Marble Arch' },
    { number: 63, rider: 'Jonah Price', horse: 'Tin Whistle' },
    { number: 70, rider: 'Maeve Doyle', horse: 'Quiet Storm' },
    { number: 84, rider: 'Leo Hart', horse: 'Bramble' },
  ],
  course: {
    fences: ['1', '2', '3', '4', '5', '6', '7A', '7B', '8', '9', '10', '11', '12'],
    allowedMs: 78_000,
  },
  jumpOff: { fences: ['1', '3', '5', '7A', '7B', '9', '12'], allowedMs: 45_000 },
  againstClock: false,
  refusals: 2,
}

export const dressageSetup: DressageSetup = {
  id: 'northgate-dressage',
  sport: 'dressage',
  name: 'Northgate Young Rider Test',
  colour: '#6d28d9',
  entrants: [
    { number: 7, rider: 'Clara Voss', horse: 'Silver Birch' },
    { number: 11, rider: 'Idris Kone', horse: 'Larkspur' },
    { number: 19, rider: 'Nell Archer', horse: 'Foxglove' },
    { number: 23, rider: 'Pavel Novak', horse: 'Old Copper' },
    { number: 30, rider: 'Sofia Brandt', horse: 'Halfpenny' },
    { number: 36, rider: 'Will Tanner', horse: 'Greylag' },
  ],
  // Made up for this script, so it isn't any real test.
  movements: [
    { name: 'Enter, halt and salute', times: 1 },
    { name: 'Medium trot', times: 1 },
    { name: 'Shoulder-in left', times: 1 },
    { name: 'Shoulder-in right', times: 1 },
    { name: 'Half-pass left', times: 2 },
    { name: 'Half-pass right', times: 2 },
    { name: 'Extended walk', times: 2 },
    { name: 'Flying change', times: 1 },
    { name: 'Extended canter', times: 1 },
    { name: 'Halt and salute', times: 1 },
    { name: 'Harmony', times: 1, collective: true },
    { name: 'Rider’s position and seat', times: 2, collective: true },
  ],
  judges: ['E', 'C', 'M'],
  errors: 'young',
}

/** Writes a log in real time, one pair after another. */
export class FieldScript {
  readonly events: FieldEvent[] = []
  #id: string
  #wall: number
  #ride: { entrant: number; round: 1 | 2 } = { entrant: 1, round: 1 }

  constructor(id: string, start: string) {
    this.#id = id
    this.#wall = Date.parse(start)
  }

  add(entry: FieldBody): this {
    const seq = this.events.length + 1
    const at = new Date(this.#wall).toISOString()
    this.events.push({ ...entry, id: `${this.#id}-${seq}`, matchId: this.#id, seq, at })
    return this
  }
  wait(seconds: number): this {
    this.#wall += Math.round(seconds * 1000)
    return this
  }
  enter(entrant: number, round: 1 | 2 = 1): this {
    this.#ride = { entrant, round }
    return this.wait(60).add({ type: 'enter', ...this.#ride })
  }
  out(reason: OutReason): this {
    return this.wait(5).add({ type: 'out', reason, ...this.#ride })
  }
  /** Rides a course. Faults are given as seconds after the start line, kind and fence. */
  jump(seconds: number | null, ...faults: [number, FaultKind, string][]): this {
    this.wait(30).add({ type: 'go', ...this.#ride })
    let gone = 0
    for (const [at, kind, fence] of faults) {
      this.wait(at - gone).add({ type: 'fault', kind, fence, ...this.#ride })
      gone = at
    }
    return seconds === null
      ? this
      : this.wait(seconds - gone).add({
          type: 'finish',
          timeMs: Math.round(seconds * 1000),
          ...this.#ride,
        })
  }
  /** Marks for movements in a row, from the one given: one list for each movement. */
  marks(from: number, ...rows: number[][]): this {
    rows.forEach((marks, i) =>
      this.wait(25).add({ type: 'marks', movement: from + i, marks, ...this.#ride }),
    )
    return this
  }
  error(): this {
    return this.wait(5).add({ type: 'error', ...this.#ride })
  }
  finish(): this {
    return this.wait(10).add({ type: 'finish', ...this.#ride })
  }
}

const jumping = new FieldScript(jumpingSetup.id, '2027-05-08T13:00:00.000Z')
jumping.enter(12).jump(74.31)
jumping.enter(27).jump(72.9, [41, 'down', '7B'])
jumping.enter(31).jump(76.88)
jumping.enter(45).jump(84.2, [26, 'refusal', '5'])
jumping.enter(58).jump(null, [49, 'refusal', '9'], [61, 'refusal', '9'])
jumping.enter(63).jump(null, [22, 'down', '4'], [43, 'down', '7B']).out('retired')
jumping.enter(70).jump(77.95).add({ type: 'highlight', note: 'Turn to the last' })
jumping.enter(84).jump(79.4)
jumping.wait(600)
jumping.enter(12, 2).jump(38.72, [30, 'down', '9'])
jumping.enter(31, 2).jump(41.05)
jumping.enter(70, 2).jump(39.86)
export const jumpingEvents = jumping.events

/** The same mark from every judge for every movement in a row. */
const all = (mark: number, count: number) => Array.from({ length: count }, () => [mark, mark, mark])
const dressage = new FieldScript(dressageSetup.id, '2027-05-09T09:00:00.000Z')
/** What Voss and Novak have in common: everything but the first mark and the collectives. */
const shared = [
  [7, 7, 7],
  [6.5, 7, 7],
  [7, 7, 6.5],
  [7, 7, 7],
  [6.5, 7, 7],
  [7, 7, 6.5],
  [7, 7, 7],
  [7.5, 7, 7],
  [7, 7, 7],
]
dressage
  .enter(7)
  .marks(0, [7, 7, 6.5], ...shared)
  .finish()
dressage.marks(10, [7, 7, 7], [7, 7.5, 7])
dressage
  .enter(11)
  .marks(0, ...all(7, 4), [7, 7, 7.5])
  .error()
dressage
  .marks(5, ...all(7, 3), [8, 7, 7], [7, 7, 7])
  .finish()
  .marks(10, ...all(7, 2))
dressage.enter(19).marks(0, ...Array.from({ length: 6 }, () => [6.5, 6, 6.5]), [6.5, 4, 6.5])
dressage.marks(7, ...Array.from({ length: 3 }, () => [6.5, 6, 6.5])).finish()
dressage.marks(10, ...Array.from({ length: 2 }, () => [6.5, 6, 6.5]))
dressage
  .enter(23)
  .marks(0, [6.5, 7, 6.5], ...shared)
  .finish()
dressage.marks(10, [7.5, 7, 7], [7, 7.5, 7])
dressage
  .enter(30)
  .marks(0, ...all(6, 2))
  .error()
  .marks(2, ...all(6, 2))
  .error()
dressage.marks(4, ...all(5.5, 2)).error()
dressage.wait(60).add({ type: 'out', entrant: 36, round: 1, reason: 'withdrawn' })
export const dressageEvents = dressage.events
