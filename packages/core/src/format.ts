import type { PerTeam } from './events.ts'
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
  if (p.shootout) return p.short.toLowerCase()
  const last = (p.startMs + p.lengthMs) / 60_000
  // A clock that counts down stops at zero, so there is no added time.
  if (sport.countsDown) return `${Math.min(minute, last)}'`
  return minute > last ? `${last}+${minute - last}'` : `${minute}'`
}

/** The clock as spectators see it: time played, or time left where the sport counts down. */
export function showClock(sport: Sport, period: string | null, ms: number): string {
  const p = sport.countsDown && sport.periods.find((x) => x.id === period)
  if (!p) return formatClock(ms)
  return formatClock(Math.ceil(Math.max(0, p.startMs + p.lengthMs - ms) / 1000) * 1000)
}

/** Reads a clock typed the way showClock writes it. null if it isn't a time. */
export function parseClock(sport: Sport, period: string | null, text: string): number | null {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(text.trim())
  if (!m) return null
  const ms = (Number(m[1]) * 60 + Number(m[2])) * 1000
  const p = sport.countsDown && sport.periods.find((x) => x.id === period)
  // Before the start of the period, or even below zero, is for the caller to refuse.
  return p ? p.startMs + p.lengthMs - ms : ms
}

/** Points for each side, and how many of their scores were goals. */
export interface Standing {
  score: PerTeam<number>
  goals: PerTeam<number>
}

/** One side's score: 24, or 1-12 in Gaelic games. */
export function sideScore(sport: Sport, { score, goals }: Standing, team: 'home' | 'away'): string {
  if (!sport.goalPoints) return String(score[team])
  return `${goals[team]}-${score[team] - goals[team] * sport.goalPoints}`
}

/** Both sides' scores: 24–19, or 1-12 to 0-13. The first side is home unless told otherwise. */
export function resultText(
  sport: Sport,
  standing: Standing,
  first: 'home' | 'away' = 'home',
): string {
  const second = first === 'home' ? 'away' : 'home'
  const between = sport.goalPoints ? ' to ' : '–'
  return `${sideScore(sport, standing, first)}${between}${sideScore(sport, standing, second)}`
}
