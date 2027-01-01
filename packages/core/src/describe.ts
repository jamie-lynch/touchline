import type { FactEvent } from './events.ts'
import { showClock } from './format.ts'
import { shirt, sportOf, type MatchSetup } from './match.ts'

/** One-line description of an entry, without its team or time. */
export function describeEvent(setup: MatchSetup, e: FactEvent): string {
  const sport = sportOf(setup)
  const who = (n?: number) => {
    if (n === undefined || !('team' in e) || !e.team) return ''
    return setup.teams[e.team].squad.find((p) => p.number === n)?.name ?? `No. ${shirt(n)}`
  }
  const withPlayer = (label: string, n?: number) =>
    n === undefined ? label : `${label}, ${who(n)}`
  switch (e.type) {
    case 'period': {
      const label = sport.periods.find((p) => p.id === e.period)?.label ?? 'Period'
      return `${label} ${e.action === 'start' ? 'starts' : 'ends'}`
    }
    case 'clock':
      return e.action === 'start' ? 'Clock starts' : 'Clock stops'
    case 'clockSet':
      return `Clock set to ${showClock(sport, e.period, e.toMs)}`
    case 'fullTime':
      return 'Full time'
    case 'possession':
      return e.team ? 'Possession' : 'Ball dead'
    case 'score':
      return withPlayer(sport.scores[e.kind]?.label ?? e.kind, e.player)
    case 'card':
      return withPlayer(sport.cards[e.kind]?.label ?? e.kind, e.player)
    case 'foul':
      return withPlayer(sport.fouls?.kinds[e.kind].label ?? e.kind, e.player)
    case 'sub':
      return `${who(e.on)} on for ${who(e.off)}`
    case 'tally':
      return sport.tallies[e.stat]?.label ?? e.stat
    case 'shootout':
      return withPlayer(e.scored ? 'Scored' : 'Missed', e.player)
    case 'highlight':
      return e.note ? `Highlight: ${e.note}` : 'Highlight'
  }
}
