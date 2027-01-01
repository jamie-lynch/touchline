/**
 * Reviews finished matches as an editor would: sets sync marks, corrects the log, chooses clips,
 * and reads the downloaded files back. The timecodes expected here were worked out by hand.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { timedFixtures } from '@touchline/fixtures'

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
const post = async (path: string, body: unknown) => {
  const res = await fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json() as Promise<{ id: string }>
}

type Page = any
async function open(sport: 'rugby' | 'football', width: number) {
  const { id: _, ...match } = timedFixtures[sport].setup
  const { id } = await post('/matches', match)
  for (const e of timedFixtures[sport].events) await post(`/matches/${id}/events`, e)
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 2,
  })
  const page: Page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e: Error) => failures.push(`${sport}: ${e.message}`))
  await page.goto(`${base}/match/${id}/review`)
  await page.getByText('All saved').waitFor()
  /** Text of the row for an entry, one item per cell. */
  const row = (name: string): Promise<string[]> =>
    page.locator('.clips tbody tr', { hasText: name }).first().locator('td').allInnerTexts()
  const download = async (button: string) => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: button }).click(),
    ])
    return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf8') }
  }
  const mark = async (moment: string, timecode: string, recording: string) => {
    await page.locator('#mark-moment').selectOption({ label: moment })
    await page.locator('#mark-timecode').fill(timecode)
    await page.locator('#mark-recording').fill(recording)
    await page.locator('#mark-timecode').press('Enter')
  }
  const saved = () => page.getByText('All saved').waitFor()
  return { id, page, context, row, download, mark, saved }
}

