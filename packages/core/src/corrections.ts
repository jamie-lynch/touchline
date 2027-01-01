import { matchEventSchema, type FactEvent, type MatchEvent } from './events.ts'
import { showClock } from './format.ts'
import type { Sport } from './sports.ts'

export interface Issue {
  eventId: string
  code: string
  message: string
}

/** Problems that make an event meaningless for this sport. Empty means it can be stored. */
export function eventErrors(sport: Sport, event: MatchEvent): string[] {
  const errors: string[] = []
  const needsPeriod = !['amend', 'void', 'highlight', 'sub', 'card', 'foul', 'clockSet'].includes(
    event.type,
  )
  const period = sport.periods.find((p) => p.id === event.period)
  if (event.period !== null && !period) errors.push(`Unknown period "${event.period}"`)
  if (event.period === null && needsPeriod) errors.push(`A ${event.type} event needs a period`)
  if (period && event.clockMs < period.startMs)
    errors.push(`Clock reading is before the start of the ${period.label.toLowerCase()}`)
  if (event.type === 'clockSet' && period && event.toMs < period.startMs)
    errors.push(`${period.label} starts at ${showClock(sport, period.id, period.startMs)}`)
  if (event.type === 'score' && !Object.hasOwn(sport.scores, event.kind))
    errors.push(`${sport.name} has no score called "${event.kind}"`)
  if (event.type === 'card' && !Object.hasOwn(sport.cards, event.kind))
    errors.push(`${sport.name} has no ${event.kind} card`)
  if (event.type === 'foul' && !sport.fouls) errors.push(`${sport.name} doesn’t count fouls`)
  if (event.type === 'tally' && !Object.hasOwn(sport.tallies, event.stat))
    errors.push(`${sport.name} has no stat called "${event.stat}"`)
  if (event.type === 'shootout' && period && !period.shootout)
    errors.push('Shoot-out kicks belong in the shoot-out')
  if (event.type === 'sub' && event.on === event.off)
    errors.push('A player cannot replace themselves')
  return errors
}

export function inOrder(events: readonly MatchEvent[]): MatchEvent[] {
  const seen = new Set<string>()
  return events
    .toSorted((a, b) => a.seq - b.seq)
    .filter((e) => !seen.has(e.id) && Boolean(seen.add(e.id)))
}

/**
 * Applies voids and amendments, returning the events that still stand in order of arrival.
 *
 * Works from newest to oldest. A correction can only affect something earlier, so by the time
 * an event is reached, everything that could cancel it has been settled. That is what makes
 * undoing an undo work.
 */
export function applyCorrections(sport: Sport, events: readonly MatchEvent[]) {
  const ordered = inOrder(events)
  const position = new Map(ordered.map((e, i) => [e.id, i]))
  const issues: Issue[] = []
  const voided = new Set<string>()
  const amends = new Map<string, Extract<MatchEvent, { type: 'amend' }>[]>()
  const facts: FactEvent[] = []

  for (let i = ordered.length - 1; i >= 0; i--) {
    const e = ordered[i]!
    if (voided.has(e.id)) continue
    if (e.type === 'void' || e.type === 'amend') {
      const at = position.get(e.target)
      if (at === undefined || at >= i) {
        issues.push({ eventId: e.id, code: 'bad-target', message: 'Corrects an unknown entry' })
      } else if (e.type === 'void') {
        voided.add(e.target)
      } else {
        amends.set(e.target, [e, ...(amends.get(e.target) ?? [])])
      }
      continue
    }
    let current: FactEvent = e
    for (const amend of amends.get(e.id) ?? []) {
      const { player, ...rest } = amend.changes
      const merged: Record<string, unknown> = { ...current, ...rest }
      if (player === null) delete merged.player
      else if (player !== undefined) merged.player = player
      const parsed = matchEventSchema.safeParse(merged)
      const errors = parsed.success ? eventErrors(sport, parsed.data) : ['Fields do not fit']
      if (parsed.success && errors.length === 0) current = parsed.data as FactEvent
      else issues.push({ eventId: amend.id, code: 'bad-amend', message: errors.join('. ') })
    }
    amends.delete(e.id)
    facts.push(current)
  }
  for (const list of amends.values())
    for (const amend of list) {
      const target = ordered[position.get(amend.target)!]!
      if (target.type === 'amend' || target.type === 'void')
        issues.push({
          eventId: amend.id,
          code: 'bad-amend',
          message: 'A correction cannot be amended, only voided',
        })
    }
  return { facts: facts.reverse(), voided, issues }
}

/**
 * The entry Ctrl+Z should void: the newest one still standing. Amendments are skipped, because
 * naming a scorer is part of logging the score, not something to undo on its own.
 */
export function undoTarget(sport: Sport, events: readonly MatchEvent[]): FactEvent | undefined {
  return applyCorrections(sport, events).facts.at(-1)
}

/** The void to cancel in order to bring back an entry, if it is voided. */
export function voidOf(
  sport: Sport,
  events: readonly MatchEvent[],
  id: string,
): MatchEvent | undefined {
  const { voided } = applyCorrections(sport, events)
  return inOrder(events).findLast((e) => e.type === 'void' && e.target === id && !voided.has(e.id))
}
