import { fixtures, MatchScript, ball, card, foul, score, sub, tally } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import {
  activeSuspensions,
  deriveMatch,
  DOUBLE_ZERO,
  eventErrors,
  formatClock,
  formatMinute,
  parseClock,
  globalKeys,
  newMatchSchema,
  parseShirt,
  playedMs,
  playerCount,
  readClock,
  shirt,
  showClock,
  sportOf,
  sports,
  undoTarget,
  voidOf,
  type FoulKind,
  type MatchEvent,
} from '../src/index.ts'

const MIN = 60_000
const rugby = fixtures.rugby.setup
const football = fixtures.football.setup
const kickOff = '2027-01-16T15:00:00.000Z'
const play = (setup = rugby) => new MatchScript(setup, kickOff).start('first')
const codes = (setup: typeof rugby, events: MatchEvent[]) =>
  deriveMatch(setup, events).warnings.map((w) => w.code)
const isScore = (e: MatchEvent) => e.type === 'score'

describe('log', () => {
  it.each(Object.keys(sports) as (keyof typeof sports)[])(
    '%s: ignores arrival order and resends',
    (name) => {
      const { setup, events } = fixtures[name]
      const expected = deriveMatch(setup, events)
      // Deterministic shuffle: 7 shares no factor with the length once adjusted.
      const n = events.length % 7 === 0 ? 11 : 7
      const shuffled = events.map((_, i) => events[(i * n) % events.length]!)
      expect(new Set(shuffled).size).toBe(events.length)
      expect(deriveMatch(setup, [...shuffled, ...events.slice(0, 20)])).toEqual(expected)
    },
  )

  it.each(Object.keys(sports) as (keyof typeof sports)[])('%s: any entry can be voided', (name) => {
    const { setup, events } = fixtures[name]
    const facts = events.filter((e) => ['score', 'card', 'tally', 'possession'].includes(e.type))
    for (const e of facts) {
      const undo = { ...events.at(-1)!, id: 'x', seq: 999, type: 'void', target: e.id }
      const withVoid = deriveMatch(setup, [...events, undo as MatchEvent])
      // Removing an entry also strands corrections to it, which only affects warnings.
      const without = deriveMatch(
        setup,
        events.filter((x) => x !== e),
      )
      expect(withVoid.score).toEqual(without.score)
      expect(withVoid.stats).toEqual(without.stats)
      expect(withVoid.cards).toEqual(without.cards)
      expect(withVoid.possession.bankedMs).toEqual(without.possession.bankedMs)
    }
  })

  it('works part-way through a match', () => {
    const { setup, events } = fixtures.football
    for (let i = 0; i <= events.length; i++) {
      const s = deriveMatch(setup, events.slice(0, i))
      expect(s.finished).toBe(i === events.length)
      expect(s.winner === null).toBe(i !== events.length)
    }
  })
})

