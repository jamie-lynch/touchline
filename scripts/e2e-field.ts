/**
 * Logs the scripted show jumping and dressage with the keyboard, checks the server worked out the
 * same results, then corrects one and looks at both in every other screen.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import {
  deriveField,
  placeText,
  rideResult,
  type AirChange,
  type FieldEvent,
  type FieldSetup,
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
const open = async (width = 1440, height = 900) => {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => failures.push(`page error: ${e.message}`))
  return page
}
const load = async (id: string) =>
  (await (await fetch(`${base}/api/matches/${id}`)).json()) as {
    setup: FieldSetup
    events: FieldEvent[]
  }
const results = (setup: FieldSetup, events: readonly FieldEvent[]) =>
  deriveField(setup, events).placings.map((p) => [
    placeText(p),
    p.entrant.rider,
    rideResult(p.ride),
    p.jumpOff && rideResult(p.jumpOff),
  ])

const faults = { down: 'd', refusal: 'r', water: 'w' } as const
const reasons = { eliminated: 'e', fall: 'f', retired: 'r', withdrawn: 'w' } as const
const mark = (m: number | null) =>
  m === null ? '-' : m === 10 ? 't' : `${Math.floor(m)}${m % 1 ? '.' : ''}`

async function run(sport: 'jumping' | 'dressage', label: string, asked: string) {
  const { setup, events } = fixtures[sport] as { setup: FieldSetup; events: FieldEvent[] }
  const page = await open()
  const keys = async (text: string) => {
    for (const k of text) await page.keyboard.press(k)
  }
  const saved = () => page.getByText('All saved').waitFor()
  await page.clock.install({ time: new Date(Date.parse(events[0]!.at) - 60_000) })
  await page.goto(`${base}/new`)
  await page.getByLabel(label, { exact: true }).check()
  await page.getByRole('button', { name: 'Create match' }).click()
  check(`${sport}: asks for what is missing`, await page.getByRole('alert').innerText(), asked)
  await page.getByRole('button', { name: 'Fill in a sample competition' }).click()
  await page.screenshot({ path: `${out}/f-${sport}-setup.png`, fullPage: true })
  await page.getByRole('button', { name: 'Create match' }).click()
  await saved()
  const id = new URL(page.url()).pathname.split('/')[2]!

  const shots: Record<number, string> =
    sport === 'jumping' ? { 7: 'faults', 31: 'late' } : { 20: 'marks' }
  for (const [i, e] of events.entries()) {
    await page.clock.pauseAt(new Date(e.at))
    if (e.type === 'enter') await keys('n')
    else if (e.type === 'go') await keys('g')
    else if (e.type === 'fault') await keys(`${e.fence!.toLowerCase()}${faults[e.kind]}`)
    else if (e.type === 'finish') await keys('f')
    else if (e.type === 'highlight') await keys('h')
    else if (e.type === 'error') await keys('e')
    else if (e.type === 'marks') {
      await keys(e.marks.map(mark).join(''))
      await page.keyboard.press('Enter')
    } else if (e.type === 'out') {
      // Nobody has come in for someone who withdrew, so bring them in first.
      if (e.reason === 'withdrawn') await keys('n')
      await keys(`x${reasons[e.reason]}`)
    }
    if (shots[i]) await page.screenshot({ path: `${out}/f-${sport}-${shots[i]}.png` })
  }
  await saved()
  const got = await load(id)
  check(`${sport}: the same results`, results(got.setup, got.events), results(setup, events))
  check(`${sport}: no warnings`, deriveField(got.setup, got.events).warnings, [])
  check(
    `${sport}: results on screen`,
    (await page.getByTestId('standings').locator('tbody tr').first().innerText()).replace(
      /\s+/g,
      ' ',
    ),
    sport === 'jumping'
      ? '1st 70 Maeve Doyle, Quiet Storm 0 / 77.95 0 / 39.86'
      : '1st 11 Idris Kone, Larkspur 69.917%',
  )
  await page.screenshot({ path: `${out}/f-${sport}-finished.png` })

  // A correction has to reach everything worked out from it.
  if (sport === 'jumping') {
    await page.locator('.log li button', { hasText: 'Knocked down at fence 7B, Tomas' }).click()
    await page.locator('dialog select').nth(2).selectOption('8')
    await page.screenshot({ path: `${out}/f-jumping-correcting.png` })
    await page.getByRole('button', { name: 'Void entry' }).click()
    await saved()
    const now = await load(id)
    const state = deriveField(now.setup, now.events)
    check(
      'jumping: a voided fault puts Reyes in the jump-off',
      state.waiting.map((e) => e.rider),
      ['Tomas Reyes'],
    )
    await page.locator('.log li.void button').first().click()
    await page.getByRole('button', { name: 'Restore' }).last().click()
  } else {
    await page.getByLabel('Show marks').check()
    await page.locator('.log li button', { hasText: 'Harmony' }).first().click()
    await page.getByLabel('Judge at C').selectOption('8.5')
    await page.getByRole('button', { name: 'Save' }).click()
    await saved()
    const now = await load(id)
    const novak = deriveField(now.setup, now.events).placings[1]!
    // Novak's judge at C goes from 113 marks to 114.5, which is 71.563%.
    check(
      'dressage: a corrected mark',
      [novak.entrant.rider, rideResult(novak.ride)],
      ['Pavel Novak', '69.896%'],
    )
    await page.locator('.log li button', { hasText: 'Harmony' }).first().click()
    await page.getByLabel('Judge at C').selectOption('7')
    await page.getByRole('button', { name: 'Save' }).click()
  }
  await saved()
  check(`${sport}: put back`, results(setup, (await load(id)).events), results(setup, events))

  await page.goto(`${base}/match/${id}/review`)
  await page.getByText('chosen.').or(page.getByText('Add a sync mark')).waitFor()
  await page.getByLabel('Timecode').fill('10:00:00:00')
  await page.getByRole('button', { name: 'Add mark' }).click()
  await page.getByText(/clips chosen/).waitFor()
  await page.screenshot({ path: `${out}/f-${sport}-review.png`, fullPage: true })
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Clip list, CSV' }).click(),
  ])
  check(
    `${sport}: names the clip list`,
    file.suggestedFilename().replace(/\d{4}-\d\d-\d\d/, 'date'),
    sport === 'jumping'
      ? 'harbour-grand-prix-date-clips.csv'
      : 'northgate-young-rider-test-date-clips.csv',
  )
  await page.close()

  const air = (change: AirChange) =>
    fetch(`${base}/api/matches/${id}/air`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(change),
    })
  const output = await open(1920, 1080)
  await output.goto(`${base}/match/${id}/output?background=pitch`)
  check(
    `${sport}: its own background`,
    await output.locator('[data-place]').getAttribute('data-place'),
    sport,
  )
  const stage = output.locator('.tl-stage')
  const show = async (name: string, change: AirChange, want: RegExp) => {
    check(`${sport}: ${name} accepted`, (await air(change)).status, 200)
    await output.waitForTimeout(1200)
    check(
      `${sport}: ${name} on air`,
      want.test((await stage.innerText()).replace(/\s+/g, ' ')),
      true,
    )
    await output.screenshot({ path: `${out}/f-${sport}-${name}.png` })
  }
  const jumping = sport === 'jumping'
  await show(
    'bug',
    { slot: 'bug', on: true },
    jumping ? /Won by Maeve Doyle 0 \/ 39.86/ : /Won by Idris Kone 69.917%/,
  )
  await show(
    'standings',
    { slot: 'full', cue: { type: 'score' } },
    jumping ? /=?1st Maeve Doyle Quiet Storm 0 0 \/ 39.86/ : /2nd Pavel Novak Old Copper 69.583%/,
  )
  await show(
    'detail',
    { slot: 'full', cue: { type: 'stats' } },
    jumping ? /7B Fence 2 0/ : /E Judge 70.125%/,
  )
  await show('startlist', { slot: 'full', cue: { type: 'startlist' } }, /Everyone has ridden/)
  const last = (await load(id)).events.findLast((e) => e.type === 'finish')!
  await show(
    'caption',
    { slot: 'caption', cue: { type: 'event', eventId: last.id } },
    jumping ? /Maeve Doyle Quiet Storm, 1st 0 \/ 39.86/ : /Pavel Novak Old Copper, 2nd 69.583%/,
  )
  await output.close()

  const narrow = await open(400, 800)
  await narrow.goto(`${base}/match/${id}/operate`)
  await narrow.getByTestId('standings').waitFor()
  const wide = await narrow.evaluate('document.documentElement.scrollWidth')
  check(`${sport}: fits a phone`, (wide as number) <= 400, true)
  await narrow.goto(`${base}/match/${id}/setup`)
  await narrow.getByRole('button', { name: 'Save and operate' }).waitFor()
  check(
    `${sport}: setup fits a phone`,
    ((await narrow.evaluate('document.documentElement.scrollWidth')) as number) <= 400,
    true,
  )
  await narrow.close()
}

try {
  await Promise.all([
    run(
      'jumping',
      'Show jumping',
      'Enter a name for the competition\nEnter at least two riders\nCourse: Enter the time allowed\nJump-off: Enter the fences\nJump-off: Enter the time allowed',
    ),
    run(
      'dressage',
      'Dressage',
      'Enter a name for the competition\nEnter at least two riders\nTest: Enter the movements',
    ),
  ])
} catch (e) {
  failures.push(String(e))
  console.error(e)
} finally {
  await browser.close()
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll passed')
process.exit(failures.length ? 1 : 0)
