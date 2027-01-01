/**
 * Runs the graphics control page and the output page side by side, as they would be at a match,
 * and checks that what is taken on air appears, follows corrections, and leaves a clear picture.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { EventBody, MatchEvent, AirChange, Sport } from '@touchline/core'
import { asLive, timedFixtures } from '@touchline/fixtures'

const base = process.argv[2] ?? 'http://localhost:8080'
const out = 'screenshots'
mkdirSync(out, { recursive: true })
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const failures: string[] = []
const check = (what: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${ok ? '' : `: got ${JSON.stringify(got)}`}`)
  if (!ok) failures.push(what)
}

const post = async <T>(path: string, body: unknown): Promise<T> => {
  const res = await fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json() as Promise<T>
}

type Page = any
async function open(sport: Sport['id']) {
  const { setup, events } = timedFixtures[sport]
  const { id: _, ...match } = setup
  const { id } = await post<{ id: string }>('/matches', match)
  let next = 0
  /** Plays the script up to and including the first event that passes. */
  const playTo = async (until: (e: MatchEvent) => boolean) => {
    const end = events.findIndex((e, i) => i >= next && until(e))
    if (end < 0) throw new Error('Nothing in the script matches')
    for (; next <= end; next++)
      for (const live of asLive(sport, next, new Date())) await post(`/matches/${id}/events`, live)
    return events[end]!
  }
  const add = (body: EventBody, like: MatchEvent) =>
    post(`/matches/${id}/events`, {
      ...body,
      id: `extra-${Math.random()}`,
      at: new Date().toISOString(),
      period: like.period,
      clockMs: like.clockMs,
    })
  const context = await browser.newContext()
  const page = async (path: string, width: number, height: number, deviceScaleFactor = 1) => {
    const own = deviceScaleFactor === 1 ? context : await browser.newContext({ deviceScaleFactor })
    const p: Page = await own.newPage()
    p.setDefaultTimeout(5000)
    p.on('pageerror', (e: Error) => failures.push(`${path}: ${e.message}`))
    await p.setViewportSize({ width, height })
    await p.goto(`${base}/match/${id}/${path}`)
    return p
  }
  return { id, playTo, add, page }
}

/** Transparency at points on the page, from 0 (clear) to 255 (solid). */
const reader: Page = await browser.newPage()
async function alpha(page: Page, points: [number, number][]): Promise<number[]> {
  const png = (await page.screenshot({ omitBackground: true })).toString('base64')
  return reader.evaluate(
    async ([data, at]: [string, [number, number][]]) => {
      const g = globalThis as any
      const image = await g.createImageBitmap(
        await (await fetch(`data:image/png;base64,${data}`)).blob(),
      )
      const c = new g.OffscreenCanvas(image.width, image.height).getContext('2d')
      c.drawImage(image, 0, 0)
      if (at.length) return at.map(([x, y]) => c.getImageData(x, y, 1, 1).data[3])
      const all = c.getImageData(0, 0, image.width, image.height).data
      let most = 0
      for (let i = 3; i < all.length; i += 4) most = Math.max(most, all[i])
      return [most]
    },
    [png, points],
  )
}

const settle = (p: Page) => p.waitForTimeout(1300)
const shows = (p: Page, text: string) =>
  p
    .getByText(text)
    .first()
    .waitFor()
    .then(
      () => true,
      () => false,
    )
const goes = (p: Page, selector: string) =>
  p
    .locator(selector)
    .waitFor({ state: 'detached' })
    .then(
      () => true,
      () => false,
    )