describe('corrections', () => {
  it('can undo an undo', () => {
    const m = play()
      .at('5:00', score('home', 'try', 14))
      .void('5:10', isScore)
      .void('5:20', (e) => e.type === 'void')
    expect(deriveMatch(rugby, m.events).score.home).toBe(5)
  })

  it('undo steps back through what still stands', () => {
    const m = play().at('5:00', score('home', 'try'), score('home', 'conversion'))
    const [, tryEvent, conversion] = m.events
    expect(undoTarget(sports.rugby, m.events)).toBe(conversion)
    m.at('5:01', { type: 'void', target: conversion!.id })
    expect(undoTarget(sports.rugby, m.events)).toBe(tryEvent)
  })

  it('undo removes a score whole, even if its scorer was added afterwards', () => {
    const m = play().at('5:00', score('home', 'try')).amend('5:03', isScore, { player: 14 })
    expect(undoTarget(sports.rugby, m.events)).toMatchObject({ id: m.events[1]!.id, player: 14 })
  })

  it('finds the void that is holding an entry down', () => {
    const m = play().at('5:00', score('home', 'try')).void('5:10', isScore)
    const id = m.events[1]!.id
    expect(voidOf(m.events, deriveMatch(rugby, m.events).voided, id)).toBe(m.events[2])
    m.void('5:20', (e) => e.type === 'void')
    expect(voidOf(m.events, deriveMatch(rugby, m.events).voided, id)).toBeUndefined()
  })

  it('undoing an amendment restores the original', () => {
    const m = play()
      .at('5:00', score('home', 'try', 14))
      .amend('6:00', isScore, { team: 'away' })
    expect(deriveMatch(rugby, m.events).score).toEqual({ home: 0, away: 5 })
    m.void('7:00', (e) => e.type === 'amend')
    expect(deriveMatch(rugby, m.events).score).toEqual({ home: 5, away: 0 })
  })

  it('applies several amendments in order, and can clear a player', () => {
    const m = play()
      .at('5:00', score('home', 'try', 14))
      .amend('6:00', isScore, { player: 11 })
      .amend('7:00', isScore, { player: null, kind: 'dropGoal' })
    const s = deriveMatch(rugby, m.events)
    expect(s.score.home).toBe(3)
    expect(s.timeline[0]!.event).not.toHaveProperty('player')
  })

  it('ignores a correction that makes no sense, and says so', () => {
    const m = play()
      .at('5:00', score('home', 'try'))
      .amend('6:00', isScore, { kind: 'goal' })
      .at('7:00', { type: 'void', target: 'nothing' })
    const s = deriveMatch(rugby, m.events)
    expect(s.score.home).toBe(5)
    expect(s.warnings.map((w) => w.code).sort()).toEqual(['bad-amend', 'bad-target'])
  })

  it('puts a score added late where it happened', () => {
    const m = play().at('20:00', score('away', 'penaltyGoal'))
    const late = { ...m.events[1]!, id: 'late', seq: 99, team: 'home', clockMs: 10 * MIN }
    const s = deriveMatch(rugby, [...m.events, late as MatchEvent])
    expect(s.timeline.map((t) => t.score)).toEqual([
      { home: 3, away: 0 },
      { home: 3, away: 3 },
    ])
  })
})

describe('clock', () => {
  it('runs in real time and holds when stopped', () => {
    const m = play()
    const at = (iso: string) => readClock(deriveMatch(rugby, m.events).clock, new Date(iso))
    expect(at('2027-01-16T15:03:00.000Z')).toBe(3 * MIN)
    m.at('5:00', { type: 'clock', action: 'stop' })
    expect(at('2027-01-16T15:30:00.000Z')).toBe(5 * MIN)
    m.wait(60).at('5:00', { type: 'clock', action: 'start' })
    expect(at('2027-01-16T15:07:00.000Z')).toBe(6 * MIN)
  })

  it('can be corrected without inventing possession', () => {
    const m = play()
      .at('0:00', ball('home'))
      .at('5:00', { type: 'clockSet', toMs: 6 * MIN })
      .at('8:00', ball(null))
    expect(deriveMatch(rugby, m.events).possession.bankedMs.home).toBe(7 * MIN)
  })

  it('formats clocks and minutes', () => {
    expect(formatClock(23 * MIN + 42_999)).toBe('23:42')
    expect(formatClock(105 * MIN)).toBe('105:00')
    const minute = (period: string, ms: number) => formatMinute(sports.football, period, ms)
    expect(minute('first', 0)).toBe("1'")
    expect(minute('first', 45 * MIN - 1)).toBe("45'")
    expect(minute('first', 46.5 * MIN)).toBe("45+2'")
    expect(minute('second', 46.5 * MIN)).toBe("47'")
    expect(minute('second', 93 * MIN)).toBe("90+4'")
  })
})

