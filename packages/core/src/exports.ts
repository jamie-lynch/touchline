import { z } from 'zod'
import { captionCue, fullCue, type Cue } from './graphics.ts'
import type { Contest, ContestEvent } from './shape.ts'
import { shapeOf } from './shapes.ts'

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
export function cueLabel(setup: Contest, events: readonly ContestEvent[], cue: Cue): string | null {
  if (cue.type === 'name') return cue.name
  const shape = shapeOf(setup)
  if (cue.type === 'event') {
    const choices = shape.captions(setup, shape.derive(setup, events))
    const found = choices.find((c) => c.id === cue.eventId)
    return found ? `${found.when} ${found.what}` : null
  }
  const full = shape.fulls(setup).find((f) => JSON.stringify(f.cue) === JSON.stringify(cue))
  return full?.label ?? null
}

/** A tidy file name, such as harbour-northgate-2027-01-16-clips.csv. */
export function fileName(
  setup: Contest,
  events: readonly ContestEvent[],
  what: string,
  extension: string,
): string {
  const title = shapeOf(setup).title(setup).replace(' v ', ' ')
  const name = [title, events[0]?.at.slice(0, 10), what]
    .filter(Boolean)
    .join('-')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
  return `${name}.${extension}`
}
