import { deriveCricket, type CricketEvent } from '@touchline/core'
import { cricketEvents, cricketSetup as setup } from '@touchline/fixtures'
import { expect, it } from 'vitest'
import {
  pressCricket,
  ready,
  restoreCricket,
  undoCricket,
  type CricketEntry,
} from '../src/cricket-entry.ts'

/** Presses keys against a log, as the desk does. Names in <> are single keys. */
function desk(events: CricketEvent[] = []) {
  let entry: CricketEntry = ready
  let message: string | undefined
  let n = 0
  const context = () => ({
    setup,
    state: deriveCricket(setup, events),
    events,
    newId: () => `k${++n}`,
  })
  const take = (r: ReturnType<typeof pressCricket>) => {
    for (const d of r.log)
      events = [
        ...events,
        {
          ...d.body,
          id: d.id,
          matchId: setup.id,
          seq: events.length + 1,
          at: '2027-06-12T17:30:00.000Z',
        } as CricketEvent,
      ]
    entry = r.entry
    message = r.message
  }
  const self = {
    press(keys: string) {
      for (const [, name, k] of keys.matchAll(/<(\w+)>|(.)/g))
        take(pressCricket(entry, name ?? k!, context()))
      return self
    },
    undo() {
      const { undone, ...r } = undoCricket(entry, context())
      take(r)
      return undone
    },
    restore: (id: string) => take({ entry, log: restoreCricket(context(), id) }),
    get last() {
      const { id: _, matchId: __, seq: ___, at: ____, ...body } = events.at(-1)!
      return body
    },
    get state() {
      return context().state
    },
    get entry() {
      return entry
    },
    get message() {
      return message
    },
  }
  return self
}
const started = () => desk().press('F1<Enter>7<Enter>11<Enter>')

it('starts an innings with two batters and a bowler', () => {
  const d = started()
  expect(d.state.need).toBeNull()
  expect(d.state.current).toMatchObject({ team: 'home', ends: [1, 7], bowler: 11 })
})
it('asks for each before a ball can be logged', () => {
  const d = desk().press('4')
  expect(d.message).toBe('Who bats: F or J')
  // A number is somebody's shirt until both are in.
  expect(d.press('F1<Enter>w').message).toBe('Choose the batter first')
  expect(d.press('7<Enter>w').message).toBe('Choose the bowler first')
})
it('logs runs with one key', () => {
  const d = started()
  expect(d.press('1').last).toEqual({ type: 'ball', runs: 1 })
  expect(d.press('4').last).toEqual({ type: 'ball', runs: 4, boundary: true })
  expect(d.press('6').last).toEqual({ type: 'ball', runs: 6, boundary: true })
  expect(d.press('.').last).toEqual({ type: 'ball', runs: 0 })
  expect(d.press('r4').last).toEqual({ type: 'ball', runs: 4 })
})
it('says what kind of ball it was first', () => {
  const d = started()
  expect(d.press('w<Enter>').last).toEqual({ type: 'ball', runs: 0, delivery: 'wide' })
  expect(d.press('w4').last).toEqual({ type: 'ball', runs: 4, delivery: 'wide', boundary: true })
  expect(d.press('n4').last).toEqual({ type: 'ball', runs: 4, delivery: 'noBall', boundary: true })
  expect(d.press('nl1').last).toEqual({ type: 'ball', runs: 1, delivery: 'noBall', off: 'legBye' })
  expect(d.press('b2').last).toEqual({ type: 'ball', runs: 2, off: 'bye' })
  // Pressing again takes it back.
  expect(d.press('ww1').last).toEqual({ type: 'ball', runs: 1 })
  expect(d.press('wb').message).toBe('Runs off a wide all count as wides')
})
it('logs each way of being out', () => {
  const out = (keys: string) => (started().press(keys).last as { wicket: object }).wicket
  expect(out('ob')).toEqual({ how: 'bowled' })
  expect(out('oc14<Enter>')).toEqual({ how: 'caught', fielder: 14 })
  expect(out('oc<Enter>')).toEqual({ how: 'caught' })
  expect(out('or10<Enter>')).toEqual({ how: 'runOut' })
  expect(out('or2121<Enter>')).toEqual({ how: 'runOut', out: 7, fielder: 21 })
  expect(started().press('or2121<Enter>').last).toMatchObject({ runs: 1 })
  expect(started().press('wos6<Enter>').last).toEqual({
    type: 'ball',
    runs: 0,
    delivery: 'wide',
    wicket: { how: 'stumped', fielder: 6 },
  })
})
it('asks for the next batter, and a new bowler after six balls', () => {
  const d = started().press('ob')
  expect(d.state.need).toBe('batter')
  d.press('10<Enter>.....')
  expect(d.state.need).toBe('bowler')
  // Backspace corrects a number before it is logged.
  d.press('31<Backspace>0<Enter>')
  expect(d.state.current!.bowler).toBe(30)
})
it('changes the strike, the bowler in an over, and gives penalty runs', () => {
  const d = started().press('s')
  expect(d.state.current!.ends).toEqual([7, 1])
  expect(d.press('c30<Enter>').state.current!.bowler).toBe(30)
  expect(d.press('pj').last).toEqual({ type: 'penalty', team: 'away' })
})
it('undoes what was being typed first, and then the last entry', () => {
  const d = started().press('4w')
  expect(d.undo()).toBeUndefined()
  expect(d.state.current!.runs).toBe(4)
  const undone = d.undo()!
  expect(d.state.current!.runs).toBe(0)
  d.restore(undone)
  expect(d.state.current!.runs).toBe(4)
})
it('stops once the match is over', () => {
  const d = desk([...cricketEvents])
  expect(d.press('4').message).toBe('The match is over. Undo to carry on.')
  expect(d.press('h').last).toEqual({ type: 'highlight' })
})
