import { z } from 'zod'
import { applyCorrections } from './corrections.ts'
import { describeEvent } from './describe.ts'
import type { FactEvent, MatchEvent, PerTeam } from './events.ts'
import { showClock, formatMinute } from './format.ts'
import { shirt, sportOf, type MatchSetup } from './match.ts'
import type { Sport } from './sports.ts'
import { deriveMatch } from './state.ts'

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

/** A stretch of the match clock running, and the real time at which it started. */
interface Run {
  period: string | null
  fromMs: number
  toMs: number
  at: number
}

function clockRuns(facts: readonly FactEvent[]): Run[] {
  const runs: Run[] = []
  let open: Run | undefined
  const stop = (e: FactEvent) => {
    if (open) open.toMs = e.clockMs
    open = undefined
  }
  const start = (e: FactEvent, fromMs: number) => {
    open = { period: e.period, fromMs, toMs: Infinity, at: Date.parse(e.at) }
    runs.push(open)
  }
  for (const e of facts) {
    if (e.type === 'period' || e.type === 'clock') {
      stop(e)
      if (e.action === 'start') start(e, e.clockMs)
    } else if (e.type === 'fullTime') stop(e)
    else if (e.type === 'clockSet' && open) {
      stop(e)
      start(e, e.toMs)
    }
  }
  return runs
}

/**
 * The real time at which the clock showed a reading. While the clock is stopped one reading
 * covers a range of times, so the end nearest to `near` is used.
 */
function timeOfReading(
  runs: readonly Run[],
  period: string | null,
  clockMs: number,
  near?: number,
): number | undefined {
  const found = runs
    .filter((r) => r.period === period)
    .map((r) => ({
      time: r.at + clockMs - r.fromMs,
      // Correcting the clock forwards leaves readings it never showed.
      outside: Math.max(0, r.fromMs - clockMs, clockMs - r.toMs),
    }))
  const least = Math.min(...found.map((f) => f.outside))
  return found
    .filter((f) => f.outside === least)
    .map((f) => f.time)
    .sort((a, b) => (near === undefined ? a - b : Math.abs(a - near) - Math.abs(b - near)))[0]
}

/** Real time of a clock reading, for an entry that was missed and is being added afterwards. */
export function realTimeAt(
  setup: MatchSetup,
  events: readonly MatchEvent[],
  period: string,
  clockMs: number,
): Date | undefined {
  const { facts } = applyCorrections(sportOf(setup), events)
  const time = timeOfReading(clockRuns(facts), period, clockMs)
  return time === undefined ? undefined : new Date(time)
}

const clipTypes = ['score', 'card', 'foul', 'sub', 'shootout', 'highlight'] as const
/** Kinds of entry that can have a clip. Substitutions and fouls start switched off. */
export const canClip = (e: FactEvent): boolean => (clipTypes as readonly string[]).includes(e.type)

