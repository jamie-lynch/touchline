/**
 * Logs the scripted cricket match with the keyboard, checks the server worked out the same match,
 * then corrects it and looks at it in every other screen.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import {
  cricketHeadline,
  deriveCricket,
  type AirChange,
  type CricketEvent,
  type CricketSetup,
  type FullCue,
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
const { setup, events } = fixtures.cricket

const open = async (width = 1440, height = 900, deviceScaleFactor = 2) => {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => failures.push(`page error: ${e.message}`))
  return page
}
const load = async (id: string) =>
  (await (await fetch(`${base}/api/matches/${id}`)).json()) as {
    setup: CricketSetup
    events: CricketEvent[]
  }
const wicketKeys = { bowled: 'b', caught: 'c', lbw: 'l', runOut: 'r', stumped: 's' } as const

/** What an operator would press for an entry. state is from just before it. */
function keysFor(e: CricketEvent, before: ReturnType<typeof deriveCricket>): string[] {
  if (e.type === 'innings') return [e.team === 'home' ? 'f' : 'j']
  if (e.type === 'batter' || e.type === 'bowler') return [...String(e.player), 'Enter']
  if (e.type === 'highlight') return ['h']
  if (e.type !== 'ball') throw new Error(`No keys for ${e.type}`)
  const first = [
    e.delivery === 'wide' ? 'w' : e.delivery === 'noBall' ? 'n' : '',
    e.off === 'bye' ? 'b' : e.off ? 'l' : '',
  ].filter(Boolean)
  const w = e.wicket
  if (!w) return [...first, String(e.runs)]
  const how = wicketKeys[w.how as keyof typeof wicketKeys]
  const ran =
    w.how === 'runOut'
      ? [w.out !== undefined && w.out !== before.current!.ends[0] ? '2' : '1', String(e.runs)]
      : []
  const by = w.how === 'bowled' || w.how === 'lbw' ? [] : [...String(w.fielder ?? ''), 'Enter']
  return [...first, 'o', how, ...ran, ...by]
}

