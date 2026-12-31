import { deriveMatch, type MatchEvent, type MatchSetup, type Sport } from '@touchline/core'
import { footballEvents, footballSetup } from './football.ts'
import { rugbyEvents, rugbySetup } from './rugby.ts'

export * from './script.ts'

export const fixtures: Record<Sport['id'], { setup: MatchSetup; events: MatchEvent[] }> = {
  rugby: { setup: rugbySetup, events: rugbyEvents },
  football: { setup: footballSetup, events: footballEvents },
}

/**
 * One scripted event as if it were happening now. A replay runs faster than the match did, so the
 * clock is set to the script's reading first, or it would show only the time since kick-off.
 */
export function asLive(sport: Sport['id'], index: number, now: Date): MatchEvent[] {
  const { setup, events } = fixtures[sport]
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
