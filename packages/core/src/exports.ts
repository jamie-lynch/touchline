import { z } from 'zod'
import { applyCorrections } from './corrections.ts'
import { describeEvent } from './describe.ts'
import type { MatchEvent } from './events.ts'
import { formatMinute } from './format.ts'
import { captionCue, fullCue, type Cue } from './graphics.ts'
import { sportOf, type MatchSetup } from './match.ts'

/** mov is ProRes 4444, for editing. webm is VP9, for the web. All have a transparent background. */
export const exportFormats = ['png', 'mov', 'webm'] as const

/** A graphic to turn into a file. */
export const exportRequest = z.strictObject({
  cue: z.union([captionCue, fullCue]),
  format: z.enum(exportFormats),
  fps: z.union([z.literal(25), z.literal(50)]),
  /** How long a video holds between coming on and leaving. */
  holdMs: z.int().min(1000).max(30_000),
})
export type ExportRequest = z.infer<typeof exportRequest>

export interface ExportJob extends ExportRequest {
  id: string
  label: string
  /** Name to save the file under. */
  file: string
  status: 'waiting' | 'working' | 'done' | 'failed'
  error?: string
  /** Something was logged or corrected after this was made. */
  outdated: boolean
}

/** Whether files can be made here, and the ones asked for so far, oldest first. */
export interface ExportList {
  available: boolean
  jobs: ExportJob[]
}

/** What to call a graphic in a list, or null if its entry is voided or never existed. */
export function cueLabel(
  setup: MatchSetup,
  events: readonly MatchEvent[],
  cue: Cue,
): string | null {
  switch (cue.type) {
    case 'score':
      return 'Score and scorers'
    case 'stats':
      return 'Match stats'
    case 'timeline':
      return 'Timeline'
    case 'lineup':
      return `${setup.teams[cue.team].name} line-up`
    case 'name':
      return cue.name
    case 'event': {
      const sport = sportOf(setup)
      const e = applyCorrections(sport, events).facts.find((f) => f.id === cue.eventId)
      if (!e || (e.type !== 'score' && e.type !== 'card' && e.type !== 'foul' && e.type !== 'sub'))
        return null
      return `${formatMinute(sport, e.period, e.clockMs)} ${describeEvent(setup, e)}`
    }
  }
}

/** A tidy file name, such as harbour-northgate-2027-01-16-clips.csv. */
export function fileName(
  setup: MatchSetup,
  events: readonly MatchEvent[],
  what: string,
  extension: string,
): string {
  const { home, away } = setup.teams
  const name = [home.name, away.name, events[0]?.at.slice(0, 10), what]
    .filter(Boolean)
    .join('-')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
  return `${name}.${extension}`
}