async function rugby() {
  const m = await open('rugby')
  await m.playTo((e) => e.type === 'score' && e.team === 'away' && e.kind === 'penaltyGoal')
  const [clean, pitch, control] = await Promise.all([
    m.page('output', 1920, 1080),
    m.page('output?background=pitch', 1920, 1080),
    m.page('graphics', 1440, 900, 2),
  ])
  const shot = (name: string) => pitch.screenshot({ path: `${out}/${name}.png` })
  const preview = control.getByRole('region', { name: 'Preview' })
  await control.getByText('Connected', { exact: true }).waitFor()
  check('output starts completely clear', (await alpha(clean, []))[0] === 0)

  await control.keyboard.press('b')
  check('score bug comes on', await shows(clean, 'HAR'))
  await settle(clean)
  const [bug, middle, corner] = await alpha(clean, [
    [110, 70],
    [960, 540],
    [1900, 1060],
  ])
  check('bug is solid and the rest is clear', bug === 255 && middle === 0 && corner === 0, [
    bug,
    middle,
    corner,
  ])

  const tryScored = await m.playTo((e) => e.type === 'score' && e.kind === 'try')
  check('a new score is lined up', await shows(preview, 'Vale'))
  check('but not put on air', (await clean.locator('.tl-caption').count()) === 0)
  await control.screenshot({ path: `${out}/g1-control.png` })

  const started = Date.now()
  await control.keyboard.press('Enter')
  await clean.locator('.tl-caption').waitFor()
  console.log(`      caption reached the output ${Date.now() - started} ms after the key`)
  await settle(pitch)
  await shot('g2-caption')
  await m.playTo((e) => e.type === 'amend')
  check('a corrected scorer changes on air', await shows(clean, 'Sharp'))
  await m.add({ type: 'void', target: tryScored.id }, tryScored)
  check('a voided score leaves the screen', await goes(clean, '.tl-caption'))

  await m.playTo((e) => e.type === 'card')
  await control.keyboard.press('Escape')
  check('the card is lined up', await shows(preview, 'Quill'))
  await control.locator('#hold').fill('2')
  await control.locator('h1').click()
  await control.getByRole('button', { name: 'Take on air' }).click()
  await clean.locator('.tl-caption').waitFor()
  await settle(pitch)
  await shot('g3-card-and-sin-bin')
  check('a timed caption leaves by itself', await goes(clean, '.tl-caption'))

  await control.keyboard.press('d')
  await m.playTo((e) => e.type === 'score' && e.clockMs === 39.5 * 60_000)
  check('a graphic chosen by hand stays in preview', await shows(preview, 'Possession'))
  await control.keyboard.press('Enter')
  check('stats come on', await shows(clean, 'Possession'))
  check('the bug makes way', await goes(clean, '.tl-bug'))
  await settle(pitch)
  await shot('g4-stats')

  await m.playTo((e) => e.type === 'fullTime')
  await control.keyboard.press('s')
  await control.keyboard.press('Enter')
  check('one full screen replaces another', await shows(clean, 'Conversions'))
  await settle(pitch)
  await settle(pitch)
  await shot('g5-full-time')
  await control.keyboard.press('f')
  await control.keyboard.press('Enter')
  check('line-up comes on', await shows(clean, 'Replacements'))
  await settle(pitch)
  await shot('g6-line-up')

  const late = await m.page('output', 1920, 1080)
  check('a page opened late shows what is on air', await shows(late, 'Replacements'))
  await control.keyboard.press('Escape')
  check(
    'clearing brings the bug back',
    (await goes(clean, '.tl-full')) && (await shows(clean, 'HAR')),
  )
  await control.keyboard.press('b')
  await settle(clean)
  check('output ends completely clear', (await alpha(clean, []))[0] === 0)

  await control.locator('#cap-name').fill('Alexandra Featherstonehaugh-Smythe')
  await control.locator('#cap-role').fill('Commentator')
  await control.locator('#cap-role').press('Enter')
  check('a typed name is previewed', await shows(preview, 'Commentator'))
  await control.keyboard.press('Enter')
  check('and goes to air', await shows(clean, 'Commentator'))
}

async function football() {
  const m = await open('football')
  const [pitch, control] = await Promise.all([
    m.page('output?background=pitch', 1920, 1080),
    m.page('graphics', 700, 900),
  ])
  const preview = control.getByRole('region', { name: 'Preview' })
  await control.getByText('Connected', { exact: true }).waitFor()
  check(
    'control fits a narrow window',
    (await control.evaluate('document.documentElement.scrollWidth')) === 700,
  )
  await control.keyboard.press('b')
  await m.playTo((e) => e.type === 'score' && e.kind === 'ownGoal')
  await shows(preview, 'Frost')
  await control.keyboard.press('Enter')
  check('added time counts separately', await shows(pitch, '+1:3'))
  await settle(pitch)
  await pitch.screenshot({ path: `${out}/g7-added-time.png` })
  await m.playTo((e) => e.type === 'sub')
  await shows(preview, '14 Teale')
  await control.keyboard.press('Enter')
  check('substitution comes on', await shows(pitch, '14 Teale'))
  await settle(pitch)
  await pitch.screenshot({ path: `${out}/g8-substitution.png` })
  await m.playTo((e) => e.type === 'fullTime')
  await control.keyboard.press('Escape')
  check('shoot-out score on the bug', await shows(pitch, '4–3'))
  await settle(pitch)
  await pitch.screenshot({ path: `${out}/g9-shoot-out.png` })
}

