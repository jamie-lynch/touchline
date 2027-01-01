import { z } from 'zod'
import type { Team } from './events.ts'
import { sports, withPeriodLength, type MatchSettings, type Sport } from './sports.ts'

/** Basketball players can wear 00 as well as 0, so it needs a number of its own. */
export const DOUBLE_ZERO = 100
/** A shirt number as it is worn. */
export const shirt = (n: number): string => (n === DOUBLE_ZERO ? '00' : String(n))
/** Reads a shirt number. null if it isn't one. */
export const parseShirt = (text: string): number | null =>
  text === '00' ? DOUBLE_ZERO : /^(0|[1-9]\d?)$/.test(text) ? Number(text) : null

const player = z.strictObject({
  number: z.int().min(0).max(DOUBLE_ZERO),
  name: z.string().trim().min(1).max(60),
})

export const teamSheet = z
  .strictObject({
    name: z.string().trim().min(1, 'Enter a team name').max(60),
    shortName: z.string().trim().min(1, 'Enter a short name').max(4, 'Use up to 4 letters'),
    colour: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #b3122b'),
    squad: z.array(player).max(60),
    /** Shirt numbers that start the match. */
    starters: z.array(z.int()),
  })
  .superRefine(({ squad, starters }, ctx) => {
    const numbers = squad.map((p) => p.number)
    const repeated = numbers.find((n, i) => numbers.indexOf(n) !== i)
    if (repeated !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['squad'],
        message: `Two players wear ${shirt(repeated)}`,
      })
    if (new Set(starters).size !== starters.length || starters.some((n) => !numbers.includes(n)))
      ctx.addIssue({ code: 'custom', path: ['starters'], message: 'Starters must be in the squad' })
  })

export const newMatchSchema = z
  .strictObject({
    sport: z.enum(Object.keys(sports) as Sport['id'][]),
    teams: z.strictObject({ home: teamSheet, away: teamSheet }),
    settings: z
      .strictObject({
        maxSubs: z.int().min(0).max(99),
        sinBinMs: z.int().positive().nullable(),
        periodMs: z.int().min(60_000).max(3_600_000),
        foulLimit: z.int().min(1).max(10),
      })
      .partial()
      .optional(),
  })
  .superRefine(({ sport, teams }, ctx) => {
    if (sports[sport].zeroShirts) return
    for (const t of ['home', 'away'] as const)
      if (teams[t].squad.some((p) => p.number < 1 || p.number === DOUBLE_ZERO))
        ctx.addIssue({
          code: 'custom',
          path: ['teams', t, 'squad'],
          message: 'Shirt numbers start at 1',
        })
  })

export type NewMatch = z.infer<typeof newMatchSchema>
export type MatchSetup = NewMatch & { id: string }
export type TeamSheet = MatchSetup['teams'][Team]
export type Player = TeamSheet['squad'][number]

const adjusted = new Map<string, Sport>()
/** The rules for a match, with its own period length if that has been changed. */
export function sportOf({ sport: id, settings }: Pick<MatchSetup, 'sport' | 'settings'>): Sport {
  const sport = sports[id]
  const ms = settings?.periodMs ?? sport.defaults.periodMs
  if (ms === sport.defaults.periodMs) return sport
  const key = `${id} ${ms}`
  if (!adjusted.has(key)) adjusted.set(key, withPeriodLength(sport, ms))
  return adjusted.get(key)!
}

export const settingsOf = (setup: Pick<MatchSetup, 'sport' | 'settings'>): MatchSettings => ({
  ...sports[setup.sport].defaults,
  ...setup.settings,
})
