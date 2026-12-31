/**
 * Makes stills and videos through the review page, then opens the files to check their size,
 * length, frame rate and transparency. Needs the renderer, and ffmpeg on this computer.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtures } from '@touchline/fixtures'

const base = process.argv[2] ?? 'http://localhost:8080'
const out = 'screenshots'
mkdirSync(out, { recursive: true })
const temp = mkdtempSync(join(tmpdir(), 'touchline-'))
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

const run = (command: string, ...args: string[]) =>
  execFileSync(command, args, { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] })
interface Info {
  width: number
  height: number
  avg_frame_rate: string
  nb_read_frames: string
  codec_name: string
  pix_fmt: string
  color_space: string
}
const probe = (file: string): Info =>
  JSON.parse(
    String(run('ffprobe', '-v', 'error', '-count_frames', '-show_streams', '-of', 'json', file)),
  ).streams[0]
/** Transparency of every pixel in one frame, from 0 (clear) to 255 (solid). */
function alpha(file: string, frame = 0): Buffer {
  // ffmpeg's own VP9 decoder ignores transparency.
  const decoder = file.endsWith('.webm') ? ['-c:v', 'libvpx-vp9'] : []
  const pick = `select=eq(n\\,${frame}),format=rgba,alphaextract`
  return run(
    'ffmpeg',
    ...['-v', 'error', ...decoder, '-i', file, '-vf', pick],
    ...['-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
  )
}
const point = (a: Buffer, x: number, y: number) => a[y * 1920 + x]!
const most = (a: Buffer) => a.reduce((m, v) => Math.max(m, v), 0)

try {
  const { setup, events } = fixtures.rugby
  const { id: _, ...match } = setup
  const { id } = await post('/matches', match)
  for (const e of events) await post(`/matches/${id}/events`, e)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  })
  const page: any = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => failures.push(e.message))
  await page.goto(`${base}/match/${id}/review`)
  const files = page.locator('.files li')
  const ready = async (n: number) => {
    await page.waitForFunction(
      `(() => {
        const rows = [...document.querySelectorAll('.files li')].map((l) => l.textContent)
        return rows.some((r) => r.includes('renderer')) || rows.filter((r) => r.includes('Ready')).length >= ${n}
      })()`,
      undefined,
      { timeout: 50_000 },
    )
    const failed = await files.filter({ hasText: 'renderer' }).allInnerTexts()
    if (failed.length) throw new Error(`Not made: ${failed.join('; ')}`)
  }
  const download = async (link: any): Promise<string> => {
    const [file] = await Promise.all([page.waitForEvent('download'), link.click()])
    const path = join(temp, file.suggestedFilename())
    await file.saveAs(path)
    return path
  }
  const row = (label: string, format: string) =>
    files.filter({ hasText: label }).filter({ hasText: format })
  const get = (label: string, format: string) =>
    download(row(label, format).getByRole('link', { name: 'Download' }))

  for (const label of ['Match stats', 'Timeline', 'Harbour line-up', 'Northgate line-up'])
    await page.getByLabel(label, { exact: true }).check()
  const started = Date.now()
  await page.getByRole('button', { name: 'Make 5 files' }).click()
  await ready(5)
  console.log(`      five stills took ${Date.now() - started} ms`)
  for (const [i, label] of [
    'Score and scorers',
    'Match stats',
    'Timeline',
    'Harbour line-up',
  ].entries()) {
    const path = await get(label, 'PNG')
    const { width, height } = probe(path)
    const a = alpha(path)
    check(
      `${label} is full size, solid in the middle and clear at the edge`,
      width === 1920 && height === 1080 && point(a, 960, 300) === 255 && point(a, 20, 20) === 0,
      [width, height, point(a, 960, 300), point(a, 20, 20)],
    )
    if (i === 0)
      check(
        'files are named for the match',
        path.endsWith('harbour-northgate-2027-01-16-score-and-scorers.png'),
        path,
      )
    // Shown over grey, so the transparency can be seen.
    run(
      'ffmpeg',
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=0x5c6b63:s=1920x1080',
      '-i',
      path,
      '-filter_complex',
      'overlay',
      '-frames:v',
      '1',
      `${out}/x${i + 1}-${label.toLowerCase().replaceAll(' ', '-')}.png`,
    )
  }

  // One caption, as video in both formats.
  const names = (await page.locator('.graphics-files label.choice').allInnerTexts()) as string[]
  for (const n of names.slice(0, 5)) await page.getByLabel(n, { exact: true }).uncheck()
  const boxes = page.locator('.clips tbody input[type=checkbox]')
  for (let i = 1; i < (await boxes.count()); i++) await boxes.nth(i).uncheck()
  await page.getByLabel('Captions for the chosen clips (1)').check()
  for (const [format, fps] of [
    ['mov', '50'],
    ['webm', '25'],
  ] as const) {
    await page.locator('#fps').selectOption(fps)
    await page.locator('#format').selectOption(format)
    await page.locator('#hold-seconds').fill('2')
    await page.getByRole('button', { name: 'Make 1 file' }).click()
  }
  const videos = Date.now()
  await ready(7)
  console.log(`      two videos took ${Date.now() - videos} ms`)
  await page.locator('.graphics-files').screenshot({ path: `${out}/x5-files.png` })
  for (const [format, fps, codec] of [
    ['ProRes', 50, 'prores'],
    ['WebM', 25, 'vp9'],
  ] as const) {
    const path = await get("10' Try, Reid", format)
    const info = probe(path)
    // 0.7 seconds on, 2 held and 0.4 off, plus the clear frame that ends it.
    const frames = Math.round(3.1 * fps) + 1
    check(
      `${format} has the right size, rate and length`,
      info.codec_name === codec &&
        info.width === 1920 &&
        info.height === 1080 &&
        info.avg_frame_rate === `${fps}/1` &&
        Number(info.nb_read_frames) === frames &&
        info.color_space === 'bt709',
      info,
    )
    const [first, coming, held, last] = [0, Math.round(0.2 * fps), fps, frames - 1].map((n) =>
      alpha(path, n),
    ) as [Buffer, Buffer, Buffer, Buffer]
    check(`${format} starts and ends clear`, most(first) <= 2 && most(last) <= 2, [
      most(first),
      most(last),
    ])
    const wide = (a: Buffer) =>
      Array.from({ length: 1920 }, (_, x) => point(a, x, 850)).filter((v) => v > 127).length
    check(
      `${format} moves on, then holds over a clear background`,
      wide(coming) > 0 &&
        wide(coming) < wide(held) &&
        point(held, 150, 850) >= 253 &&
        point(held, 960, 300) <= 2,
      [wide(coming), wide(held), point(held, 150, 850), point(held, 960, 300)],
    )
    const decoder = format === 'WebM' ? ['-c:v', 'libvpx-vp9'] : []
    const red = run(
      'ffmpeg',
      ...['-v', 'error', '-ss', '1.5', ...decoder, '-i', path],
      ...['-vf', 'crop=2:2:104:834,format=rgb24', '-frames:v', '1', '-f', 'rawvideo', '-'],
    )
    // Harbour's #b3122b.
    const off = Math.max(...[0xb3, 0x12, 0x2b].map((v, i) => Math.abs(v - red[i]!)))
    check(`${format} keeps the team colour`, off <= 3, [...red.subarray(0, 3)])
  }

  const zip = await download(page.getByRole('link', { name: 'as a ZIP' }))
  const listed = String(run('unzip', '-l', zip))
  check(
    'the ZIP has every file',
    listed.includes('7 files') && listed.includes('10-try-reid.mov'),
    listed,
  )
  run('unzip', '-tq', zip)

  await page.getByRole('button', { name: 'Penalty, Okoro' }).click()
  await page.getByRole('button', { name: 'Void entry' }).click()
  const old = row('Score and scorers', 'PNG')
  await old.getByText('Made before the latest changes').waitFor()
  check('a correction marks files as out of date', true)
  await old.getByRole('button', { name: 'Make again' }).click()
  await row('Score and scorers', 'PNG').getByText('Ready').waitFor({ timeout: 15_000 })
  check('making it again replaces the old one', (await files.count()) === 7, await files.count())
  await page.getByRole('button', { name: 'Remove Timeline, PNG' }).click()
  await row('Timeline', 'PNG').waitFor({ state: 'detached' })
  check('files can be removed', (await files.count()) === 6)
} finally {
  await browser.close()
  rmSync(temp, { recursive: true, force: true })
}
console.log(
  failures.length ? `\n${failures.length} failed\n${failures.join('\n')}` : '\nAll passed',
)
process.exit(failures.length ? 1 : 0)