/** What the other sports do differently on screen. */
async function others() {
  const air = async (sport: Sport['id']) => {
    const m = await open(sport)
    const pitch = await m.page('output?background=pitch', 1920, 1080)
    check(
      `${sport}: its own background`,
      (await pitch.locator('[data-place]').getAttribute('data-place')) === sport,
    )
    const put = async (change: AirChange, name: string) => {
      await post(`/matches/${m.id}/air`, change)
      await settle(pitch)
      // Nothing may be cut off or run into its neighbour.
      const cramped = await pitch.evaluate(
        `[...document.querySelectorAll('.tl-full strong, .tl-full b, .tl-full span, .tl-bar > span')]
          .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)`,
      )
      check(`${sport}: ${name} fits`, cramped.length === 0, cramped)
      await pitch.screenshot({ path: `${out}/s-${sport}-${name}.png` })
    }
    return { ...m, pitch, put }
  }
  const hockey = async () => {
    const { playTo, pitch, put } = await air('hockey')
    await playTo((e) => e.type === 'card' && e.kind === 'green')
    await put({ slot: 'bug', on: true }, 'bug')
    check('hockey: clock counts down', await shows(pitch, '5:5'))
    check('hockey: two minutes off for a green', await shows(pitch, '10 players 1:'))
    const card = await playTo((e) => e.type === 'card' && e.kind === 'yellow')
    await put({ slot: 'caption', cue: { type: 'event', eventId: card.id } }, 'caption')
    await playTo((e) => e.type === 'fullTime')
    await put({ slot: 'full', cue: { type: 'timeline' } }, 'timeline')
    check('hockey: shoot-out is not called penalties', await shows(pitch, 'Shoot-out 3–2'))
  }
  const league = async () => {
    const { playTo, put } = await air('league')
    await playTo((e) => e.type === 'fullTime')
    await put({ slot: 'full', cue: { type: 'stats' } }, 'stats')
    await put({ slot: 'full', cue: { type: 'lineup', team: 'home' } }, 'line-up')
  }
  const gaelic = async () => {
    const { playTo, pitch, put } = await air('gaelic')
    const card = await playTo((e) => e.type === 'card' && e.kind === 'black')
    await put({ slot: 'bug', on: true }, 'bug')
    await put({ slot: 'caption', cue: { type: 'event', eventId: card.id } }, 'caption')
    await playTo((e) => e.type === 'fullTime')
    await put({ slot: 'full', cue: { type: 'score' } }, 'score')
    check('gaelic: goals and points', await shows(pitch, '1-10'))
    await put({ slot: 'full', cue: { type: 'timeline' } }, 'timeline')
    await put({ slot: 'full', cue: { type: 'stats' } }, 'stats')
  }
  const hurling = async () => {
    const { playTo, put } = await air('hurling')
    await playTo((e) => e.type === 'fullTime')
    await put({ slot: 'bug', on: true }, 'bug')
    await put({ slot: 'full', cue: { type: 'timeline' } }, 'timeline')
    await put({ slot: 'full', cue: { type: 'score' } }, 'score')
  }
  const basketball = async () => {
    const { playTo, pitch, put } = await air('basketball')
    const fifth = await playTo((e) => e.type === 'foul' && e.period === 'q4' && e.player === 33)
    await put({ slot: 'bug', on: true }, 'bug')
    check('basketball: team fouls on the bug', await shows(pitch, 'Fouls 4, bonus to HAR'))
    await put({ slot: 'caption', cue: { type: 'event', eventId: fifth.id } }, 'caption')
    check('basketball: a player fouling out', await shows(pitch, 'out of the game'))
    await playTo((e) => e.type === 'fullTime')
    await put({ slot: 'full', cue: { type: 'score' } }, 'score')
    await put({ slot: 'full', cue: { type: 'timeline' } }, 'timeline')
    await put({ slot: 'full', cue: { type: 'stats' } }, 'stats')
    await put({ slot: 'full', cue: { type: 'lineup', team: 'home' } }, 'line-up')
  }
  await Promise.all([hockey(), league(), gaelic(), hurling(), basketball()])
}

try {
  await Promise.all([rugby(), football(), others()])
} finally {
  await browser.close()
}
console.log(
  failures.length ? `\n${failures.length} failed\n${failures.join('\n')}` : '\nAll passed',
)
process.exit(failures.length ? 1 : 0)
