/**
 * Logs the scripted tennis match with the keyboard, checks the server worked out the same match,
 * then corrects it and looks at it in every other screen.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import {
  deriveTennis,
  setsText,
  type AirChange,
  type TennisEvent,
  type TennisSetup,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'

const base = process.argv[2] ?? 'http://localhost:8080'
const out = 'screenshots'
mkdirSync(out, { recursive: true })
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const failures: string[] = []
const check = (what: string, got: unknown, want: unknown) => {
  if (isDeepStrictEqual(got, want)) return console.log(`ok    ${what}`)
  failures.push(what)
  console.log(`FAIL  ${what}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`)
}
const { setup, events } = fixtures.tennis
const keyFor = { winner: 'w', unforced: 'u', forced: 'e' } as const

const open = async (width = 1440, height = 900, deviceScaleFactor = 2) => {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => failures.push(`page error: ${e.message}`))
  return page
}
const load = async (id: string) =>
  (await (await fetch(`${base}/api/matches/${id}`)).json()) as {
    setup: TennisSetup
    events: TennisEvent[]
  }

try {
  const page = await open()
  const keys = async (text: string) => {
    for (const k of text) await page.keyboard.press(k)
  }
  const saved = () => page.getByText('All saved').waitFor()
  await page.clock.install({ time: new Date(Date.parse(events[0]!.at) - 60_000) })
  await page.goto(`${base}/new`)
  await page.getByLabel('Tennis', { exact: true }).check()
  await page.getByRole('button', { name: 'Create match' }).click()
  check(
    'asks for the players',
    await page.getByRole('alert').innerText(),
    'First player: Enter a name\nSecond player: Enter a name',
  )
  await page.getByRole('button', { name: 'Fill in sample players' }).click()
  await page.screenshot({ path: `${out}/t1-new-match.png` })
  await page.getByRole('button', { name: 'Create match' }).click()
  await saved()
  const id = new URL(page.url()).pathname.split('/')[2]!

  for (const [i, e] of events.entries()) {
    await page.clock.pauseAt(new Date(e.at))
    if (e.type === 'start') await keys('f')
    else if (e.type === 'highlight') await keys('h')
    else if (e.type === 'point') {
      if (e.how === 'doubleFault') await keys('dd')
      else {
        if (e.serve === 2) await keys('d')
        if (e.how === 'ace') await keys('a')
        else await keys((e.team === 'home' ? 'f' : 'j') + (e.how ? keyFor[e.how] : ''))
      }
    }
    if (i === 150) await page.screenshot({ path: `${out}/t2-operating.png` })
  }
  await saved()
  const got = await load(id)
  const compare = (s: ReturnType<typeof deriveTennis>) => ({
    sets: setsText(s),
    winner: s.winner,
    stats: s.stats,
    length: s.lengthMs,
    warnings: s.warnings,
    points: s.entries.map((e) => [e.winner, e.server, e.gain]),
  })
  check(
    'the same match',
    compare(deriveTennis(got.setup, got.events)),
    compare(deriveTennis(setup, events)),
  )
  check(
    'the score on screen',
    (await page.getByTestId('score').innerText()).replace(/\s+/g, ' '),
    ' Sets 1 2 3 Vale 2 6 65 6 Lindqvist 1 4 77 4',
  )

  // Give the first point to the other side, and the match must be worked out again from there.
  await page.locator('.log li button').last().waitFor()
  const first = page.locator('.log li button', { hasText: 'Point to Vale' }).last()
  await first.click()
  await page.getByLabel('Won by').selectOption('away')
  await page.screenshot({ path: `${out}/t3-correcting.png` })
  await page.getByRole('button', { name: 'Save' }).click()
  await saved()
  const changed = await load(id)
  const point = events.find((e) => e.type === 'point')!
  const expected = [...events]
  expected[events.indexOf(point)] = { ...point, team: 'away' }
  check(
    'a correction moves everything after it',
    setsText(deriveTennis(changed.setup, changed.events)),
    setsText(deriveTennis(setup, expected)),
  )
  await page.keyboard.press('Control+z')
  await page.getByText(/^Undone/).waitFor()
  await page.keyboard.press('Control+Shift+z')
  await page.getByText(/^Restored/).waitFor()
  await saved()
  await page.setViewportSize({ width: 820, height: 1180 })
  check('fits a narrow window', await page.evaluate('document.documentElement.scrollWidth'), 820)

  // A match played again from the script, for the screens that follow one.
  const post = async (path: string, body: unknown) => {
    const res = await fetch(`${base}/api${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(await res.text())
    return res.json()
  }
  const { id: _, ...match } = setup
  const { id: second } = (await post('/matches', match)) as { id: string }
  const output = await open(1920, 1080, 1)
  await output.goto(`${base}/match/${second}/output?background=pitch`)
  check(
    'tennis: its own background',
    await output.locator('[data-place]').getAttribute('data-place'),
    'tennis',
  )
  const control = await open()
  await control.goto(`${base}/match/${second}/graphics`)
  let next = 0
  const playTo = async (n: number) => {
    for (; next < n; next++) await post(`/matches/${second}/events`, events[next])
  }
  const put = async (change: AirChange, name: string) => {
    await post(`/matches/${second}/air`, change)
    await output.waitForTimeout(1300)
    const cramped = await output.evaluate(
      `[...document.querySelectorAll('.tl-full strong, .tl-full b, .tl-full span, .tl-rally span')]
        .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)`,
    )
    check(`${name} fits`, cramped, [])
    await output.screenshot({ path: `${out}/t-${name}.png` })
  }
  const text = async () =>
    ((await output.locator('.tl-stage').innerText()) as string).replace(/\s+/g, ' ')
  const broke = deriveTennis(setup, events).entries.find((e) => e.gain === 'break')!
  await playTo(events.indexOf(broke.event))
  await put({ slot: 'bug', on: true }, 'bug')
  check('the bug has the score', await text(), 'Vale 6 1 30 Lindqvist 4 1 40 Break point')
  await playTo(next + 1)
  await control.getByText('Set 2', { exact: true }).first().waitFor()
  await control.locator('body').press('Enter')
  await output.getByText('Breaks serve in set 2').waitFor()
  await put({ slot: 'bug', on: true }, 'caption')
  await control.screenshot({ path: `${out}/t4-graphics-control.png` })
  await playTo(events.length)
  await put({ slot: 'caption', cue: null }, 'bug-final')
  for (const type of ['score', 'stats', 'timeline'] as const)
    await put({ slot: 'full', cue: { type } }, type)

  const review = await open()
  await review.goto(`${base}/match/${second}/review`)
  await review.getByLabel('Timecode').fill('10:00:00:00')
  await review.getByRole('button', { name: 'Add mark' }).click()
  check('reviews only the points that mattered', await review.locator('.clips tbody tr').count(), 7)
  check('has nothing to doubt in its report', await review.locator('.doubts li').count(), 0)
  await review.screenshot({ path: `${out}/t5-review.png`, fullPage: true })

  const doubles = await open()
  await doubles.goto(`${base}/new`)
  await doubles.getByLabel('Tennis', { exact: true }).check()
  await doubles.getByLabel('Doubles').check()
  for (const [field, name] of Object.entries({
    'home-player-1': 'Imogen Vale',
    'home-player-2': 'Noor Ito',
    'away-player-1': 'Rosa Kerr',
    'away-player-2': 'Dele Oyelaran',
  }))
    await doubles.locator(`#${field}`).fill(name)
  await doubles.getByRole('button', { name: 'Create match' }).click()
  await doubles.getByText('All saved').waitFor()
  for (const k of 'j2') await doubles.keyboard.press(k)
  check(
    'doubles: names the server',
    await doubles.locator('.entry b').innerText(),
    'Dele Oyelaran to serve',
  )
  await doubles.screenshot({ path: `${out}/t6-doubles.png` })
} finally {
  await browser.close()
}
console.log(
  failures.length ? `\n${failures.length} failed\n${failures.join('\n')}` : '\nAll passed',
)
process.exit(failures.length ? 1 : 0)
