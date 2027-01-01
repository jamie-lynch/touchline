import { FieldScript, fixtures } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import {
  checkReport,
  deriveField,
  fieldErrors,
  newVideo,
  percentText,
  placeText,
  readContest,
  rideResult,
  shapeOf,
  timeFaults,
  toCsv,
  videoLog,
  writeReport,
  type DressageSetup,
  type FieldEvent,
  type FieldSetup,
  type JumpingSetup,
} from '../src/index.ts'

const jumping = fixtures.jumping as { setup: JumpingSetup; events: FieldEvent[] }
const dressage = fixtures.dressage as { setup: DressageSetup; events: FieldEvent[] }
const begin = () => new FieldScript('t', '2027-05-08T13:00:00.000Z')
const table = (setup: FieldSetup, events: readonly FieldEvent[]) =>
  deriveField(setup, events).placings.map((p) =>
    [placeText(p), p.entrant.rider, rideResult(p.ride), p.jumpOff && rideResult(p.jumpOff)]
      .filter(Boolean)
      .join(' | '),
  )

describe('show jumping, worked out by hand', () => {
  const state = deriveField(jumping.setup, jumping.events)
  it('places everyone', () => {
    // Okafor: one refusal is 4, and 6.20 seconds over is 7. Hart: 1.40 over is 2.
    expect(table(jumping.setup, jumping.events)).toEqual([
      '1st | Maeve Doyle | 0 / 77.95 | 0 / 39.86',
      '2nd | Rosa Lindqvist | 0 / 76.88 | 0 / 41.05',
      '3rd | Imogen Vale | 0 / 74.31 | 4 / 38.72',
      '4th | Leo Hart | 2 / 79.40',
      '5th | Tomas Reyes | 4 / 72.90',
      '6th | Ade Okafor | 11 / 84.20',
      'Hana Ito | Eliminated',
      'Jonah Price | Retired',
    ])
    expect(state).toMatchObject({ finished: true, current: null, warnings: [], issues: [] })
  })
  it('sends the clear rounds to the jump-off in their starting order', () => {
    const first = jumping.events.filter((e) => !('round' in e && e.round === 2))
    const then = deriveField(jumping.setup, first)
    expect(then.jumpingOff.map((e) => e.number)).toEqual([12, 31, 70])
    expect(then).toMatchObject({ finished: false, round: 2 })
    expect(then.waiting.map((e) => e.number)).toEqual([12, 31, 70])
    expect(table(jumping.setup, first).slice(0, 4)).toEqual([
      'Equal 1st | Imogen Vale | 0 / 74.31',
      'Equal 1st | Rosa Lindqvist | 0 / 76.88',
      'Equal 1st | Maeve Doyle | 0 / 77.95',
      '4th | Leo Hart | 2 / 79.40',
    ])
  })
  it('writes a report that its own check agrees with', () => {
    const report = writeReport(jumping.setup, jumping.events)
    expect(report).toContain('# Maeve Doyle and Quiet Storm win the Harbour Grand Prix')
    expect(report).toContain(
      'Maeve Doyle and Quiet Storm won the Harbour Grand Prix with a clear round in 39.86 seconds in the jump-off. Rosa Lindqvist and Nightjar were second, 1.19 seconds slower.',
    )
    expect(report).toContain(
      '3 of 8 pairs jumped clear inside the time allowed of 78 seconds, and 3 went through to the jump-off.',
    )
    expect(report).toContain('Fence 7B caused the most trouble. It was knocked down 2 times.')
    expect(report).toContain('Hana Ito was eliminated and Jonah Price retired.')
    expect(checkReport(jumping.setup, jumping.events, report)).toEqual([])
    const wrong = report.replace('39.86', '39.99').replace('Rosa', 'Rita')
    expect(checkReport(jumping.setup, jumping.events, wrong).map((d) => d.text)).toEqual([
      '99',
      'Rita',
    ])
  })
  it('makes clips of faults and results', () => {
    const rows = videoLog(jumping.setup, jumping.events, newVideo)
    // Six faults in the first round and one in the jump-off, nine finishes and one retired. The
    // highlight is already covered by the clip of Doyle's finish.
    expect(rows.filter((r) => r.clip?.use)).toHaveLength(6 + 1 + 9 + 1)
    const csv = toCsv(jumping.setup, rows)
    expect(csv).toContain('Round,Number,Rider,Horse,Action,Fence,Penalties,Time,Result')
    expect(csv).toContain('First round,45,Ade Okafor,Second Tide,Refusal at fence 5,5,4,')
    expect(csv).toContain('First round,45,Ade Okafor,Second Tide,Finishes in 84.20,,11,84.20,6th')
  })
})