async function rugby() {
  const r = await open('rugby', 1440)
  const { page } = r
  const clipList = page.getByRole('button', { name: 'Clip list, CSV' })
  check('no clip list before a sync mark', await clipList.isDisabled())
  await r.mark('First half starts', '10:00', '')
  check('a bad timecode is explained', await page.getByText('like 10:00:00:00').last().isVisible())
  await r.mark('First half starts', '10:00:00:00', 'Card 1')
  await r.mark('Second half starts', '11:00:00:00', 'Card 2')
  await page.getByText('(Card 2)').waitFor()
  let row = await r.row('Conversion, Okoro')
  check(
    'first half clip',
    row.slice(4, 8).join() === 'Card 1,10:09:56:00,10:10:11:00,10:10:21:00',
    row,
  )
  row = await r.row('Penalty try')
  check(
    'second half clip',
    row.slice(4, 8).join() === 'Card 2,11:12:05:00,11:12:20:00,11:12:30:00',
    row,
  )

  await page.getByRole('checkbox', { name: 'Use Yellow card, Coyle' }).first().uncheck()
  await page.getByLabel('Seconds before Drop goal, Dunn').fill('30')
  await page.getByLabel('Seconds before Drop goal, Dunn').press('Enter')
  // 21:05 of the half, plus 2:20 stopped for the video referee.
  row = await r.row('Drop goal')
  check('one clip made longer', row[5] === '11:22:55:00' && row[7] === '11:23:35:00', row)
  await page.locator('#after').fill('12')
  await page.locator('#after').press('Tab')
  check(
    'every other clip made longer',
    (await r.row('Try, Tanner'))[7] === '11:44:32:00',
    await r.row('Try, Tanner'),
  )

  await page.getByRole('button', { name: 'Add a missed entry' }).click()
  await page.locator('#add-what').selectOption({ label: 'Highlight' })
  await page.locator('#add-note').fill('Big tackle, "huge" cheer')
  await page.locator('#add-time').fill('50:00')
  await page.getByRole('button', { name: 'Add entry' }).click()
  check(
    'an entry outside the period is explained',
    await page.getByText('First half ran from 0:00 to 42:00').isVisible(),
  )
  await page.locator('#add-time').fill('36:00')
  await page.getByRole('button', { name: 'Add entry' }).click()
  row = await r.row('Big tackle')
  // After the 95 second stoppage.
  check('a missed entry lands in its place', row[6] === '10:37:35:00', row)

  await page.getByRole('button', { name: 'Penalty, Okoro' }).click()
  await page.locator('#entry-time').fill('73:30')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('row', { name: '11:35:50:00' }).waitFor()
  check('correcting the clock moves the clip', true)
  await r.saved()
  await page.screenshot({ path: `${out}/r1-review.png`, fullPage: true })

  const clips = await r.download('Clip list, CSV')
  check(
    'clip list is named for the match',
    clips.name === 'harbour-northgate-2027-01-16-clips.csv',
    clips.name,
  )
  const lines = clips.text.trim().split('\r\n')
  check(
    'unticked and voided entries are left out',
    !/Coyle.*Coyle/s.test(clips.text) && !clips.text.includes('Cobb'),
  )
  check(
    'a clip as exported',
    lines[1] ===
      "Card 1,10:08:47:00,10:09:14:00,10:09:02:00,10',9:02,First half,Harbour,Try,14,Reid,5,0,,",
    lines[1],
  )
  check('awkward notes survive', clips.text.includes('"Big tackle, ""huge"" cheer"'))
  const everything = JSON.parse((await r.download('Everything, JSON')).text)
  check(
    'JSON has the result',
    everything.result.score.home === 24 && everything.result.score.away === 19,
  )

  await page.getByLabel('Show stats, clock and voided entries').check()
  const total = await page.locator('.clips tbody tr').count()
  const log = (await r.download('Full log, CSV')).text.trim().split('\r\n')
  check('full log leaves out only the voided try', log.length - 1 === total - 1, [
    log.length,
    total,
  ])
  await page.getByRole('button', { name: 'Try, Cobb' }).click()
  await page.getByRole('button', { name: 'Restore' }).click()
  check(
    'a voided entry can be restored',
    await page
      .getByRole('heading', { name: 'Harbour 29–19 Northgate' })
      .waitFor()
      .then(
        () => true,
        () => false,
      ),
  )
  await r.context.setOffline(true)
  await page.locator('#before').fill('20')
  await page.locator('#before').press('Enter')
  await page.getByText('Waiting to save').waitFor()
  check('changes made offline are held', true)
  await r.context.setOffline(false)
  await r.saved()
  await page.reload()
  await r.saved()
  check(
    'everything is kept after a reload',
    (await page.locator('#before').inputValue()) === '20' &&
      (await page.getByText('(Card 1)').isVisible()) &&
      !(await page.getByRole('checkbox', { name: 'Use Yellow card, Coyle' }).first().isChecked()),
  )
}

async function football() {
  const f = await open('football', 700)
  await f.page.locator('#fps').selectOption('25')
  await f.mark('Goal, Bell, 12:14', '01:12:14:10', '')
  await f.page.getByRole('button', { name: 'Remove mark' }).waitFor()
  check(
    'football extra time',
    (await f.row('Goal, Teale'))[6] === '03:25:40:10',
    await f.row('Goal, Teale'),
  )
  // The third kick, 1:20 into the shoot-out.
  check(
    'shoot-out kick',
    (await f.row('Missed, Teale'))[6] === '03:35:00:10',
    await f.row('Missed, Teale'),
  )
  check(
    'review fits a narrow window',
    (await f.page.evaluate('document.documentElement.scrollWidth')) === 700,
  )
  await f.page.screenshot({ path: `${out}/r2-review-narrow.png` })
  await f.page.getByRole('button', { name: 'Remove mark' }).click()
  check(
    'removing the only mark blocks the clip list again',
    await f.page
      .getByText('Add a sync mark to export')
      .waitFor()
      .then(
        () => true,
        () => false,
      ),
  )
}

try {
  await Promise.all([rugby(), football()])
} finally {
  await browser.close()
}
console.log(
  failures.length ? `\n${failures.length} failed\n${failures.join('\n')}` : '\nAll passed',
)
process.exit(failures.length ? 1 : 0)