try {
  const page = await open()
  const keys = async (list: string[]) => {
    for (const k of list) await page.keyboard.press(k)
  }
  const saved = () => page.getByText('All saved').waitFor()
  await page.clock.install({ time: new Date(Date.parse(events[0]!.at) - 60_000) })
  await page.goto(`${base}/new`)
  await page.getByLabel('Cricket', { exact: true }).check()
  await page.getByLabel('Overs a side').fill('')
  await page.getByRole('button', { name: 'Create match' }).click()
  const alert = await page.getByRole('alert').innerText()
  check('asks for the teams', /Home team: Enter a team name/.test(alert), true)
  check('asks for the overs', /Enter how many overs each side gets/.test(alert), true)
  await page.getByRole('button', { name: 'Fill in sample teams' }).click()
  await page.getByLabel('Overs a side').fill('10')
  await page.screenshot({ path: `${out}/c1-new-match.png`, fullPage: true })
  await page.getByRole('button', { name: 'Create match' }).click()
  await saved()
  const id = new URL(page.url()).pathname.split('/')[2]!

  for (const [i, e] of events.entries()) {
    await page.clock.pauseAt(new Date(e.at))
    await keys(keysFor(e, deriveCricket(setup, events.slice(0, i))))
    if (i === 30) await page.screenshot({ path: `${out}/c2-operating.png` })
    if (i === 23) await page.screenshot({ path: `${out}/c3-new-batter.png` })
  }
  await saved()
  await page.screenshot({ path: `${out}/c4-finished.png` })
  const got = await load(id)
  const compare = (s: ReturnType<typeof deriveCricket>) => ({
    result: s.result,
    innings: s.innings,
    warnings: s.warnings,
    overs: s.entries.map((e) => [e.over, e.batter, e.bowler, e.runs, e.wickets]),
  })
  check(
    'the same match',
    compare(deriveCricket(got.setup, got.events)),
    compare(deriveCricket(setup, events)),
  )
  check(
    'the score on screen',
    (await page.getByTestId('score').innerText()).replace(/\s+/g, ' ').trim(),
    'Score Overs Harbour 129–5 10 Northgate 122–7 10',
  )

  // Seven more runs off the last ball but three, and the match is tied.
  await page.locator('.log li button', { hasText: 'Six, Lind' }).first().click()
  await page.getByLabel('Runs made').fill('12')
  await page.getByRole('button', { name: 'Save' }).click()
  await saved()
  const lind = await load(id)
  check('a correction moves the total', deriveCricket(lind.setup, lind.events).current!.runs, 128)
  await page.locator('.log li button', { hasText: 'Wicket, Lind' }).first().click()
  await page.screenshot({ path: `${out}/c5-correcting.png` })
  await page.getByRole('dialog').getByRole('button', { name: '1', exact: true }).click()
  await page.getByText(/there’s a Super Over/).waitFor()
  await saved()
  const tied = await load(id)
  const level = deriveCricket(tied.setup, tied.events)
  check('a missed ball makes it a tie', [level.current!.runs, level.result], [129, null])
  check(
    'and the new batter has the run',
    level.current!.batters.find((b) => b.player === 11)!.runs,
    1,
  )
  check('the side that batted second goes first', level.next, 'away')
  await keys(['j', '9', 'Enter', '6', 'Enter', '3', '3', 'Enter', '4', '.', 'o', 'b'])
  await keys(['3', 'Enter', 'o', 'l'])
  await keys(['f', '1', '8', 'Enter', '5', 'Enter', '4', 'Enter', '6'])
  await page.getByText('Harbour beat Northgate in the Super Over').first().waitFor()
  await page.screenshot({ path: `${out}/c6-super-over.png` })
  await saved()
  await page.keyboard.press('Control+z')
  await page.getByText(/^Undone: Six, Ito/).waitFor()
  await page.keyboard.press('Control+Shift+z')
  await page.getByText(/^Restored: Six, Ito/).waitFor()
  await page.setViewportSize({ width: 820, height: 1180 })
  check('fits a narrow window', await page.evaluate('document.documentElement.scrollWidth'), 820)
  await page.screenshot({ path: `${out}/c7-narrow.png`, fullPage: true })

  // Rain, through the dialog.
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
  const { id: wet } = (await post('/matches', match)) as { id: string }
  const start = events.findLastIndex((e) => e.type === 'innings')
  for (const e of events.slice(0, start + 11)) await post(`/matches/${wet}/events`, e)
  const rain = await open()
  await rain.goto(`${base}/match/${wet}/operate`)
  await rain.getByRole('button', { name: 'Retired, rain or end early' }).click()
  await rain.getByLabel('What happened').selectOption('revise')
  await rain.getByLabel('Overs in this innings').fill('5')
  await rain.getByLabel(/New target/).fill('60')
  await rain.screenshot({ path: `${out}/c8-rain.png` })
  await rain.getByRole('button', { name: 'Save' }).click()
  await rain
    .getByText(/Need \d+ from \d+ balls/)
    .first()
    .waitFor()
  await rain.getByText('All saved').waitFor()
  const cut = await load(wet)
  const { current } = deriveCricket(cut.setup, cut.events)
  check('takes a new target', [current!.limit, current!.target], [5, 60])

  // A match played again from the script, for the screens that follow one.
  const { id: second } = (await post('/matches', match)) as { id: string }
  const output = await open(1920, 1080, 1)
  await output.goto(`${base}/match/${second}/output?background=pitch`)
  check(
    'cricket: its own background',
    await output.locator('[data-place]').getAttribute('data-place'),
    'cricket',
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
      `[...document.querySelectorAll('.tl-full strong, .tl-full b, .tl-full span, .tl-bar span')]
        
        .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 8)
        .map((e) => e.textContent)`,
    )
    check(`${name} fits`, cramped, [])
    const wide = await output.evaluate(
      `[...document.querySelectorAll('.tl-stage > *')]
        .filter((e) => { const r = e.getBoundingClientRect(); return r.right > 1870 || r.bottom > 1060 })
        .map((e) => e.className)`,
    )
    check(`${name} stays on screen`, wide, [])
    await output.screenshot({ path: `${out}/c-${name}.png` })
  }
  const text = async () =>
    ((await output.locator('.tl-stage').innerText()) as string).replace(/\s+/g, ' ')
  const caught = events.findIndex((e) => e.type === 'ball' && e.wicket?.how === 'caught')
  await playTo(caught)
  await put({ slot: 'bug', on: true }, 'bug')
  check(
    'the bug has the score',
    await text(),
    'HAR 20–0 2.1 Vale 9 7 Reyes 10 6 Dunne 0–1 Run rate 9.23 1',
  )
  await playTo(next + 1)
  await control.getByText('2.2', { exact: true }).first().waitFor()
  await control.locator('body').press('Enter')
  await output.getByText('c Voss b Dunne').waitFor()
  await put({ slot: 'bug', on: true }, 'caption')
  await control.screenshot({ path: `${out}/c9-graphics-control.png` })
  await playTo(events.length - 3)
  await put({ slot: 'caption', cue: null }, 'bug-chase')
  await playTo(events.length)
  await put({ slot: 'caption', cue: null }, 'bug-final')
  const cues: [string, FullCue][] = [
    ['score', { type: 'score' }],
    ['stats', { type: 'stats' }],
    ['partnerships', { type: 'timeline' }],
    ['batting', { type: 'batting', team: 'away' }],
    ['bowling', { type: 'bowling', team: 'home' }],
    ['lineup', { type: 'lineup', team: 'home' }],
  ]
  for (const [name, cue] of cues) await put({ slot: 'full', cue }, name)

  const review = await open()
  await review.goto(`${base}/match/${second}/review`)
  await review.getByLabel('Timecode').fill('10:00:00:00')
  await review.getByRole('button', { name: 'Add mark' }).click()
  // 12 wickets, 22 fours, 16 sixes and a highlight.
  check('suggests the clips that matter', await review.locator('.clips tbody tr').count(), 51)
  check('has nothing to doubt in its report', await review.locator('.doubts li').count(), 0)
  check(
    'headline',
    await review.locator('h1').innerText(),
    cricketHeadline(setup, deriveCricket(setup, events)),
  )
  await review.screenshot({ path: `${out}/c10-review.png` })
} finally {
  await browser.close()
}
console.log(
  failures.length ? `\n${failures.length} failed\n${failures.join('\n')}` : '\nAll passed',
)
process.exit(failures.length ? 1 : 0)