export interface LogRow {
  event: FactEvent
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
export function videoLog(setup: MatchSetup, events: readonly MatchEvent[], video: Video): LogRow[] {
  const { facts } = applyCorrections(sportOf(setup), events)
  const { scores: kinds } = sportOf(setup)
  const usual = (e: FactEvent) =>
    e.type === 'score' ? !kinds[e.kind]?.noClip : e.type !== 'sub' && e.type !== 'foul'
  const runs = clockRuns(facts)
  const logged = new Map(events.map((e) => [e.id, e]))
  const current = new Map(facts.map((e) => [e.id, e]))
  /** When the entry was pressed, unless its match time has been corrected since. */
  const realTime = (e: MatchEvent): number => {
    const pressed = Date.parse(e.at)
    const first = logged.get(e.id)!
    if (first.clockMs === e.clockMs && first.period === e.period) return pressed
    return timeOfReading(runs, e.period, e.clockMs, pressed) ?? pressed
  }

  const marks = video.marks
    .flatMap((m) => {
      const e = current.get(m.eventId) ?? logged.get(m.eventId)
      const frames = parseTimecode(m.timecode, video.fps)
      return e && frames !== null ? [{ ...m, frames, time: realTime(e) }] : []
    })
    .sort((a, b) => a.time - b.time)
  const scores = new Map(
    deriveMatch(setup, events).timeline.map((t) => [t.event.id, t.score] as const),
  )
  const timed = facts.map((event) => ({ event, time: realTime(event) }))
  const choose = (event: FactEvent, use: boolean) => {
    const choice = video.clips[event.id]
    return {
      use: choice?.use ?? use,
      beforeMs: choice?.beforeMs ?? video.beforeMs,
      afterMs: choice?.afterMs ?? video.afterMs,
    }
  }
  const main = timed
    .filter(({ event }) => canClip(event) && event.type !== 'highlight')
    .map((t) => ({ ...t, clip: choose(t.event, usual(t.event)) }))
  const flags = timed.flatMap(({ event, time }) =>
    event.type === 'highlight' ? [{ id: event.id, time, note: event.note }] : [],
  )
  const covers = (at: number, clip: LogRow['clip'], time: number) =>
    clip !== null && time >= at - clip.beforeMs && time <= at + clip.afterMs
  const mainClips = new Map(main.map((m) => [m.event.id, m.clip]))

  return timed
    .sort((a, b) => a.time - b.time || a.event.seq - b.event.seq)
    .map(({ event, time }) => {
      const clip =
        event.type === 'highlight'
          ? // Usually pressed for a score that has its own clip, so a second would be a repeat.
            choose(event, !main.some((m) => m.clip.use && covers(m.time, m.clip, time)))
          : (mainClips.get(event.id) ?? null)
      const highlights = flags.filter((f) =>
        event.type === 'highlight' ? f.id === event.id : covers(time, clip, f.time),
      )
      const from = marks.findLast((m) => m.time <= time) ?? marks[0]
      const code = (ms: number) =>
        formatTimecode(from!.frames + Math.round(((ms - from!.time) * video.fps) / 1000), video.fps)
      return {
        event,
        clip,
        video: from
          ? {
              recording: from.recording,
              at: code(time),
              in: clip && code(time - clip.beforeMs),
              out: clip && code(time + clip.afterMs),
            }
          : null,
        score: scores.get(event.id) ?? null,
        highlight: highlights.length
          ? highlights
              .map((h) => h.note)
              .filter(Boolean)
              .join('; ')
          : null,
      }
    })
}

const headings = [
  'Recording',
  'In',
  'Out',
  'Moment',
  'Minute',
  'Clock',
  'Period',
  'Team',
  'Action',
  'Number',
  'Player',
  'Home score',
  'Away score',
  'Highlight',
  'Note',
] as const
type Cells = Record<(typeof headings)[number], string | number>

function cells(setup: MatchSetup, sport: Sport, { event: e, ...row }: LogRow): Cells {
  const side = 'team' in e && e.team ? setup.teams[e.team] : undefined
  const named = (n: number) => side?.squad.find((p) => p.number === n)?.name ?? ''
  const number = e.type === 'sub' ? e.on : 'player' in e ? e.player : undefined
  return {
    Recording: row.video?.recording ?? '',
    In: row.video?.in ?? '',
    Out: row.video?.out ?? '',
    Moment: row.video?.at ?? '',
    Minute: e.period ? formatMinute(sport, e.period, e.clockMs) : '',
    Clock: e.period ? showClock(sport, e.period, e.clockMs) : '',
    Period: sport.periods.find((p) => p.id === e.period)?.label ?? '',
    Team: side?.name ?? '',
    Action:
      e.type === 'sub'
        ? 'Substitution'
        : e.type === 'highlight'
          ? 'Highlight'
          : e.type === 'shootout'
            ? `Shoot-out, ${e.scored ? 'scored' : 'missed'}`
            : // Without a player, the description is only the action.
              describeEvent(setup, { ...e, player: undefined } as FactEvent),
    Number: number === undefined ? '' : shirt(number),
    Player: number === undefined ? '' : named(number),
    'Home score': row.score?.home ?? '',
    'Away score': row.score?.away ?? '',
    Highlight: row.highlight === null ? '' : 'Yes',
    Note: [e.type === 'sub' && `On for ${shirt(e.off)} ${named(e.off)}`.trim(), row.highlight]
      .filter(Boolean)
      .join('. '),
  }
}

const quote = (v: string | number) => {
  const text = String(v)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** Rows as a spreadsheet file. The mark at the start tells Excel that names may have accents. */
export function toCsv(setup: MatchSetup, rows: readonly LogRow[]): string {
  const sport = sportOf(setup)
  const lines = rows.map((r) => {
    const c = cells(setup, sport, r)
    return headings.map((h) => quote(c[h])).join(',')
  })
  return `\uFEFF${[headings.join(','), ...lines].join('\r\n')}\r\n`
}

/** Everything about a match in one file: what was logged, and what was worked out from it. */
export function toJson(setup: MatchSetup, events: readonly MatchEvent[], video: Video): string {
  const sport = sportOf(setup)
  const { score, goals, shootout, stats, cards, winner } = deriveMatch(setup, events)
  return JSON.stringify(
    {
      match: setup,
      result: { score, ...(sport.goalPoints && { goals }), shootout, winner, stats, cards },
      video,
      log: videoLog(setup, events, video),
      events,
    },
    null,
    2,
  )
}
