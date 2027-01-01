import { z } from 'zod'

const team = z.enum(['home', 'away'])

/** Lower captions. An event caption follows the log, so corrections reach the screen. */
export const captionCue = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('event'), eventId: z.string().min(1) }),
  z.strictObject({
    type: z.literal('name'),
    name: z.string().trim().min(1, 'Enter a name').max(60),
    role: z.string().trim().max(80),
  }),
])
export const fullCue = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('score') }),
  z.strictObject({ type: z.literal('stats') }),
  z.strictObject({ type: z.literal('timeline') }),
  z.strictObject({ type: z.literal('lineup'), team }),
  z.strictObject({ type: z.literal('startlist') }),
  z.strictObject({ type: z.literal('batting'), team }),
  z.strictObject({ type: z.literal('bowling'), team }),
])
export type CaptionCue = z.infer<typeof captionCue>
export type FullCue = z.infer<typeof fullCue>
export type Cue = CaptionCue | FullCue

/** What is on air. This is a choice someone made, not match data, so it isn't in the log. */
export interface OnAir {
  bug: boolean
  /** until is when the server will take the caption off, if it was given a time limit. */
  caption: { cue: CaptionCue; until?: string } | null
  full: { cue: FullCue } | null
}
export const offAir: OnAir = { bug: false, caption: null, full: null }

/** A change to one of the three places a graphic can be. A null cue clears it. */
export const airChange = z.discriminatedUnion('slot', [
  z.strictObject({ slot: z.literal('bug'), on: z.boolean() }),
  z.strictObject({
    slot: z.literal('caption'),
    cue: captionCue.nullable(),
    holdMs: z.int().min(1000).max(600_000).optional(),
  }),
  z.strictObject({ slot: z.literal('full'), cue: fullCue.nullable() }),
])
export type AirChange = z.infer<typeof airChange>

export function changeAir(air: OnAir, change: AirChange, now: Date): OnAir {
  switch (change.slot) {
    case 'bug':
      return { ...air, bug: change.on }
    case 'full':
      // A full-screen graphic covers everything, so a caption left behind it would pop back up.
      return {
        ...air,
        full: change.cue && { cue: change.cue },
        caption: change.cue ? null : air.caption,
      }
    case 'caption':
      return {
        ...air,
        // Asking for a caption means wanting to see it, so it replaces a full-screen graphic.
        full: change.cue ? null : air.full,
        caption: change.cue && {
          cue: change.cue,
          ...(change.holdMs && { until: new Date(now.getTime() + change.holdMs).toISOString() }),
        },
      }
  }
}
