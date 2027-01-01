/**
 * Logs every scripted matches in a real browser, using the keyboard as an operator would, then
 * checks the server ended up with the same match. Saves screenshots along the way.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import {
  deriveMatch,
  resultText,
  shirt,
  sports,
  type MatchEvent,
  type MatchSetup,
  type MatchState,
  type Sport,
} from '@touchline/core'
import { timedFixtures } from '@touchline/fixtures'

const base = process.argv[2] ?? 'http://localhost:8080'
const out = 'screenshots'
mkdirSync(out, { recursive: true })

// Preinstalled in cloud sessions. Elsewhere: npm install --no-save playwright
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const failures: string[] = []
const check = (what: string, got: unknown, want: unknown) => {
  if (isDeepStrictEqual(got, want)) return console.log(`ok    ${what}`)
  failures.push(what)
  console.log(`FAIL  ${what}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`)
}

async function run(sport: Sport['id']) {
  const { events, setup } = timedFixtures[sport]
  const s = sports[sport]
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => failures.push(`${sport} page error: ${e.message}`))
  const shot = (name: string) => page.screenshot({ path: `${out}/${name}.png` })
  const keys = async (...list: (string | number)[]) => {
    for (const k of list) await page.keyboard.press(String(k))
  }
  const number = (n: number | undefined) => (n === undefined ? [] : [...shirt(n), 'Enter'])

  await page.clock.install({ time: new Date(Date.parse(events[0]!.at) - 60_000) })
  await page.goto(`${base}/new`)
  await page.getByLabel(s.name, { exact: true }).check()
  await page.getByRole('button', { name: 'Create match' }).click()
  check(`${sport}: asks for missing details`, await page.getByRole('alert').isVisible(), true)
  await page.getByRole('button', { name: 'Fill in sample teams' }).click()
  check(`${sport}: clears old messages`, await page.getByRole('alert').count(), 0)
  if (sport === 'rugby') await shot('1-new-match')
  await page.getByRole('button', { name: 'Create match' }).click()
  await page.getByText('All saved').waitFor()
  const id = new URL(page.url()).pathname.split('/')[2]!

  /** Finds a log row by its place in the log, newest first, and opens it. */
  const openEntry = async (target: string, upTo: number) => {
    const facts = events.slice(0, upTo).filter((e) => e.type !== 'amend' && e.type !== 'void')
    const row = facts.length - 1 - facts.findIndex((e) => e.id === target)
    await page.locator('.log li button').nth(row).click()
  }
  await page.getByLabel('Show stats and clock').check()

  for (const [i, e] of events.entries()) {
    await page.clock.pauseAt(new Date(e.at))
    const team = 'team' in e && e.team === 'away' ? 'j' : 'f'
    if (sport === 'football' && i === 9) {
      // Drop the connection for six events, which make nine entries with the players' names.
      await page.getByText('All saved').waitFor()
      await page.route('**/events', (r: { abort(): void }) => r.abort())
    }
    switch (e.type) {
      case 'period':
      case 'fullTime': {
        // Extra time is the second choice when full time is on offer.
        const label = e.type === 'fullTime' ? 'Full time' : e.action === 'start' ? 'Start' : 'End'
        await page.locator('.steps button', { hasText: label }).click()
        break
      }
      case 'clock':
        await keys('.')
        break
      case 'possession':
        await (e.team ? keys(team, 'Space') : keys(','))
        break
      case 'score':
        await keys(team, s.scores[e.kind]!.key)
        if (sport === 'rugby' && e.clockMs === 74.5 * 60_000) {
          await keys(1)
          await shot('3-naming-the-scorer')
          await keys(0, 'Enter')
        } else await keys(...number(e.player))
        break
      case 'card':
        await keys(team, s.cards[e.kind]!.key, ...number(e.player))
        break
      case 'foul':
        await keys(team, s.fouls!.kinds[e.kind].key, ...number(e.player))
        break
      case 'sub':
        await keys(team, s.subKey, ...number(e.off), ...number(e.on))
        break
      case 'tally':
        await keys(team, s.tallies[e.stat]!.key)
        break
      case 'shootout':
        await keys(team, s.shootoutKeys![e.scored ? 'scored' : 'missed'], ...number(e.player))
        break
      case 'highlight':
        await keys('h')
        break
      case 'amend':
        await openEntry(e.target, i)
        await page.getByRole('dialog').getByLabel('Player').selectOption(String(e.changes.player))
        await shot('4-correcting-an-entry')
        await page.getByRole('button', { name: 'Save' }).click()
        break
      case 'void':
        await openEntry(e.target, i)
        await page.getByRole('button', { name: 'Void entry' }).click()
        break
    }
    if (sport === 'rugby' && e.type === 'score' && e.clockMs === 39.5 * 60_000) {
      check('rugby: shows who has the ball', await page.locator('.ball').count(), 1)
      await page.clock.runFor(1000)
      await shot('2-operating')
    }
    if (sport === 'football' && i === 14) {
      const status = page.getByRole('status')
      check('football: says entries are waiting', await status.innerText(), '9 waiting to save')
      await shot('6-connection-lost')
      await page.unroute('**/events')
      await page.clock.runFor(2000)
      await page.getByText('All saved').waitFor()
      check('football: saves them on reconnecting', await status.innerText(), 'All saved')
    }
    if (sport === 'football' && i === events.length - 2) await shot('7-shoot-out')
  }
  await page.getByText('All saved').waitFor()
  await page.getByLabel('Show stats and clock').uncheck()
  if (sport === 'rugby') await shot('5-full-time')
  else if (sport !== 'football') await shot(`s-${sport}-operating`)

  const saved = (await (await fetch(`${base}/api/matches/${id}`)).json()) as {
    setup: MatchSetup
    events: MatchEvent[]
  }
  const compare = (m: MatchState) => ({
    score: m.score,
    goals: m.goals,
    winner: m.winner,
    shootout: m.shootout,
    fouls: m.fouls,
    stats: m.stats,
    cards: m.cards,
    possession: m.possession.bankedMs,
    onPitch: m.onPitch,
    timeline: m.timeline.map(
      ({ event: { id: _, seq: _s, matchId: _m, at: _a, ...event }, score }) => ({
        ...event,
        score,
      }),
    ),
    suspensions: m.suspensions.map(({ eventId: _, ...x }) => x),
    warnings: m.warnings.map((w) => w.code),
  })
  const got = compare(deriveMatch(saved.setup, saved.events))
  const want = compare(deriveMatch(setup, events))
  for (const k of Object.keys(want) as (keyof typeof want)[])
    check(`${sport}: ${k}`, got[k], want[k])
  check(
    `${sport}: score on screen`,
    (await page.getByTestId('score').innerText()).split('\n')[0],
    resultText(s, want),
  )

  if (sport === 'hockey') {
    // Zeller's goal at 20:10 is 9:50 on a clock that counts down.
    await page.locator('.log li button', { hasText: 'Goal, Zeller' }).click()
    const time = page.getByRole('dialog').getByLabel('Match clock')
    check('hockey: edits show the time left', await time.inputValue(), '9:50')
    await time.fill('8:00')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.getByText('All saved').waitFor()
    const { events: now } = (await (await fetch(`${base}/api/matches/${id}`)).json()) as {
      events: MatchEvent[]
    }
    const goal = deriveMatch(setup, now).timeline.find(
      ({ event }) => event.type === 'score' && event.kind === 'goal' && event.team === 'away',
    )
    check('hockey: a corrected time is saved as time played', goal?.event.clockMs, 22 * 60_000)
  }
  if (sport === 'rugby') {
    await keys('Control+z')
    await page.getByText('Undone: Full time').waitFor()
    await keys('Control+Shift+z')
    await page.getByText('Restored: Full time').waitFor()
    // A click must not leave focus on a button, or Space would press it again.
    await page.locator('.pad button', { hasText: 'Highlight' }).click()
    const before = await page.locator('.log li').count()
    await keys('Space')
    check('rugby: Space does not repeat a click', await page.locator('.log li').count(), before)
  } else {
    await page.setViewportSize({ width: 820, height: 1180 })
    const wide = await page.evaluate('document.documentElement.scrollWidth')
    check('football: fits a narrow window', wide, 820)
    await page.goto(base)
    await page.getByRole('button', { name: 'Operate' }).first().waitFor()
    await page.setViewportSize({ width: 1440, height: 900 })
    await shot('8-matches')
  }
  await context.close()
}

try {
  await Promise.all((Object.keys(sports) as Sport['id'][]).map(run))
} finally {
  await browser.close()
}
console.log(failures.length ? `\n${failures.length} failed` : `\nAll passed. Screenshots: ${out}/`)
process.exit(failures.length ? 1 : 0)
