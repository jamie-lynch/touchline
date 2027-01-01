/**
 * Uses the built demo as a visitor would, served from a folder with no server behind it, the way
 * GitHub Pages does.
 */
import { sportNames } from '@touchline/core'
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { extname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../apps/web/dist-demo')
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
}
const missing: string[] = []
const server = createServer((req, res) => {
  const path = new URL(req.url!, 'http://x').pathname
  let file = join(root, path.replace(/^\/touchline\//, '/'))
  if (path.startsWith('/touchline/') && existsSync(file) && statSync(file).isDirectory())
    file = join(file, 'index.html')
  if (!path.startsWith('/touchline/') || !existsSync(file)) {
    missing.push(path)
    return void res.writeHead(404).end()
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/plain' })
  createReadStream(file).pipe(res)
})
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const base = `http://localhost:${(server.address() as AddressInfo).port}/touchline/`

const out = 'screenshots'
mkdirSync(out, { recursive: true })
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const failures: string[] = []
const check = (what: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${ok ? '' : `: got ${JSON.stringify(got)}`}`)
  if (!ok) failures.push(what)
}
type Page = any
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
})
const open = async (path = ''): Promise<Page> => {
  const p = await context.newPage()
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e: Error) => failures.push(e.message))
  await p.goto(base + path)
  return p
}
const appears = (locator: any) =>
  locator
    .first()
    .waitFor()
    .then(
      () => true,
      () => false,
    )

try {
  const home = await open()
  check(
    'starts with a finished match in every sport',
    await appears(home.getByText('Hurling, set up')),
  )
  await home.screenshot({ path: `${out}/d1-home.png` })

  const review = await open('#/match/har-nor-rugby/review')
  check(
    'a link straight to a page works',
    await appears(review.getByText('Harbour 24–19 Northgate')),
  )
  check('clips are ready to export', await appears(review.getByText('10:09:02:00')))
  const report = review.getByRole('textbox', { name: 'Match report' })
  await review.getByText('Written from the log').waitFor()
  await report.fill('My own report')
  await review.getByText('Edited and saved').waitFor()
  await review.reload()
  await review.getByText('Edited and saved').waitFor()
  check('an edited report is kept', (await report.inputValue()) === 'My own report')

  await home.getByLabel('Sport').selectOption('Rugby union')
  await home.getByRole('button', { name: 'Play a match' }).click()
  const [output] = await Promise.all([
    context.waitForEvent('page'),
    home.getByRole('link', { name: 'Open the output in another tab' }).click(),
  ])
  output.setDefaultTimeout(20_000)
  check('score bug is on air in the other tab', await appears(output.getByText('HAR')))
  // The first try is about nine seconds in.
  await home.getByRole('region', { name: 'Preview' }).getByText('Reid').waitFor({ timeout: 20_000 })
  await home.keyboard.press('Enter')
  check('a caption taken in one tab shows in another', await appears(output.getByText('Reid')))
  await output.waitForTimeout(900)
  await output.screenshot({ path: `${out}/d2-output.png` })
  await home.getByRole('button', { name: 'Operate' }).click()
  check('the match goes on while moving around', await appears(home.getByText('Conversion, Okoro')))
  await home.getByRole('button', { name: 'All matches' }).click()
  await home.getByRole('button', { name: 'Stop playing' }).click()
  check('playing can be stopped', await appears(home.getByRole('button', { name: 'Play a match' })))

  await home.getByRole('button', { name: 'New match' }).click()
  await home.locator('input[required], .names input').first().waitFor()
  await home.goBack()
  check('the back button works', await appears(home.getByText('Try the demo')))

  // Undoing the last entry of the finished rugby match puts it back in play.
  const rugby = home.locator('.matches li', { hasText: 'Rugby union' }).last()
  await rugby.getByRole('button', { name: 'Operate' }).click()
  await home.getByText('Full time', { exact: true }).first().waitFor()
  await home.keyboard.press('Control+z')
  await home.getByText('Undone: Full time').waitFor()
  await home.getByText('All saved').waitFor()
  await home.reload()
  const again = home.getByRole('button', { name: /^Full time/ })
  check('changes survive a reload', await appears(again))
  await home.getByRole('button', { name: 'All matches' }).click()

  const count = () => home.locator('.matches li').count()
  await home.locator('.matches li').first().waitFor()
  check('the played match is listed', (await count()) === sportNames.length + 1, await count())
  await home.getByRole('button', { name: 'Reset demo' }).click()
  await home.getByRole('button', { name: 'Yes, delete my matches' }).click()
  await home.waitForFunction(
    `document.querySelectorAll(".matches li").length === ${sportNames.length}`,
  )
  check('reset puts the starter matches back', true)

  const phone = await browser.newContext({ viewport: { width: 390, height: 800 } })
  const small: Page = await phone.newPage()
  await small.goto(base)
  await small.getByText('Try the demo').waitFor()
  const width = await small.evaluate('document.documentElement.scrollWidth')
  check('fits a phone', width === 390, width)
  check('asks the web server only for files that exist', missing.length === 0, missing)
} finally {
  await browser.close()
  server.close()
}
console.log(
  failures.length ? `\n${failures.length} failed\n${failures.join('\n')}` : '\nAll passed',
)
process.exit(failures.length ? 1 : 0)