describe('show jumping rules', () => {
  const { setup } = jumping
  const two: JumpingSetup = { ...setup, entrants: setup.entrants.slice(0, 2) }
  it('charges a penalty for each second started', () => {
    expect([78_000, 78_010, 79_000, 79_010].map((t) => timeFaults(t, setup.course))).toEqual([
      0, 1, 1, 2,
    ])
  })
  it('eliminates on the second refusal, or the third where that is the rule', () => {
    const script = begin().enter(12).jump(null, [20, 'refusal', '3'], [30, 'refusal', '4'])
    expect(deriveField(setup, script.events).rides[0]).toMatchObject({ status: 'out' })
    const national: JumpingSetup = { ...setup, refusals: 3 }
    expect(deriveField(national, script.events).rides[0]).toMatchObject({
      status: 'riding',
      jump: { total: 12 },
    })
    script.add({ type: 'fault', kind: 'refusal', entrant: 12, round: 1 })
    expect(deriveField(national, script.events).rides[0]).toMatchObject({ why: 'Eliminated' })
  })
  it('eliminates at twice the time allowed', () => {
    const at = (s: number) => deriveField(setup, begin().enter(12).jump(s).events).rides[0]!.status
    expect([at(156), at(156.01)]).toEqual(['done', 'out'])
  })
  it('has no jump-off for one clear round', () => {
    const script = begin().enter(12).jump(70).enter(27).jump(70, [10, 'down', '1'])
    expect(deriveField(two, script.events)).toMatchObject({ finished: true, jumpingOff: [] })
  })
  it('jumps off for first place even when nobody was clear', () => {
    const script = begin()
      .enter(12)
      .jump(70, [10, 'down', '1'])
      .enter(27)
      .jump(71, [9, 'down', '2'])
    expect(deriveField(two, script.events).jumpingOff).toHaveLength(2)
  })
  it('puts pairs out of the jump-off last of those in it, sharing the place', () => {
    const script = begin()
    for (const n of [12, 27, 31]) script.enter(n).jump(70)
    script.enter(45).jump(70, [10, 'down', '1'])
    script
      .enter(12, 2)
      .jump(null)
      .out('retired')
      .enter(27, 2)
      .jump(40)
      .enter(31, 2)
      .out('withdrawn')
    expect(table({ ...setup, entrants: setup.entrants.slice(0, 4) }, script.events)).toEqual([
      '1st | Tomas Reyes | 0 / 70.00 | 0 / 40.00',
      'Equal 2nd | Imogen Vale | 0 / 70.00 | Retired',
      'Equal 2nd | Rosa Lindqvist | 0 / 70.00 | Withdrawn',
      '4th | Ade Okafor | 4 / 70.00',
    ])
  })
  it('splits equal scores by time only against the clock', () => {
    const script = begin().enter(12).jump(71).enter(27).jump(70)
    const timed: JumpingSetup = { ...two, jumpOff: null, againstClock: true }
    expect(table(timed, script.events)[0]).toBe('1st | Tomas Reyes | 0 / 70.00')
    expect(table({ ...timed, againstClock: false }, script.events)[0]).toBe(
      'Equal 1st | Imogen Vale | 0 / 71.00',
    )
  })
  it('works everything out again after a correction', () => {
    const fault = jumping.events.find((e) => e.type === 'fault')!
    const voided = [
      ...jumping.events,
      { type: 'void', id: 'v', matchId: 't', seq: 999, at: fault.at, target: fault.id } as const,
    ]
    const state = deriveField(setup, voided)
    // Reyes is now clear, so has still to jump off.
    expect(state.waiting.map((e) => e.number)).toEqual([27])
    expect(state.finished).toBe(false)
  })
  it('refuses entries that mean nothing here', () => {
    const at = {
      id: 'x',
      matchId: 't',
      seq: 1,
      at: '2027-05-08T13:00:00.000Z',
      entrant: 12,
      round: 1,
    } as const
    const why = (e: object) => fieldErrors(setup, { ...at, ...e } as FieldEvent)
    expect(why({ type: 'fault', kind: 'down', fence: '19' })).toEqual(['There is no fence 19'])
    expect(why({ type: 'fault', kind: 'down', fence: '2', round: 2 })).toEqual([
      'There is no fence 2',
    ])
    expect(why({ type: 'finish' })).toEqual(['Enter the time'])
    expect(why({ type: 'error' })).toHaveLength(1)
    expect(why({ type: 'enter', entrant: 99 })).toHaveLength(1)
    expect(why({ type: 'enter' })).toEqual([])
  })
  it('warns when a ride was left without a result', () => {
    const script = begin().enter(12).jump(null).enter(27)
    expect(deriveField(setup, script.events).warnings.map((w) => w.message)).toEqual([
      'Imogen Vale has no result yet',
    ])
  })
  it('keeps riders who are in the log', () => {
    const next = { ...setup, entrants: setup.entrants.slice(1) }
    expect(shapeOf(setup).fixed(setup, next)).toMatch(/^Number 12 can’t be taken off/)
    expect(shapeOf(setup).fixed(setup, { ...setup, entrants: setup.entrants.toReversed() })).toBe(
      null,
    )
  })
  it('explains a start list with the same number twice', () => {
    const { id: _, ...rest } = setup
    const entrants = [setup.entrants[0]!, setup.entrants[0]!]
    expect(readContest(rest).success).toBe(true)
    expect(readContest({ ...rest, entrants }).error?.issues[0]?.message).toBe(
      'Two horses have the same number',
    )
  })
})