describe('warnings never block', () => {
  it('conversion without a try', () => {
    const m = play().at('5:00', score('home', 'conversion', 10))
    expect(codes(rugby, m.events)).toEqual(['nothing-to-follow'])
    expect(deriveMatch(rugby, m.events).score.home).toBe(2)
  })

  it('penalty tries are not converted', () => {
    const m = play().at('5:00', score('home', 'penaltyTry'), score('home', 'conversion', 10))
    expect(codes(rugby, m.events)).toEqual(['nothing-to-follow'])
  })

  it('unknown, benched and sent-off players', () => {
    const m = play()
      .at('5:00', score('home', 'try', 99), score('home', 'try', 20), card('home', 'red', 8))
      .at('6:00', score('home', 'try', 8))
    expect(codes(rugby, m.events)).toEqual(['not-in-squad', 'not-on-pitch', 'suspended'])
    expect(deriveMatch(rugby, m.events).score.home).toBe(15)
  })

  it('substitution limit, which a match can change', () => {
    const m = play(football)
    for (let i = 0; i < 5; i++) m.at('5:00', sub('home', i + 1, i + 12))
    expect(codes(football, m.events)).toEqual([])
    expect(codes({ ...football, settings: { maxSubs: 3 } }, m.events)).toEqual([
      'too-many-subs',
      'too-many-subs',
    ])
  })
})

describe('discipline', () => {
  const count = (m: MatchScript, clock: number) => {
    const s = deriveMatch(rugby, m.events)
    return playerCount(sports.rugby, s, 'home', playedMs(sports.rugby, s, 'first', clock))
  }

  it('a red while in the sin bin leaves one gap, not two', () => {
    const m = play()
      .at('5:00', card('home', 'yellow', 7))
      .at('6:00', card('home', 'red', 7))
    expect(count(m, 7 * MIN)).toBe(14)
    expect(count(m, 30 * MIN)).toBe(14)
  })

  it('cards with no player yet are treated as different players', () => {
    const m = play().at('5:00', card('home', 'yellow'), card('home', 'yellow'))
    expect(count(m, 6 * MIN)).toBe(13)
    expect(deriveMatch(rugby, m.events).cards.home).toEqual({ yellow: 2, red: 0 })
  })

  it('voiding the first yellow stops the second being a red', () => {
    const m = play()
      .at('5:00', card('home', 'yellow', 7))
      .at('20:00', card('home', 'yellow', 7))
    expect(deriveMatch(rugby, m.events).cards.home).toEqual({ yellow: 1, red: 1 })
    m.at('21:00', { type: 'void', target: m.events[1]!.id })
    expect(deriveMatch(rugby, m.events).cards.home).toEqual({ yellow: 1, red: 0 })
  })
})

describe('validation', () => {
  it('rejects entries from the wrong sport or an impossible clock', () => {
    const [, goal, tackle] = play(football).at(
      '5:00',
      score('home', 'goal'),
      tally('home', 'save'),
    ).events
    expect(eventErrors(sports.rugby, goal!)).toHaveLength(1)
    expect(eventErrors(sports.rugby, tackle!)).toHaveLength(1)
    expect(eventErrors(sports.football, goal!)).toEqual([])
    expect(eventErrors(sports.football, { ...goal!, period: 'second' })).toHaveLength(1)
    // Names inherited from Object must not pass as score kinds.
    expect(eventErrors(sports.football, { ...goal!, kind: 'toString' } as MatchEvent)).toHaveLength(
      1,
    )
  })
})

describe.each(Object.values(sports))('$name settings', (sport) => {
  it('never uses one key for two things', () => {
    const keys = [
      ...Object.keys(globalKeys),
      ...Object.values(sport.scores).map((s) => s.key),
      ...Object.values(sport.tallies).map((t) => t.key),
      ...Object.values(sport.cards).map((c) => c.key),
      ...Object.values(sport.fouls?.kinds ?? {}).map((f) => f.key),
      sport.subKey,
    ]
    expect(keys.toSorted()).toEqual([...new Set(keys)].toSorted())
  })

  it('builds stats only from things that exist, using every one but own goals and time-outs', () => {
    const known = [sport.scores, sport.tallies, sport.fouls?.kinds ?? {}].flatMap(Object.keys)
    const used = new Set(sport.stats.flatMap((s) => [...s.counts, ...(s.misses ?? [])]))
    expect([...used].filter((id) => !known.includes(id))).toEqual([])
    expect(known.filter((id) => !used.has(id) && !['ownGoal', 'timeout'].includes(id))).toEqual([])
  })
})

