import { fixtures } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import {
  checkReport,
  deriveMatch,
  eventErrors,
  matchEventSchema,
  playedMs,
  playerCount,
  periodScores,
  possessionShare,
  scoringRuns,
  resultText,
  scorers,
  sports,
  writeReport,
} from '../src/index.ts'

const MIN = 60_000

// Expected values here are worked out by hand from the scripts, not copied from output.

describe.each(Object.keys(sports) as (keyof typeof sports)[])('%s script', (name) => {
  const { events } = fixtures[name]
  it('contains only valid events', () => {
    for (const e of events) {
      expect(matchEventSchema.safeParse(e).error).toBeUndefined()
      expect(eventErrors(sports[name], e)).toEqual([])
    }
  })
  it('raises no warnings', () => {
    expect(deriveMatch(fixtures[name].setup, events).warnings).toEqual([])
  })
})

describe('rugby match', () => {
  const { setup, events } = fixtures.rugby
  const state = deriveMatch(setup, events)
  const stat = (id: string) => state.stats.find((s) => s.id === id)?.values

  it('finishes Harbour 24-19 Northgate', () => {
    expect(state.score).toEqual({ home: 24, away: 19 })
    expect(state.finished).toBe(true)
    expect(state.winner).toBe('home')
  })

  it('counts a penalty try as a try but leaves out the disallowed one', () => {
    expect(stat('tries')).toEqual({ home: 3, away: 2 })
    expect(stat('conversions')).toEqual({ home: 2, away: 0 })
    expect(stat('penalties')).toEqual({ home: 1, away: 2 })
    expect(stat('dropGoals')).toEqual({ home: 0, away: 1 })
  })

  it('credits the corrected scorer', () => {
    const try1 = state.timeline.find(
      (t) => t.event.type === 'score' && t.event.team === 'away' && t.event.kind === 'try',
    )
    expect(try1?.event).toMatchObject({ player: 14, clockMs: 23 * MIN + 42_000 })
    expect(try1?.score).toEqual({ home: 7, away: 8 })
  })

  it('carries a sin bin over half-time using playing time', () => {
    // Carded at 38:00 in a half that ran to 42:00: four minutes served, six left.
    const at = (clock: number) =>
      playerCount(sports.rugby, state, 'home', playedMs(sports.rugby, state, 'second', clock))
    expect(at(40 * MIN)).toBe(14)
    expect(at(46 * MIN - 1)).toBe(14)
    expect(at(46 * MIN)).toBe(15)
  })

  it('sends off a player for a second yellow', () => {
    expect(state.cards.away).toEqual({ yellow: 1, red: 1 })
    const played = playedMs(sports.rugby, state, 'second', 83 * MIN)
    expect(playerCount(sports.rugby, state, 'away', played)).toBe(14)
  })

  it('times possession', () => {
    // Harbour 50:22, Northgate 32:50.
    expect(state.possession.bankedMs).toEqual({ home: 3_022_000, away: 1_970_000 })
    expect(possessionShare(state)).toEqual({ home: 61, away: 39 })
  })
})

describe('football match', () => {
  const { setup, events } = fixtures.football
  const state = deriveMatch(setup, events)
  const stat = (id: string) => state.stats.find((s) => s.id === id)?.values

  it('finishes 3-3, Harbour winning 4-3 on penalties', () => {
    expect(state.score).toEqual({ home: 3, away: 3 })
    expect(state.shootout).toEqual({
      home: { scored: 4, taken: 5 },
      away: { scored: 3, taken: 5 },
    })
    expect(state.winner).toBe('home')
  })

  it('gives the own goal to the other side, without counting it as a shot', () => {
    const own = state.timeline.find((t) => t.event.type === 'score' && t.event.kind === 'ownGoal')
    expect(own?.score).toEqual({ home: 1, away: 2 })
    // Harbour: 3 goals and 1 off target. Northgate: 2 goals and 1 on target.
    expect(stat('shots')).toEqual({ home: 4, away: 3 })
    expect(stat('shotsOnTarget')).toEqual({ home: 3, away: 3 })
  })

  it('has no sin bin, so only the second yellow costs a player', () => {
    const at = (clock: number) =>
      playerCount(sports.football, state, 'home', playedMs(sports.football, state, 'second', clock))
    expect(at(77 * MIN)).toBe(11)
    expect(at(78 * MIN)).toBe(10)
  })

  it('applies substitutions', () => {
    expect(state.onPitch.home).toContain(14)
    expect(state.onPitch.home).not.toContain(11)
    expect(state.onPitch.home).toHaveLength(11)
  })
})

const played = (name: keyof typeof sports) => {
  const { setup, events } = fixtures[name]
  const state = deriveMatch(setup, events)
  const sport = sports[name]
  return {
    state,
    sport,
    report: writeReport(setup, events),
    stat: (id: string) => state.stats.find((s) => s.id === id)?.values,
    scorers: (team: 'home' | 'away') => scorers(setup, state, team),
    players: (team: 'home' | 'away', period: string, clock: number) =>
      playerCount(sport, state, team, playedMs(sport, state, period, clock)),
  }
}

