import { parseArgs } from 'node:util'
import {
  applyCorrections,
  cardRows,
  deriveMatch,
  describeEvent,
  formatClock,
  formatMinute,
  headlineScore,
  possessionShare,
  resultText,
  sportOf,
  sports,
  type Sport,
  type MatchEvent,
} from '@touchline/core'
import { asLive, fixtures } from '@touchline/fixtures'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    server: { type: 'string' },
    speed: { type: 'string', default: '60' },
    finished: { type: 'boolean' },
  },
})
const name = positionals[0]
const speed = Number(values.speed)
const isSport = (n = ''): n is Sport['id'] => Object.hasOwn(sports, n)
if (!isSport(name) || !(speed > 0)) {
  console.error(
    `Usage: npm run replay -- ${Object.keys(sports).join('|')} [--server http://localhost:8080] [--speed 60 | --finished]`,
  )
  process.exit(1)
}
const { setup, events } = fixtures[name]
const sport = sportOf(setup)
const { home, away } = setup.teams

function describe(e: MatchEvent): string | undefined {
  if (e.type === 'void' || e.type === 'amend') {
    const target = events.find((t) => t.id === e.target)!
    if (e.type === 'void') return `Voided: ${describe(target)}`
    const after = applyCorrections(sport, events.slice(0, events.indexOf(e) + 1))
    const now = after.facts.find((f) => f.id === e.target)
    return `Corrected: ${describe(target)} -> ${now && describe(now)}`
  }
  if (['tally', 'possession', 'clock', 'clockSet', 'highlight'].includes(e.type)) return
  const team = 'team' in e && e.team ? `${setup.teams[e.team].shortName}  ` : ''
  return team + describeEvent(setup, e)
}

console.log(`${home.name} v ${away.name}, ${sport.name}\n`)

/** With --server, plays the match into a running Touchline instead of just printing it. */
const post = async (path: string, body: unknown) => {
  const res = await fetch(`${values.server}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json()
}
let matchId = ''
if (values.server) {
  const { id: _, ...newMatch } = setup
  matchId = ((await post('/matches', newMatch)) as { id: string }).id
  console.log(`Watch at ${values.server}/match/${matchId}/operate`)
  console.log(`Graphics at ${values.server}/match/${matchId}/graphics`)
  console.log(`Review at ${values.server}/match/${matchId}/review\n`)
}

for (const [i, e] of events.entries()) {
  if (values.server && values.finished) {
    // Keeps the script's real times, so the clip list comes out as it would after a match.
    await post(`/matches/${matchId}/events`, e)
  } else if (values.server) {
    const gap = i ? Date.parse(e.at) - Date.parse(events[i - 1]!.at) : 0
    await new Promise((done) => setTimeout(done, gap / speed))
    for (const live of asLive(name, i, new Date())) await post(`/matches/${matchId}/events`, live)
  }
  const text = describe(e)
  if (!text) continue
  const standing = deriveMatch(setup, events.slice(0, i + 1))
  const minute = formatMinute(sport, e.period, e.clockMs)
  console.log(
    `${formatClock(e.clockMs).padStart(6)} ${minute.padStart(7)}  ${resultText(sport, standing).padStart(12)}  ${text}`,
  )
}

const final = deriveMatch(setup, events)
const row = (label: string, h: number | string, a: number | string) =>
  console.log(`${String(h).padStart(5)}  ${label.padEnd(20)} ${a}`)
console.log(`\n${headlineScore(setup, final)}`)
if (final.shootout)
  console.log(`Penalties: ${final.shootout.home.scored}-${final.shootout.away.scored}`)
console.log()
const share = possessionShare(final)
if (share) row('Possession', `${share.home}%`, `${share.away}%`)
for (const s of final.stats) row(s.label, s.values.home, s.values.away)
for (const c of cardRows(sport, final)) row(c.label, c.values.home, c.values.away)
for (const w of final.warnings) console.log(`Warning: ${w.message}`)