describe('clock that counts down', () => {
  const { hockey, rugby } = sports
  it('shows the time left, and reads it back', () => {
    expect(showClock(hockey, 'q2', 15 * MIN)).toBe('15:00')
    expect(showClock(hockey, 'q2', 20 * MIN + 10_000)).toBe('9:50')
    // Not 0:00 until the time has gone, and no lower after that.
    expect(showClock(hockey, 'q2', 30 * MIN - 1)).toBe('0:01')
    expect(showClock(hockey, 'q2', 31 * MIN)).toBe('0:00')
    expect(parseClock(hockey, 'q2', '9:50')).toBe(20 * MIN + 10_000)
    expect(parseClock(rugby, 'second', '49:50')).toBe(49 * MIN + 50_000)
    expect(parseClock(hockey, 'q2', 'soon')).toBeNull()
  })
  it('has no added time', () => {
    expect(formatMinute(hockey, 'q1', 15 * MIN + 5000)).toBe("15'")
  })
})

describe('period length', () => {
  it('moves everything after it', () => {
    const sport = sportOf({ sport: 'hurling', settings: { periodMs: 30 * MIN } })
    expect(sport.periods.map((p) => p.startMs / MIN)).toEqual([0, 30, 60, 70, 80])
    expect(sport.periods.map((p) => p.lengthMs / MIN)).toEqual([30, 30, 10, 10, 0])
  })
  it('leaves the usual length alone', () => {
    for (const s of Object.values(sports)) {
      let end = 0
      for (const p of s.periods) {
        expect(p.startMs).toBe(end)
        end += p.lengthMs
      }
      expect(s.periods[0]!.lengthMs).toBe(s.defaults.periodMs)
    }
  })
})

it('allows extra substitutions in extra time, and any number in hockey', () => {
  const { setup } = fixtures.hurling
  const m = play(setup)
  for (let i = 0; i < 5; i++) m.at('5:00', sub('home', i + 1, i + 16))
  m.at('6:00', sub('home', 16, 1))
  expect(codes(setup, m.events)).toEqual(['too-many-subs'])
  m.start('extraFirst').at('71:00', sub('home', 17, 2), sub('home', 18, 3))
  expect(codes(setup, m.events)).toEqual(['too-many-subs'])
  m.at('72:00', sub('home', 19, 4))
  expect(codes(setup, m.events)).toEqual(['too-many-subs', 'too-many-subs'])

  const hockey = new MatchScript(fixtures.hockey.setup, kickOff).start('q1')
  for (let i = 0; i < 20; i++) hockey.at('5:00', i % 2 ? sub('home', 12, 7) : sub('home', 7, 12))
  expect(codes(fixtures.hockey.setup, hockey.events)).toEqual([])
})

it('rejects a card the sport does not have', () => {
  const [, green] = play().at('5:00', card('home', 'green', 7)).events
  expect(eventErrors(sports.rugby, green!)).toEqual(['Rugby union has no green card'])
  expect(eventErrors(sports.hockey, { ...green!, period: 'q1' })).toEqual([])
})

