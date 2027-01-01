import { deriveField, type FieldEvent, type FieldSetup } from '@touchline/core'
import { dressageSetup, jumpingSetup } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import { atRest, callIn, pressField, restoreField, undoField } from '../src/field-entry.ts'
import { entrantsText, parseEntrants, parseFences, parseMovements } from '../src/startlist.ts'

/** Presses keys against a growing log, one second apart unless told otherwise. */
function desk(setup: FieldSetup) {
  const events: FieldEvent[] = []
  let entry = atRest
  let now = Date.parse('2027-05-08T13:00:00.000Z')
  let n = 0
  let message: string | undefined
  const context = () => ({
    setup,
    events,
    state: deriveField(setup, events),
    now: new Date(now),
    newId: () => `n${++n}`,
  })
  const apply = (r: ReturnType<typeof pressField>) => {
    for (const d of r.log)
      events.push({
        ...d.body,
        id: d.id,
        matchId: 'm',
        seq: events.length + 1,
        at: new Date(now).toISOString(),
      } as FieldEvent)
    entry = r.entry
    message = r.message
  }
  return {
    events,
    context,
    apply,
    press(...keys: string[]) {
      for (const k of keys) apply(pressField(entry, k, context()))
      return this
    },
    wait(ms: number) {
      now += ms
      return this
    },
    get entry() {
      return entry
    },
    get message() {
      return message
    },
    last: () => events.at(-1) as unknown as Record<string, unknown>,
  }
}

describe('show jumping keys', () => {
  it('logs a whole round, timed from the start line', () => {
    const d = desk(jumpingSetup)
      .press('n', 'g')
      .wait(40_000)
      .press('7', 'b', 'd')
      .wait(34_317)
      .press('f')
    expect(d.events.map((e) => e.type)).toEqual(['enter', 'go', 'fault', 'finish'])
    expect(d.events[2]).toMatchObject({ kind: 'down', fence: '7B', entrant: 12, round: 1 })
    expect(d.last()).toMatchObject({ timeMs: 74_310 })
    d.press('7', '4', '.', '2', '8', 'Enter')
    expect(d.context().state.rides[0]).toMatchObject({
      status: 'done',
      jump: { timeMs: 74_280, total: 4 },
    })
  })
  it('goes straight on when the time was right', () => {
    const d = desk(jumpingSetup).press('n', 'g').wait(70_000).press('f', 'n')
    expect(d.last()).toMatchObject({ type: 'enter', entrant: 27 })
  })
  it('needs the time typed if the start was missed', () => {
    const d = desk(jumpingSetup).press('n', 'f')
    expect(d.events).toHaveLength(1)
    expect(d.press('Enter').message).toMatch(/like 68.42/)
    d.press('7', '1', 'Enter')
    expect(d.last()).toMatchObject({ type: 'finish', timeMs: 71_000 })
  })
  it('won’t log a fence that isn’t there', () => {
    const d = desk(jumpingSetup).press('n', 'g', '1', '9', 'd')
    expect(d.message).toBe('There is no fence 19')
    expect(d.events).toHaveLength(2)
    d.press('Backspace', 'd')
    expect(d.last()).toMatchObject({ fence: '1' })
  })
  it('won’t call in a pair while another is riding', () => {
    const d = desk(jumpingSetup).press('n', 'n')
    expect(d.events).toHaveLength(1)
    expect(d.message).toMatch(/^Imogen Vale has no result yet/)
    d.press('x', 'r')
    expect(d.last()).toMatchObject({ type: 'out', reason: 'retired' })
    // Out of order, because someone isn’t ready.
    d.apply(callIn(d.context(), 45))
    expect(d.last()).toMatchObject({ type: 'enter', entrant: 45 })
  })
  it('undoes and restores', () => {
    const d = desk(jumpingSetup).press('n', 'g', '5', 'r')
    const id = d.last().id as string
    d.apply(undoField(d.entry, d.context()))
    expect(d.context().state.rides[0]!.jump!.total).toBe(0)
    d.apply({ entry: atRest, log: restoreField(d.context(), id) })
    expect(d.context().state.rides[0]!.jump!.total).toBe(4)
    // What is being typed goes first.
    d.press('5')
    const before = d.events.length
    d.apply(undoField(d.entry, d.context()))
    expect([d.entry.typed, d.events.length]).toEqual(['', before])
  })
})

describe('dressage keys', () => {
  it('takes a mark from each judge, then moves on', () => {
    const d = desk(dressageSetup).press('n', '7', '6', '.', 't', 'Enter', '8', '-', '7', 'Enter')
    expect(d.events.slice(1)).toMatchObject([
      { type: 'marks', movement: 0, marks: [7, 6.5, 10] },
      { type: 'marks', movement: 1, marks: [8, null, 7] },
    ])
  })
  it('waits for every judge', () => {
    const d = desk(dressageSetup).press('n', '7', 'Enter')
    expect(d.message).toMatch(/^2 more to come/)
    expect(d.events).toHaveLength(1)
    expect(d.press('7', '7', '7').entry.marks).toEqual([7, 7, 7])
  })
  it('keeps marks being typed when an error is logged', () => {
    const d = desk(dressageSetup).press('n', '7', 'e')
    expect(d.message).toBe('1st error')
    expect(d.entry.marks).toEqual([7])
  })
  it('takes collective marks after the salute', () => {
    const d = desk(dressageSetup).press('n')
    for (let i = 0; i < 10; i++) d.press('6', '6', '6', 'Enter')
    d.press('f', '7', '7', '7', 'Enter')
    expect(d.last()).toMatchObject({ type: 'marks', movement: 10, entrant: 7 })
  })
})

describe('setting up a competition', () => {
  it('reads start lists in the ways people write them', () => {
    expect(
      parseEntrants(
        '12 Imogen Vale, Harbour Light\n\n#3. Ade Okafor\tSecond Tide\nRosa Lindqvist on Nightjar',
      ),
    ).toEqual([
      { number: 12, rider: 'Imogen Vale', horse: 'Harbour Light' },
      { number: 3, rider: 'Ade Okafor', horse: 'Second Tide' },
      { number: 1, rider: 'Rosa Lindqvist', horse: 'Nightjar' },
    ])
    expect(parseEntrants(entrantsText(jumpingSetup.entrants))).toEqual(jumpingSetup.entrants)
  })
  it('reads fences and movements', () => {
    expect(parseFences('1 - 3, 4a 4b 5')).toEqual(['1', '2', '3', '4A', '4B', '5'])
    expect(parseMovements('Half-pass left x2\nHalt')).toEqual([
      { name: 'Half-pass left', times: 2 },
      { name: 'Halt', times: 1 },
    ])
  })
})