describe('dressage, worked out by hand', () => {
  const state = deriveField(dressage.setup, dressage.events)
  const ride = (n: number) => state.rides.find((r) => r.entrant.number === n)!
  it('adds up each judge out of 160, then averages them', () => {
    // Voss has 111, 113 and 110 marks.
    expect(ride(7).test).toMatchObject({ judges: [69.375, 70.625, 68.75], percent: 69.583 })
    // Kone has 113, 112 and 113, less half a point for one error.
    expect(ride(11).test).toMatchObject({ judges: [70.125, 69.5, 70.125], percent: 69.917 })
    // Archer has 104, 92 and 104.
    expect(ride(19).test).toMatchObject({ judges: [65, 57.5, 65], percent: 62.5 })
  })
  it('settles a tie for second by the collective marks', () => {
    expect([ride(7).test!.collective, ride(23).test!.collective]).toEqual([64, 64.5])
    expect(table(dressage.setup, dressage.events)).toEqual([
      '1st | Idris Kone | 69.917%',
      '2nd | Pavel Novak | 69.583%',
      '3rd | Clara Voss | 69.583%',
      '4th | Nell Archer | 62.500%',
      'Sofia Brandt | Eliminated',
      'Will Tanner | Withdrawn',
    ])
    expect(state).toMatchObject({ finished: true, warnings: [], issues: [] })
  })
  it('writes a report that its own check agrees with', () => {
    const report = writeReport(dressage.setup, dressage.events)
    expect(report).toContain(
      'Idris Kone and Larkspur won the Northgate Young Rider Test with 69.917%. Pavel Novak and Old Copper were second with 69.583%.',
    )
    expect(report).toContain('between 69.500%, from C, and 70.125%, from')
    expect(report).toContain('Sofia Brandt was eliminated and Will Tanner withdrew.')
    expect(checkReport(dressage.setup, dressage.events, report)).toEqual([])
  })
})

describe('dressage rules', () => {
  const { setup } = dressage
  const perfect = (s: DressageSetup, errors: number) => {
    const script = begin().enter(7)
    for (let i = 0; i < errors; i++) script.error()
    script.marks(0, ...setup.movements.map(() => [5, 5, 5])).finish()
    const r = deriveField(s, script.events).rides[0]!
    return r.status === 'out' ? r.why : percentText(r.test!.percent!)
  }
  it('charges for errors of course in each way', () => {
    const by = (errors: DressageSetup['errors']) =>
      [0, 1, 2, 3].map((n) => perfect({ ...setup, errors }, n))
    expect(by('senior')).toEqual(['50.000%', '48.000%', 'Eliminated', 'Eliminated'])
    expect(by('young')).toEqual(['50.000%', '49.500%', '48.500%', 'Eliminated'])
    // 2 marks of 160 is 1.25, and 6 is 3.75.
    expect(by('national')).toEqual(['50.000%', '48.750%', '46.250%', 'Eliminated'])
  })
  it('shows a percentage of the marks so far, and says what is missing', () => {
    const script = begin().enter(7).marks(0, [8, 6, 7], [6, 6, 7])
    expect(deriveField(setup, script.events).rides[0]!.test).toMatchObject({
      judges: [70, 60, 70],
      percent: 66.667,
      missing: 30,
    })
    script.finish()
    expect(deriveField(setup, script.events).warnings[0]?.message).toBe('30 marks are missing')
  })
  it('leaves ties below third place', () => {
    const five = { ...setup, entrants: setup.entrants.slice(0, 5) }
    const script = begin()
    for (const [n, mark, last] of [
      [7, 9, 9],
      [11, 8, 8],
      [19, 7, 7],
      [23, 6, 6],
      [30, 6, 6],
    ] as const) {
      script.enter(n).marks(0, ...Array.from({ length: 9 }, () => [mark, mark, mark]))
      // Same total, with the collective marks higher for the last pair.
      const swap = n === 30 ? 1 : 0
      script
        .marks(9, [last - swap, last, last], [last + swap, last, last], [last, last, last])
        .finish()
    }
    expect(table(five, script.events).slice(3)).toEqual([
      'Equal 4th | Pavel Novak | 60.000%',
      'Equal 4th | Sofia Brandt | 60.000%',
    ])
  })
  it('keeps the number of judges once there are marks', () => {
    expect(shapeOf(setup).fixed(setup, { ...setup, judges: ['C'] })).toMatch(/is fixed once/)
  })
})