it.each(Object.keys(sports) as (keyof typeof sports)[])(
  '%s report passes its own check',
  (name) => {
    const { setup, events } = fixtures[name]
    expect(checkReport(setup, events, writeReport(setup, events))).toEqual([])
  },
)

describe('rugby league match', () => {
  const m = played('league')

  it('finishes Harbour 15-13 Northgate in golden point', () => {
    expect(m.state.score).toEqual({ home: 15, away: 13 })
    expect(m.state.winner).toBe('home')
    expect(m.report).toContain('Harbour beat Northgate 15–13 after extra time')
    expect(m.report).toContain('converted by Lomax')
  })

  it('counts both kinds of drop goal together', () => {
    expect(m.stat('tries')).toEqual({ home: 2, away: 2 })
    expect(m.stat('conversions')).toEqual({ home: 2, away: 1 })
    expect(m.stat('dropGoals')).toEqual({ home: 2, away: 1 })
  })

  it('carries the sin bin over half-time', () => {
    // Off at 35:00 in a half that ran to 40:20, so 4:40 of the ten minutes is left.
    expect(m.players('home', 'second', 44 * MIN + 39_999)).toBe(12)
    expect(m.players('home', 'second', 44 * MIN + 40_000)).toBe(13)
  })

  it('times possession', () => {
    // Harbour 12:00, 19:35 and 3:12. Northgate 28:20 and 20:30.
    expect(m.state.possession.bankedMs).toEqual({ home: 2_087_000, away: 2_930_000 })
  })
})

describe('hockey match', () => {
  const m = played('hockey')

  it('finishes 2-2, Harbour winning the shoot-out 3-2', () => {
    expect(m.state.score).toEqual({ home: 2, away: 2 })
    expect(m.state.shootout).toEqual({
      home: { scored: 3, taken: 5 },
      away: { scored: 2, taken: 5 },
    })
    expect(m.state.winner).toBe('home')
    expect(m.report).toContain('Harbour beat Northgate 3–2 in a shoot-out after a 2–2 draw.')
  })

  it('takes players off for two, five or ten minutes, without adding cards up', () => {
    expect(m.state.cards).toEqual({
      home: { green: 0, yellow: 1, red: 0 },
      away: { green: 1, yellow: 1, red: 0 },
    })
    expect(m.players('away', 'q1', 11 * MIN - 1)).toBe(10)
    expect(m.players('away', 'q1', 11 * MIN)).toBe(11)
    // Off at 28:00 with two minutes of the second quarter left.
    expect(m.players('home', 'q3', 33 * MIN - 1)).toBe(10)
    expect(m.players('home', 'q3', 33 * MIN)).toBe(11)
    // A ten-minute yellow at 50:00, counted with the other yellows.
    expect(m.players('away', 'q4', 60 * MIN - 1)).toBe(10)
    expect(m.players('away', 'q4', 60 * MIN)).toBe(11)
  })

  it('counts every kind of goal as a shot', () => {
    expect(m.stat('shots')).toEqual({ home: 2, away: 3 })
    expect(m.stat('corners')).toEqual({ home: 1, away: 1 })
  })
})

describe('Gaelic football match', () => {
  const m = played('gaelic')

  it('finishes Harbour 2-8 to 1-10 Northgate', () => {
    expect(resultText(m.sport, m.state)).toBe('2-8 to 1-10')
    expect(m.state.score).toEqual({ home: 14, away: 13 })
    expect(m.state.winner).toBe('home')
  })

  it('tells points from play, frees and two-pointers apart', () => {
    expect(m.stat('goals')).toEqual({ home: 2, away: 1 })
    expect(m.stat('points')).toEqual({ home: 3, away: 4 })
    expect(m.stat('frees')).toEqual({ home: 1, away: 4 })
    expect(m.stat('twoPointers')).toEqual({ home: 2, away: 1 })
  })

  it('adds up what each player scored', () => {
    expect(m.scorers('home')).toEqual([
      { label: 'Scorers', names: 'Shiel 2-0, Ronan 0-4 (0-1f), Merrow 0-4' },
    ])
    expect(m.scorers('away')).toEqual([
      { label: 'Scorers', names: 'Orwell 0-6 (0-4f), Lavin 1-1, Kerwin 0-2, Phelan 0-1' },
    ])
  })

  it('makes a red of a yellow and a black', () => {
    expect(m.state.cards).toEqual({
      home: { yellow: 1, black: 0, red: 1 },
      away: { yellow: 0, black: 1, red: 0 },
    })
    expect(m.players('away', 'second', 48 * MIN - 1)).toBe(14)
    expect(m.players('away', 'second', 48 * MIN)).toBe(15)
    expect(m.players('home', 'second', 72 * MIN)).toBe(14)
  })

  it('reports goals one by one and points together', () => {
    expect(m.report).toContain('# Harbour 2-8 Northgate 1-10')
    // Harbour 1, 2 and 1 in the first half. Northgate 1, 1, 1, 1, 1 and 2.
    expect(m.report).toContain('Over the bar, Northgate scored 7 points and Harbour 4.')
    expect(m.report).toContain('It was 1-4 to 0-7 at half-time.')
    expect(m.report).toContain(
      'Keogh was sent off for Harbour in the 59th minute after a second card',
    )
  })
})

