import {
  derive,
  deriveMatch,
  type Contest,
  type ContestEvent,
  type MatchEvent,
  type MatchSetup,
  type Sport,
  type TennisEvent,
  type TennisSetup,
} from '@touchline/core'
import { basketballEvents, basketballSetup } from './basketball.ts'
import { cricketEvents, cricketSetup } from './cricket.ts'
import { dressageEvents, dressageSetup, jumpingEvents, jumpingSetup } from './field.ts'
import { gaelicEvents, gaelicSetup } from './gaelic.ts'
import { hockeyEvents, hockeySetup } from './hockey.ts'
import { hurlingEvents, hurlingSetup } from './hurling.ts'
import { leagueEvents, leagueSetup } from './league.ts'
import { footballEvents, footballSetup } from './football.ts'
import { rugbyEvents, rugbySetup } from './rugby.ts'
import { tennisEvents, tennisSetup } from './tennis.ts'

export * from './script.ts'
export * from './cricket.ts'
export * from './tennis.ts'
export * from './field.ts'

/** A scripted match in each sport played against the clock. */
export const timedFixtures: Record<Sport['id'], { setup: MatchSetup; events: MatchEvent[] }> = {
  rugby: { setup: rugbySetup, events: rugbyEvents },
  league: { setup: leagueSetup, events: leagueEvents },
  football: { setup: footballSetup, events: footballEvents },
  hockey: { setup: hockeySetup, events: hockeyEvents },
  gaelic: { setup: gaelicSetup, events: gaelicEvents },
  hurling: { setup: hurlingSetup, events: hurlingEvents },
  basketball: { setup: basketballSetup, events: basketballEvents },
}

/** Every scripted contest. */
export const fixtures = {
  ...timedFixtures,
  cricket: { setup: cricketSetup, events: cricketEvents },
  tennis: { setup: tennisSetup, events: tennisEvents } as {
    setup: TennisSetup
    events: TennisEvent[]
  },
  jumping: { setup: jumpingSetup, events: jumpingEvents },
  dressage: { setup: dressageSetup, events: dressageEvents },
} satisfies Record<Contest['sport'], { setup: Contest; events: ContestEvent[] }>

/**
 * One scripted event as if it were happening now. A replay runs faster than the match did, so the
 * clock is set to the script's reading first, or it would show only the time since kick-off.
 */
export function asLive(sport: Contest['sport'], index: number, now: Date): ContestEvent[] {
  const fixture = fixtures[sport]
  const contest = derive(fixture.setup, fixture.events)
  if (contest.shape !== 'timed') return [{ ...contest.events[index]!, at: now.toISOString() }]
  const { setup, events } = contest
  const e = events[index]!
  const at = now.toISOString()
  const { clock } = deriveMatch(setup, events.slice(0, index))
  const { id, matchId, seq, period, clockMs } = e
  return [
    ...(clock.running
      ? [
          {
            type: 'clockSet' as const,
            id: `${id}-clock`,
            matchId,
            seq,
            period,
            clockMs,
            at,
            toMs: clockMs,
          },
        ]
      : []),
    { ...e, at },
  ]
}
