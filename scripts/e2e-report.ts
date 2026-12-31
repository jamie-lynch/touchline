/**
 * Edits and checks a match report through the review page. It runs its own server, with a stand-in
 * for Claude that makes up a player and a score, so it needs no key and costs nothing.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { buildApp } from '../apps/server/src/app.ts'
import { fixtures } from '@touchline/fixtures'

const story = {
  headline: 'Reid double sinks Northgate',
  paragraphs: [
    'Reid scored twice as Harbour came from 11–7 down to win 24–19.',
    'Smith had made it 21–14 in the 77th minute, before Tanner’s late reply at Riverside Park.',
  ],
}
const claude = createServer((req, res) => {
  req.resume().on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' })
    const content = [{ type: 'text', text: JSON.stringify(story) }]
    const usage = { input_tokens: 1, output_tokens: 1 }
    const reply = { id: 'msg_1', type: 'message', role: 'assistant', model: 'stand-in' }
    res.end(JSON.stringify({ ...reply, content, usage, stop_reason: 'end_turn' }))
  })
})
await new Promise<void>((done) => claude.listen(0, '127.0.0.1', done))
const app = await buildApp({
  database: ':memory:',
  webRoot: resolve(import.meta.dirname, '../apps/web/dist'),
  claude: {
    apiKey: 'made-up',
    baseURL: `http://127.0.0.1:${(claude.address() as AddressInfo).port}`,
  },
})
const base = await app.listen({ host: '127.0.0.1', port: 0 })

const out = 'screenshots'
mkdirSync(out, { recursive: true })
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch()
const failures: string[] = []
const check = (what: string, ok: boolean, got?: unknown) => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${ok ? '' : `: got ${JSON.stringify(got)}`}`)
  if (!ok) failures.push(what)
}

try {
  const { id: _, ...payload } = fixtures.rugby.setup
  const id = (await app.inject({ method: 'POST', url: '/api/matches', payload })).json().id
  for (const e of fixtures.rugby.events)
    await app.inject({ method: 'POST', url: `/api/matches/${id}/events`, payload: e })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page: any = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => failures.push(e.message))
  await page.goto(`${base}/match/${id}/review`)
  const section = page.locator('.report')
  const box = section.getByRole('textbox', { name: 'Match report' })
  const press = (name: string) => section.getByRole('button', { name, exact: true }).click()
  const doubts = () => section.locator('.doubts b').allInnerTexts() as Promise<string[]>
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

  await section.getByText('Written from the log').waitFor()
  check('a report is ready', (await box.inputValue()).includes('Harbour beat Northgate 24–19'))
  check('its facts are all in the log', same(await doubts(), []), await doubts())
  await section.screenshot({ path: `${out}/y1-report.png` })

  await press('Write with Claude')
  await section.locator('.doubts').waitFor()
  const wrong = ['Smith', '21–14', '77th minute', 'Riverside Park']
  check(
    'made-up facts are listed',
    same((await doubts()).toSorted(), wrong.toSorted()),
    await doubts(),
  )
  await section.screenshot({ path: `${out}/y2-claude.png` })
  await press('Find 21–14')
  const picked = await box.evaluate((b: any) => b.value.slice(b.selectionStart, b.selectionEnd))
  check('Find selects it in the text', picked === '21–14', picked)

  await press('Riverside Park is right')
  await box.fill(
    (await box.inputValue()).replace(
      'Smith had made it 21–14 in the 77th minute',
      'Reid had made it 24–14',
    ),
  )
  await section.getByText('Checked against the log').waitFor()
  await section.getByText('Edited and saved').waitFor()
  await page.reload()
  await section.getByText('Edited and saved').waitFor()
  check('edits survive a reload', (await box.inputValue()).includes('Reid had made it 24–14'))
  check('so does saying something is right', same(await doubts(), []), await doubts())

  await press('Copy')
  await section.getByText('Copied').waitFor()
  const copied = await page.evaluate('navigator.clipboard.readText()')
  check('Copy copies it', copied === (await box.inputValue()))
  const [file] = await Promise.all([page.waitForEvent('download'), press('Download')])
  check(
    'Download saves the same text',
    file.suggestedFilename() === 'harbour-northgate-2027-01-16-report.md' &&
      readFileSync(await file.path(), 'utf8') === copied,
    file.suggestedFilename(),
  )

  await page.getByRole('button', { name: 'Penalty, Okoro' }).click()
  await page.getByRole('button', { name: 'Void entry' }).click()
  await section.getByText('The log has changed since').waitFor()
  check('a correction shows up in the check', (await doubts()).includes('24–19'), await doubts())
  await press('Start again from the log')
  check('starting again uses the new score', (await box.inputValue()).includes('# Harbour 21–19'))
  await press('Undo rewrite')
  check('and can be undone', (await box.inputValue()).includes('Reid had made it 24–14'))
  await section.getByText('Edited and saved').waitFor()

  // Leaving the page straight after typing must not lose it.
  await box.press('End')
  await box.pressSequentially(' Last words')
  await page.getByRole('button', { name: 'All matches' }).click()
  await page.goto(`${base}/match/${id}/review`)
  await section.getByText('Edited and saved').waitFor()
  check('typing then leaving saves', (await box.inputValue()).includes('Last words'))
} finally {
  await browser.close()
  await app.close()
  claude.close()
}
console.log(
  failures.length ? `\n${failures.length} failed\n${failures.join('\n')}` : '\nAll passed',
)
process.exit(failures.length ? 1 : 0)
