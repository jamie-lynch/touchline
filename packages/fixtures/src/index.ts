import type { MatchEvent, MatchSetup, Sport } from '@touchline/core'
import { footballEvents, footballSetup } from './football.ts'
import { rugbyEvents, rugbySetup } from './rugby.ts'

export * from './script.ts'

export const fixtures: Record<Sport['id'], { setup: MatchSetup; events: MatchEvent[] }> = {
  rugby: { setup: rugbySetup, events: rugbyEvents },
  football: { setup: footballSetup, events: footballEvents },
}
