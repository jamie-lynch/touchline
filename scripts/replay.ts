import { parseArgs } from 'node:util'
import {
  newVideo,
  shapeOf,
  videoLog,
  writeReport,
  type Contest,
  type ContestEvent,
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
const isSport = (n = ''): n is Contest['sport'] => Object.hasOwn(fixtures, n)
if (!isSport(name) || !(speed > 0)) {
  console.error(
    `Usage: npm run replay -- ${Object.keys(fixtures).join('|')} [--server http://localhost:8080] [--speed 60 | --finished]`,
  )
  process.exit(1)
}
const { setup, events } = fixtures[name]
const shape = shapeOf(setup)

function describe(e: ContestEvent): string | undefined {
  if (e.type === 'void' || e.type === 'amend') {
    const target = (events as ContestEvent[]).find((t) => t.id === e.target)!
    if (e.type === 'void') return `Voided: ${describe(target)}`
    const after = shape.standing(setup, events.slice(0, events.findIndex((x) => x.id === e.id) + 1))
    const now = after.find((f) => f.id === e.target)
    return `Corrected: ${describe(target)} -> ${now && describe(now)}`
  }
  if (['tally', 'possession', 'clock', 'clockSet', 'highlight'].includes(e.type)) return
  return shape.describe(setup, e)
}

console.log(`${shape.title(setup)}, ${shape.sportName(setup)}\n`)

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
  const sofar = events.slice(0, i + 1)
  const row = videoLog(setup, sofar, newVideo).find((r) => r.event.id === e.id)
  const time = e.at.slice(11, 19)
  console.log(
    `${time} ${(row?.when ?? '').padStart(7)}  ${(row?.result ?? '').padStart(14)}  ${text}`,
  )
}

console.log(`\n${writeReport(setup, events)}`)
for (const w of shape.derive(setup, events).warnings) console.log(`Warning: ${w.message}`)
