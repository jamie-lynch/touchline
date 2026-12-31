import {
  formatTimecode,
  newVideo,
  parseTimecode,
  realTimeAt,
  toCsv,
  toJson,
  videoLog,
  videoSchema,
  withFps,
  type MatchEvent,
  type Video,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { expect, it } from 'vitest'

const rugby = fixtures.rugby
const football = fixtures.football
const find = (events: readonly MatchEvent[], type: string, clock: string, period?: string) => {
  const [m, s] = clock.split(':').map(Number)
  return events.find(
    (e) =>
      e.type === type && e.clockMs === (m! * 60 + s!) * 1000 && (!period || e.period === period),
  )!
}
const kickOff = (events: readonly MatchEvent[], period = 'first') =>
  events.find((e) => e.type === 'period' && e.action === 'start' && e.period === period)!
const mark = (e: MatchEvent, timecode: string, recording = 'A') => ({
  eventId: e.id,
  timecode,
  recording,
})
const correction = (events: readonly MatchEvent[], body: object): MatchEvent[] => [
  ...events,
  { ...events.at(-1)!, ...body, id: 'extra', seq: events.length + 1 } as MatchEvent,
]
const at = (f: { setup: any; events: readonly MatchEvent[] }, video: Video, e: MatchEvent) =>
  videoLog(f.setup, f.events, video).find((r) => r.event.id === e.id)!

it('reads and writes timecode', () => {
  expect(parseTimecode('10:23:42:12', 25)).toBe(((10 * 60 + 23) * 60 + 42) * 25 + 12)
  expect(parseTimecode('1:02:03', 50)).toBe(3723 * 50)
  for (const bad of ['10:23', '10:60:00:00', '24:00:00:00', '10:00:00:25', 'x'])
    expect(parseTimecode(bad, 25)).toBeNull()
  expect(formatTimecode(3723 * 50 + 49, 50)).toBe('01:02:03:49')
  expect(formatTimecode(-5, 25)).toBe('00:00:00:00')
  expect(formatTimecode((24 * 3600 + 1) * 25, 25)).toBe('00:00:01:00')
})

// Worked out by hand from the stoppages and breaks in the scripts.
it('finds rugby moments from one mark at kick-off', () => {
  const video = { ...newVideo, marks: [mark(kickOff(rugby.events), '10:00:00:00')] }
  const place = (type: string, clock: string) =>
    at(rugby, video, find(rugby.events, type, clock)).video
  expect(place('score', '9:02')).toEqual({
    recording: 'A',
    at: '10:09:02:00',
    in: '10:08:47:00',
    out: '10:09:12:00',
  })
  // After a 95 second stoppage.
  expect(place('score', '39:30')!.at).toBe('10:41:05:00')
  // First half 42:00 plus 1:35 stopped, a 12 minute break, then 12:20 of the second half.
  expect(place('score', '52:20')!.at).toBe('11:07:55:00')
})

it('uses the second mark when recording restarted at half-time', () => {
  const video = {
    ...newVideo,
    marks: [
      mark(kickOff(rugby.events, 'second'), '11:00:00:00', 'B'),
      mark(kickOff(rugby.events), '10:00:00:00'),
    ],
  }
  expect(at(rugby, video, find(rugby.events, 'score', '39:30')).video).toMatchObject({
    recording: 'A',
    at: '10:41:05:00',
  })
  // 38:50 of the half plus 2:20 stopped.
  expect(at(rugby, video, find(rugby.events, 'score', '78:50')).video).toEqual({
    recording: 'B',
    at: '11:41:10:00',
    in: '11:40:55:00',
    out: '11:41:20:00',
  })
})

it('finds football moments through extra time and the shoot-out', () => {
  // Marked at the first goal, 12:14 in, to show any entry will do.
  const goal = find(football.events, 'score', '12:14')
  const video = { ...newVideo, marks: [mark(goal, '10:12:14:00')] }
  const place = (e: MatchEvent) => at(football, video, e).video!.at
  expect(place(find(football.events, 'score', '46:30'))).toBe('10:46:30:00')
  expect(place(find(football.events, 'score', '63:20'))).toBe('11:20:50:00')
  expect(place(find(football.events, 'score', '97:00'))).toBe('12:03:10:00')
  expect(place(find(football.events, 'score', '118:00'))).toBe('12:25:40:00')
  const fifth = football.events.filter((e) => e.type === 'shootout')[4]!
  expect(place(fifth)).toBe('12:36:20:00')
})

it('keeps fractions of a second to the nearest frame', () => {
  const start = kickOff(rugby.events)
  const goal = find(rugby.events, 'score', '9:02')
  const events = rugby.events.map((e) =>
    e.id === goal.id ? { ...e, at: new Date(Date.parse(e.at) + 490).toISOString() } : e,
  )
  const video: Video = { ...newVideo, fps: 25, marks: [mark(start, '10:00:00:20')] }
  // 20 frames plus 12.25 more is 32, so one second and 7 frames.
  expect(at({ setup: rugby.setup, events }, video, goal).video!.at).toBe('10:09:03:07')
})

it('moves a clip when the match time of its entry is corrected', () => {
  const goal = find(rugby.events, 'score', '23:42')
  const events = correction(rugby.events, {
    type: 'amend',
    target: goal.id,
    changes: { clockMs: 35 * 60_000 },
  })
  const video = { ...newVideo, marks: [mark(kickOff(rugby.events), '10:00:00:00')] }
  const row = at({ setup: rugby.setup, events }, video, goal)
  // Now after the 95 second stoppage.
  expect(row.video!.at).toBe('10:36:35:00')
})

it('leaves clips alone when only the scorer is corrected', () => {
  const goal = find(rugby.events, 'score', '23:42')
  const video = { ...newVideo, marks: [mark(kickOff(rugby.events), '10:00:00:00')] }
  const row = at(rugby, video, goal)
  expect(row.event).toMatchObject({ player: 14 })
  expect(row.video!.at).toBe('10:23:42:00')
  expect(row.highlight).toBe('Length of the field')
})

it('allows for the clock being put right part-way through', () => {
  const start = kickOff(rugby.events)
  const base = { matchId: start.matchId, period: 'first' }
  const after = (s: number) => new Date(Date.parse(start.at) + s * 1000).toISOString()
  // The clock was started a minute late, and set right when it read 10:00.
  const events = [
    start,
    {
      ...base,
      id: 'set',
      seq: 2,
      at: after(600),
      clockMs: 600_000,
      type: 'clockSet',
      toMs: 660_000,
    },
    {
      ...base,
      id: 'end',
      seq: 3,
      at: after(1800),
      clockMs: 1_860_000,
      type: 'period',
      action: 'end',
    },
  ] as MatchEvent[]
  const real = (clock: number) => realTimeAt(rugby.setup, events, 'first', clock * 1000)
  expect(real(300)!.toISOString()).toBe(after(300))
  expect(real(1200)!.toISOString()).toBe(after(1140))
  expect(realTimeAt(rugby.setup, events, 'second', 0)).toBeUndefined()
})

it('chooses clips by default, and follows choices made by hand', () => {
  const sub = find(rugby.events, 'sub', '54:00')
  const card = find(rugby.events, 'card', '38:00')
  const marks = [mark(kickOff(rugby.events), '10:00:00:00')]
  const rows = (v: Video) => videoLog(rugby.setup, rugby.events, v)
  const uses = (v: Video) => rows(v).filter((r) => r.clip?.use)
  expect(uses({ ...newVideo, marks }).some((r) => r.event.type === 'sub')).toBe(false)
  const chosen = {
    ...newVideo,
    marks,
    clips: { [sub.id]: { use: true }, [card.id]: { use: false }, gone: { use: true } },
  }
  expect(uses(chosen).some((r) => r.event.id === sub.id)).toBe(true)
  expect(uses(chosen).some((r) => r.event.id === card.id)).toBe(false)
  const longer = { ...newVideo, marks, clips: { [card.id]: { beforeMs: 30_000 } } }
  // 39:35 of real time, less 30 seconds.
  expect(at(rugby, longer, card).video).toMatchObject({ in: '10:39:05:00', out: '10:39:45:00' })
  // The try ruled out by the referee is voided, so it has no row at all.
  const voided = find(rugby.events, 'score', '58:00')
  expect(rows(chosen).some((r) => r.event.id === voided.id)).toBe(false)
})

it('gives a highlight its own clip only when nothing else covers it', () => {
  const flag = find(rugby.events, 'highlight', '23:42')
  const goal = find(rugby.events, 'score', '23:42')
  const uses = (clips: Video['clips'], f: { setup: any; events: readonly MatchEvent[] } = rugby) =>
    at(f, { ...newVideo, clips }, flag).clip!.use
  expect(uses({})).toBe(false)
  expect(uses({ [goal.id]: { use: false } })).toBe(true)
  expect(uses({ [flag.id]: { use: true } })).toBe(true)
  const alone = correction(rugby.events, { type: 'void', target: goal.id })
  expect(uses({}, { setup: rugby.setup, events: alone })).toBe(true)
})

it('has no timecodes without a mark', () => {
  expect(videoLog(rugby.setup, rugby.events, newVideo).every((r) => r.video === null)).toBe(true)
})

it('still works if the marked entry is voided', () => {
  const goal = find(rugby.events, 'score', '9:02')
  const events = correction(rugby.events, { type: 'void', target: goal.id })
  const video = { ...newVideo, marks: [mark(goal, '10:09:02:00')] }
  const pen = find(rugby.events, 'score', '17:14')
  expect(at({ setup: rugby.setup, events }, video, pen).video!.at).toBe('10:17:14:00')
})

it('writes a clip list as CSV', () => {
  const setup = structuredClone(rugby.setup)
  setup.teams.home.name = 'Harbour, "Old" Boys'
  const video = { ...newVideo, marks: [mark(kickOff(rugby.events), '10:00:00:00')] }
  const rows = videoLog(setup, rugby.events, video)
  const lines = toCsv(
    setup,
    rows.filter((r) => r.clip?.use || r.event.type === 'sub'),
  ).split('\r\n')
  expect(lines[0]).toBe(
    '\uFEFFRecording,In,Out,Moment,Minute,Clock,Period,Team,Action,Number,Player,Home score,Away score,Highlight,Note',
  )
  expect(lines[1]).toBe(
    `A,10:08:47:00,10:09:12:00,10:09:02:00,10',9:02,First half,"Harbour, ""Old"" Boys",Try,14,Reid,5,0,,`,
  )
  expect(lines.some((l) => l.includes(',Try,14,Sharp,7,8,Yes,Length of the field'))).toBe(true)
  expect(lines.some((l) => l.includes(',Highlight,,'))).toBe(false)
  expect(lines.some((l) => l.includes(',Substitution,18,Baines,7,8,,On for 3 Mullen'))).toBe(true)
  expect(lines.at(-1)).toBe('')
})

it('writes everything as JSON, including the log it came from', () => {
  const data = JSON.parse(toJson(football.setup, football.events, newVideo))
  expect(data.result).toMatchObject({ score: { home: 3, away: 3 }, winner: 'home' })
  expect(data.events).toEqual(football.events)
})

it('checks marks and converts them when the frame rate changes', () => {
  const video: Video = { ...newVideo, marks: [mark(rugby.events[0]!, '10:00:00:40')] }
  expect(videoSchema.safeParse(video).success).toBe(true)
  expect(videoSchema.safeParse({ ...video, fps: 25 }).success).toBe(false)
  expect(withFps(video, 25).marks[0]!.timecode).toBe('10:00:00:20')
  expect(videoSchema.safeParse(withFps(video, 25)).success).toBe(true)
})
