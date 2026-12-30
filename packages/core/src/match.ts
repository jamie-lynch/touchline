import type { Team } from './events.ts'
import { sports, type MatchSettings, type Sport } from './sports.ts'

export interface Player {
  number: number
  name: string
}

export interface TeamSheet {
  name: string
  shortName: string
  colour: string
  squad: Player[]
  /** Shirt numbers that start the match. */
  starters: number[]
}

export interface MatchSetup {
  id: string
  sport: Sport['id']
  teams: Record<Team, TeamSheet>
  settings?: Partial<MatchSettings>
}

export const sportOf = (setup: MatchSetup): Sport => sports[setup.sport]

export const settingsOf = (setup: MatchSetup): MatchSettings => ({
  ...sportOf(setup).defaults,
  ...setup.settings,
})
