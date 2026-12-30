import type { Sport } from './sports.ts'

/** Scoreboard clock, such as 23:42. */
export function formatClock(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Minute as reported, such as 24' or 45+2'. The first minute is 1', not 0'. */
export function formatMinute(sport: Sport, period: string | null, ms: number): string {
  const p = sport.periods.find((x) => x.id === period)
  const minute = Math.floor(ms / 60_000) + 1
  if (!p) return `${minute}'`
  if (p.shootout) return 'pens'
  const last = (p.startMs + p.lengthMs) / 60_000
  return minute > last ? `${last}+${minute - last}'` : `${minute}'`
}