describe('hockey cards', () => {
  const { setup } = fixtures.hockey
  const start = () => new MatchScript(setup, kickOff).start('q1')

  it('warns if a card is no higher than the last, but still counts it', () => {
    const m = start()
      .at('1:00', card('home', 'green', 7))
      .at('5:00', card('home', 'green', 7))
      .at('8:00', card('home', 'yellow', 7))
    expect(codes(setup, m.events)).toEqual(['card-not-higher'])
    expect(deriveMatch(setup, m.events).warnings[0]!.message).toBe(
      'HAR 7 already has a green card, so this should be a higher one',
    )
    expect(deriveMatch(setup, m.events).cards.home).toEqual({ green: 2, yellow: 1, red: 0 })
    // Both yellows are the same card, whichever length comes first.
    m.at('14:00', card('home', 'longYellow', 7))
    expect(codes(setup, m.events)).toEqual(['card-not-higher', 'card-not-higher'])
  })

  it('leaves out team cards with no player, and other players', () => {
    const m = start()
      .at('1:00', card('home', 'green', 7), card('home', 'green'), card('home', 'green'))
      .at('2:00', card('home', 'green', 8), card('away', 'green', 7))
      .at('5:00', card('home', 'red', 7))
    expect(codes(setup, m.events)).toEqual([])
  })

  it('times a new card from when it is given, dropping what was left of the old one', () => {
    const m = start()
      .at('1:00', card('home', 'green', 7))
      .at('2:00', card('home', 'yellow', 7))
    const s = deriveMatch(setup, m.events)
    expect(activeSuspensions(s, 2.5 * MIN).map((x) => x.untilPlayedMs)).toEqual([7 * MIN])
    expect(playerCount(sports.hockey, s, 'home', 7 * MIN - 1)).toBe(10)
    expect(playerCount(sports.hockey, s, 'home', 7 * MIN)).toBe(11)
  })
})

describe('basketball fouls', () => {
  const setup = fixtures.basketball.setup
  const start = () => new MatchScript(setup, kickOff).start('q1')
  const out = (events: MatchEvent[]) => deriveMatch(setup, events).fouls!.home.out

  it('puts a player out after two serious fouls, or one disqualifying', () => {
    const two = (a: FoulKind, b: FoulKind) =>
      out(
        start()
          .at('1:00', foul('home', a, 4))
          .at('2:00', foul('home', b, 4)).events,
      )
    expect(two('technical', 'flagrant')).toEqual([4])
    expect(two('flagrant', 'flagrant')).toEqual([4])
    expect(two('technical', 'minorTechnical')).toEqual([])
    expect(two('disruptive', 'flagrant')).toEqual([])
    expect(out(start().at('1:00', foul('home', 'disqualifying', 4)).events)).toEqual([4])
  })

  it('warns if a player who is out carries on, but not when they are replaced', () => {
    const gone = () => start().at('1:00', foul('home', 'disqualifying', 4))
    expect(codes(setup, gone().at('2:00', score('home', 'twoPointer', 4)).events)).toEqual(['out'])
    expect(codes(setup, gone().at('1:00', sub('home', 4, 9)).events)).toEqual([])
    const back = gone()
      .at('1:00', sub('home', 4, 9))
      .at('5:00', sub('home', 9, 4))
    expect(codes(setup, back.events)).toEqual(['out'])
  })

  it('can allow six', () => {
    const script = start()
    for (let m = 1; m <= 5; m++) script.at(`${m}:00`, foul('home', 'personal', 4))
    expect(out(script.events)).toEqual([4])
    const six = { ...setup, settings: { foulLimit: 6 } }
    expect(deriveMatch(six, script.events).fouls!.home.out).toEqual([])
  })

  it('warns about a third time-out in the first half', () => {
    const script = start()
    for (let m = 1; m <= 3; m++) script.at(`${m}:00`, tally('away', 'timeout'))
    expect(codes(setup, script.events)).toEqual(['too-many'])
  })
})

it('keeps 0 and 00 apart, and only where players can wear them', () => {
  expect(['0', '00', '7', '07', '100'].map(parseShirt)).toEqual([0, DOUBLE_ZERO, 7, null, null])
  expect([0, DOUBLE_ZERO, 7].map(shirt)).toEqual(['0', '00', '7'])
  const { id: _, ...match } = fixtures.basketball.setup
  expect(newMatchSchema.safeParse(match).success).toBe(true)
  expect(newMatchSchema.safeParse({ ...match, sport: 'rugby' }).success).toBe(false)
})
