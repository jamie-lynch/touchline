import { fixtures } from '@touchline/fixtures'
import { describe, expect, it } from 'vitest'
import {
  deriveMatch,
  eventErrors,
  matchEventSchema,
  playedMs,
  playerCount,
  possessionShare,
  sports,
} from '../src/index.ts'

const MIN = 60_000

// Expected values here are worked out by hand from the scripts, not copied from output.

describe.each(['rugby', 'football'] as const)('%s script', (name) => {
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
