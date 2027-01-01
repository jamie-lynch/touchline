import { z } from 'zod'
import type { PerTeam } from './events.ts'
import type { ClipSource, Contest, ContestEvent, ContestFact } from './shape.ts'
import { shapeOf } from './shapes.ts'

const DAY_S = 24 * 60 * 60

/** Reads "10:23:42:12" as a frame count. The frames can be left out. */
export function parseTimecode(text: string, fps: number): number | null {
  const m = /^(\d{1,2}):([0-5]\d):([0-5]\d)(?::(\d\d))?$/.exec(text.trim())
  if (!m) return null
  const [h, min, s, f] = m.slice(1).map((x) => Number(x ?? 0)) as [number, number, number, number]
  if (h > 23 || f >= fps) return null
  return ((h * 60 + min) * 60 + s) * fps + f
}

export function formatTimecode(frames: number, fps: number): string {
  // A clip can't start before the recording does. Past midnight, timecode starts again.
  const total = Math.max(0, frames) % (DAY_S * fps)
  const s = Math.floor(total / fps)
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60, total % fps]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

const mark = z.strictObject({
  /** The entry that happened at this timecode, such as kick-off. */
  eventId: z.string().min(1),
  timecode: z.string(),
  /** Name of the file or tape, for matches recorded in parts. */
  recording: z.string().trim().max(60),
})
const beforeMs = z.int().min(0).max(600_000)
const afterMs = z.int().min(1000).max(600_000)

/** How a match lines up with its video. These are editing choices, not part of the event log. */
export const videoSchema = z
  .strictObject({
    fps: z.union([z.literal(25), z.literal(50)]),
    beforeMs,
    afterMs,
    marks: z.array(mark).max(50),
    /** Choices for single clips, by event id. */
    clips: z.record(z.string(), z.strictObject({ use: z.boolean(), beforeMs, afterMs }).partial()),
  })
  .superRefine((v, ctx) => {
    v.marks.forEach((m, i) => {
      if (parseTimecode(m.timecode, v.fps) === null)
        ctx.addIssue({
          code: 'custom',
          path: ['marks', i, 'timecode'],
          message: 'Use a timecode like 10:00:00:00',
        })
    })
  })
export type Video = z.infer<typeof videoSchema>
export type SyncMark = Video['marks'][number]

export const newVideo: Video = { fps: 50, beforeMs: 15_000, afterMs: 10_000, marks: [], clips: {} }

/** Changes the frame rate, moving the frames of each mark to the nearest earlier match. */
export function withFps(video: Video, fps: Video['fps']): Video {
  const marks = video.marks.map((m) => {
    const frames = parseTimecode(m.timecode, video.fps)!
    return { ...m, timecode: formatTimecode(Math.floor((frames * fps) / video.fps), fps) }
  })
  return { ...video, fps, marks }
}

export interface LogRow extends Omit<ClipSource, 'time' | 'use' | 'score'> {
  event: ContestFact
  /** null for entries that can't have a clip. */
  clip: { use: boolean; beforeMs: number; afterMs: number } | null
  /** null until there is a sync mark. in and out are null for entries that can't have a clip. */
  video: { recording: string; at: string; in: string | null; out: string | null } | null
  /** Score straight after a score, card or substitution. */
  score: PerTeam<number> | null
  /** Notes from Highlight being pressed during this clip, or null if it was not. */
  highlight: string | null
}