describe('hurling match', () => {
  const m = played('hurling')

  it('finishes Harbour 2-10 to 1-10 Northgate after extra time', () => {
    expect(resultText(m.sport, m.state)).toBe('2-10 to 1-10')
    expect(m.state.score).toEqual({ home: 16, away: 13 })
    expect(m.report).toContain(
      'Harbour beat Northgate 2-10 to 1-10 after extra time, having trailed 1-4 to 0-6 at half-time.',
    )
  })

  it('says a level score once', () => {
    expect(m.report).toContain('It was 1-8 each at full time.')
  })

  it('credits an own goal to the other side but to none of its players', () => {
    expect(m.stat('goals')).toEqual({ home: 1, away: 1 })
    expect(m.scorers('home')[1]).toEqual({ label: 'Own goal', names: "Burke 41'" })
  })

  it('times possession', () => {
    expect(m.state.possession.bankedMs).toEqual({ home: 3_750_000, away: 1_930_000 })
  })
})

describe('basketball match', () => {
  const { setup, events } = fixtures.basketball
  const state = deriveMatch(setup, events)
  const stat = (id: string) => state.stats.find((s) => s.id === id)?.values

  it('finishes 70-67 after overtime', () => {
    expect(state.score).toEqual({ home: 70, away: 67 })
    expect(state.winner).toBe('home')
    expect(periodScores(setup, state).map((p) => [p.score.home, p.score.away])).toEqual([
      [18, 14],
      [11, 20],
      [17, 13],
      [15, 14],
      [9, 6],
    ])
  })

  it('adds up each player’s points, after a correction', () => {
    expect(scorers(setup, state, 'home')).toEqual([
      {
        label: 'Points',
        names: 'Carrow 26, Garrick 15, Ellery 12, Fenn 8, Dunmore 5, Hythe 2, Ister 2',
      },
    ])
    expect(scorers(setup, state, 'away')[0]!.names).toBe(
      'Nevin 18, Quill 12, Pryce 12, Marlow 11, Orrin 6, Rowan 6, Sable 2',
    )
  })

  it('works out shooting from scores and misses', () => {
    // 28 of 43 and 26 of 38 from the field, 8 of 14 and 10 of 15 threes, 6 of 8 and 5 of 8 free throws.
    expect(stat('fieldGoals')).toEqual({ home: 65, away: 68 })
    expect(stat('threePointShare')).toEqual({ home: 57, away: 67 })
    expect(stat('freeThrowShare')).toEqual({ home: 75, away: 63 })
    expect(stat('rebounds')).toEqual({ home: 14, away: 12 })
  })

  it('counts fouls for players and teams, carrying the fourth quarter into overtime', () => {
    expect(state.fouls!.home).toEqual({
      team: 4,
      players: { 4: 3, 7: 3, 11: 2, 23: 2 },
      out: [],
    })
    expect(state.fouls!.away).toEqual({
      team: 6,
      players: { 1: 1, 5: 1, 8: 1, 13: 2, 33: 5 },
      out: [33],
    })
    // The bench foul is in the match total but is nobody's, and not a team foul.
    expect(stat('fouls')).toEqual({ home: 10, away: 11 })
  })

  it('counts a half-time foul in the third quarter', () => {
    const upTo = (clockMs: number) =>
      deriveMatch(
        setup,
        events.filter((e) => e.clockMs <= clockMs && e.period !== 'q4' && e.period !== 'ot1'),
      ).fouls!.home.team
    // Dunmore's at half-time, then Ellery's at 22:50 and 26:00.
    expect([upTo(20 * MIN), upTo(23 * MIN), upTo(27 * MIN)]).toEqual([1, 2, 3])
  })

  it('finds the long scoring runs', () => {
    expect(
      scoringRuns(setup, state).map((r) => [
        r.team,
        r.points,
        r.last.score.home,
        r.last.score.away,
      ]),
    ).toEqual([
      ['away', 10, 22, 26],
      ['home', 8, 56, 54],
    ])
  })

  it('writes a report the fact check agrees with', () => {
    const report = writeReport(setup, events)
    expect(report).toContain(
      'Harbour beat Northgate 70–67 after overtime, having trailed 34–29 at half-time.',
    )
    expect(report).toContain('Quill was out of the game on fouls for Northgate in the 37th minute.')
    expect(checkReport(setup, events, report)).toEqual([])
    expect(checkReport(setup, events, 'Harbour led 51–50.')).toHaveLength(1)
  })
})
