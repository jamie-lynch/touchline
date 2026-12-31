import type { AirChange, MatchSetup } from '@touchline/core'
import { asLive, fixtures } from '@touchline/fixtures'
import { api } from '../router.ts'
import type { SportId } from './server.ts'

const SPEED = 60
/** Half-time would otherwise be a long wait for nothing. */
const LONGEST_WAIT = 3000

export interface Playing {
  matchId: string
  sport: SportId
}
let playing: Playing | undefined
const subscribers = new Set<() => void>()
const change = (next: Playing | undefined) => {
  playing = next
  for (const fn of subscribers) fn()
}

/** Plays a scripted match into a new entry, in this tab, for as long as the tab is open. */
export async function play(sport: SportId): Promise<string> {
  const { setup, events } = fixtures[sport]
  const { id: _, ...match } = setup
  const { id: matchId } = await api<MatchSetup>('/matches', 'POST', match)
  await api(`/matches/${matchId}/air`, 'POST', { slot: 'bug', on: true } satisfies AirChange)
  const mine: Playing = { matchId, sport }
  change(mine)
  void (async () => {
    try {
      for (const [i, e] of events.entries()) {
        const gap = i ? Date.parse(e.at) - Date.parse(events[i - 1]!.at) : 0
        if (gap) await new Promise((done) => setTimeout(done, Math.min(gap / SPEED, LONGEST_WAIT)))
        // Stopped, or replaced by another match.
        if (playing !== mine) return
        for (const live of asLive(sport, i, new Date()))
          await api(`/matches/${matchId}/events`, 'POST', live)
      }
    } finally {
      if (playing === mine) change(undefined)
    }
  })().catch(console.error)
  return matchId
}

export const stop = () => change(undefined)
export const nowPlaying = () => playing
export const subscribe = (fn: () => void) => {
  subscribers.add(fn)
  return () => void subscribers.delete(fn)
}