/** Every entry that stands, in the order it happened, with its place in the video. */
export function videoLog(setup: Contest, events: readonly ContestEvent[], video: Video): LogRow[] {
  const sources = shapeOf(setup).clips(setup, events)
  const logged = new Map(events.map((e) => [e.id, Date.parse(e.at)]))
  const times = new Map(sources.map((s) => [s.event.id, s.time]))
  const marks = video.marks
    .flatMap((m) => {
      // A mark still works if its entry has been voided since.
      const time = times.get(m.eventId) ?? logged.get(m.eventId)
      const frames = parseTimecode(m.timecode, video.fps)
      return time !== undefined && frames !== null ? [{ ...m, frames, time }] : []
    })
    .sort((a, b) => a.time - b.time)
  const choose = (id: string, use: boolean) => {
    const choice = video.clips[id]
    return {
      use: choice?.use ?? use,
      beforeMs: choice?.beforeMs ?? video.beforeMs,
      afterMs: choice?.afterMs ?? video.afterMs,
    }
  }
  const main = sources.flatMap((s) =>
    s.use !== null && s.event.type !== 'highlight'
      ? [{ id: s.event.id, time: s.time, clip: choose(s.event.id, s.use) }]
      : [],
  )
  const flags = sources.flatMap(({ event, time }) =>
    event.type === 'highlight' ? [{ id: event.id, time, note: event.note }] : [],
  )
  const covers = (at: number, clip: LogRow['clip'], time: number) =>
    clip !== null && time >= at - clip.beforeMs && time <= at + clip.afterMs
  const mainClips = new Map(main.map((m) => [m.id, m.clip]))

  return sources
    .toSorted((a, b) => a.time - b.time || a.event.seq - b.event.seq)
    .map(({ time, use: _, score, ...source }) => {
      const { event } = source
      const clip =
        event.type === 'highlight'
          ? // Usually pressed for a score that has its own clip, so a second would be a repeat.
            choose(event.id, !main.some((m) => m.clip.use && covers(m.time, m.clip, time)))
          : (mainClips.get(event.id) ?? null)
      const highlights = flags.filter((f) =>
        event.type === 'highlight' ? f.id === event.id : covers(time, clip, f.time),
      )
      const from = marks.findLast((m) => m.time <= time) ?? marks[0]
      const code = (ms: number) =>
        formatTimecode(from!.frames + Math.round(((ms - from!.time) * video.fps) / 1000), video.fps)
      return {
        ...source,
        clip,
        video: from
          ? {
              recording: from.recording,
              at: code(time),
              in: clip && code(time - clip.beforeMs),
              out: clip && code(time + clip.afterMs),
            }
          : null,
        score: score ?? null,
        highlight: highlights.length
          ? highlights
              .map((h) => h.note)
              .filter(Boolean)
              .join('; ')
          : null,
      }
    })
}

const quote = (v: string | number) => {
  const text = String(v)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** Rows as a spreadsheet file. The mark at the start tells Excel that names may have accents. */
export function toCsv(setup: Contest, rows: readonly LogRow[]): string {
  const headings = [
    ...['Recording', 'In', 'Out', 'Moment'],
    ...shapeOf(setup).columns(setup),
    ...['Highlight', 'Note'],
  ]
  const lines = rows.map((r) => {
    const c: Record<string, string | number> = {
      Recording: r.video?.recording ?? '',
      In: r.video?.in ?? '',
      Out: r.video?.out ?? '',
      Moment: r.video?.at ?? '',
      ...r.cells,
      Highlight: r.highlight === null ? '' : 'Yes',
      Note: [r.note, r.highlight].filter(Boolean).join('. '),
    }
    return headings.map((h) => quote(c[h] ?? '')).join(',')
  })
  return `\uFEFF${[headings.join(','), ...lines].join('\r\n')}\r\n`
}

/** Everything about a match in one file: what was logged, and what was worked out from it. */
export function toJson(setup: Contest, events: readonly ContestEvent[], video: Video): string {
  const shape = shapeOf(setup)
  const log = videoLog(setup, events, video).map(
    ({ event, what, clip, video, score, highlight }) => ({
      event,
      what,
      clip,
      video,
      score,
      highlight,
    }),
  )
  const result = shape.result(setup, shape.derive(setup, events))
  return JSON.stringify({ match: setup, result, video, log, events }, null, 2)
}
