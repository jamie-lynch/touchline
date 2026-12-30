import {
  applyCorrections,
  deriveMatch,
  formatClock,
  formatMinute,
  possessionShare,
  sportOf,
  type MatchEvent,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'

const name = process.argv[2]
if (name !== 'rugby' && name !== 'football') {
  console.error('Usage: npm run replay -- rugby|football')
  process.exit(1)
}
const { setup, events } = fixtures[name]
const sport = sportOf(setup)
const { home, away } = setup.teams

function describe(e: MatchEvent): string | undefined {
  const team = 'team' in e && e.team ? setup.teams[e.team] : undefined
  const who = (n?: number) => team?.squad.find((p) => p.number === n)?.name ?? ''
  switch (e.type) {
    case 'period': {
      const label = sport.periods.find((p) => p.id === e.period)?.label
      return `${label} ${e.action === 'start' ? 'starts' : 'ends'}`
    }
    case 'score':
      return `${team!.shortName}  ${sport.scores[e.kind]!.label} ${who(e.player)}`
    case 'card':
      return `${team!.shortName}  ${e.kind === 'red' ? 'Red' : 'Yellow'} card ${who(e.player)}`
    case 'sub':
      return `${team!.shortName}  ${who(e.on)} on for ${who(e.off)}`
    case 'shootout':
      return `${team!.shortName}  ${who(e.player)} ${e.scored ? 'scores' : 'misses'}`
    case 'void':
    case 'amend': {
      const target = events.find((t) => t.id === e.target)!
      const after = applyCorrections(sport, events.slice(0, events.indexOf(e) + 1))
      const now = after.facts.find((f) => f.id === e.target)
      return e.type === 'void'
        ? `Voided: ${describe(target)}`
        : `Corrected: ${describe(target)} -> ${now && describe(now)}`
    }
    case 'fullTime':
      return 'Full time'
  }
}

console.log(`${home.name} v ${away.name}, ${sport.name}\n`)
events.forEach((e, i) => {
  const text = describe(e)
  if (!text) return
  const { score } = deriveMatch(setup, events.slice(0, i + 1))
  const minute = formatMinute(sport, e.period, e.clockMs)
  console.log(
    `${formatClock(e.clockMs).padStart(6)} ${minute.padStart(7)}  ${`${score.home}-${score.away}`.padStart(5)}  ${text}`,
  )
})

const final = deriveMatch(setup, events)
const row = (label: string, h: number | string, a: number | string) =>
  console.log(`${String(h).padStart(5)}  ${label.padEnd(20)} ${a}`)
console.log(`\n${home.name} ${final.score.home}-${final.score.away} ${away.name}`)
if (final.shootout)
  console.log(`Penalties: ${final.shootout.home.scored}-${final.shootout.away.scored}`)
console.log()
const share = possessionShare(final)
if (share) row('Possession', `${share.home}%`, `${share.away}%`)
for (const s of final.stats) row(s.label, s.values.home, s.values.away)
row('Yellow cards', final.cards.home.yellow, final.cards.away.yellow)
row('Red cards', final.cards.home.red, final.cards.away.red)
for (const w of final.warnings) console.log(`Warning: ${w.message}`)
