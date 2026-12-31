import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import type { ExportRequest } from '@touchline/core'
import { chromium, type Browser, type Page } from 'playwright-core'

export interface RenderOptions extends ExportRequest {
  matchId: string
  /** Where Touchline is running. */
  app: string
  /** File to write. */
  out: string
}

/** What the render page offers. See apps/web/src/Render.tsx. */
interface Stage {
  inMs: number
  outMs: number
  /** Draws the graphic t milliseconds after it came on, and out milliseconds after it began to leave. */
  draw(cue: ExportRequest['cue'], t: number | null, out: number | null): void
}

const encoders = {
  mov: [
    ['-c:v', 'prores_ks', '-profile:v', '4444'],
    ['-alpha_bits', '16', '-vendor', 'apl0', '-movflags', '+faststart'],
  ].flat(),
  // Alternate reference frames don't work with transparency.
  webm: [
    ['-c:v', 'libvpx-vp9', '-auto-alt-ref', '0'],
    ['-crf', '18', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1'],
  ].flat(),
}
const pixels = { mov: 'yuva444p10le', webm: 'yuva420p' }

/** Turns graphics into files by drawing them in a browser, one frame at a time. */
export class Renderer {
  #browser: Browser | undefined

  async #page(): Promise<Page> {
    if (!this.#browser?.isConnected())
      this.#browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    return this.#browser.newPage({ viewport: { width: 1920, height: 1080 } })
  }

  async close() {
    await this.#browser?.close()
  }

  async render({ matchId, app, out, cue, format, fps, holdMs }: RenderOptions) {
    const page = await this.#page()
    try {
      await page.goto(`${app}/match/${matchId}/render`)
      await page.waitForFunction('window.touchline', undefined, { timeout: 15_000 })
      const frame = async (t: number | null, left: number | null) => {
        await page.evaluate(
          ([c, a, b]) => (globalThis as unknown as { touchline: Stage }).touchline.draw(c, a, b),
          [cue, t, left] as const,
        )
        return page.screenshot({ omitBackground: true })
      }
      if (format === 'png') return await writeFile(out, await frame(null, null))

      const { inMs, outMs } = await page.evaluate(() => {
        const { inMs, outMs } = (globalThis as unknown as { touchline: Stage }).touchline
        return { inMs, outMs }
      })
      const step = 1000 / fps
      const last = Math.round((inMs + holdMs + outMs) / step)
      // Nothing moves while it holds, so ffmpeg repeats one picture for all of those frames.
      const firstHeld = Math.ceil(inMs / step)
      const lastHeld = Math.floor((inMs + holdMs) / step)
      const video = encode(out, format, fps, { at: firstHeld, extra: lastHeld - firstHeld })
      for (let i = 0; i <= last; i = i === firstHeld ? lastHeld + 1 : i + 1) {
        const left = i * step - inMs - holdMs
        await video.write(await frame(i * step, left > 0 ? left : null))
      }
      await video.end()
    } finally {
      await page.close()
    }
  }
}

function encode(
  out: string,
  format: 'mov' | 'webm',
  fps: number,
  hold: { at: number; extra: number },
) {
  const filters = [
    `loop=${hold.extra}:1:${hold.at}`,
    `scale=out_color_matrix=bt709:out_range=tv`,
    `format=${pixels[format]}`,
    // Says how the colours are stored, so editing programs don't have to guess.
    'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709',
  ]
  const ffmpeg = spawn(
    process.env.FFMPEG ?? 'ffmpeg',
    [
      ['-hide_banner', '-loglevel', 'error', '-y'],
      ['-f', 'image2pipe', '-c:v', 'png', '-framerate', String(fps), '-i', '-'],
      ['-vf', filters.join()],
      encoders[format],
      ['-r', String(fps), out],
    ].flat(),
    { stdio: ['pipe', 'ignore', 'pipe'] },
  )
  let said = ''
  ffmpeg.stderr.on('data', (d) => (said += d))
  const finished = new Promise<void>((done, fail) => {
    ffmpeg.on('error', fail)
    ffmpeg.on('close', (code) =>
      code === 0 ? done() : fail(new Error(`ffmpeg stopped: ${said.trim().slice(-500)}`)),
    )
  })
  // Reported by whichever of write and end is waiting.
  finished.catch(() => {})
  ffmpeg.stdin.on('error', () => {})
  return {
    async write(picture: Buffer) {
      if (ffmpeg.exitCode !== null) return finished
      if (!ffmpeg.stdin.write(picture)) await Promise.race([once(ffmpeg.stdin, 'drain'), finished])
    },
    end() {
      ffmpeg.stdin.end()
      return finished
    },
  }
}
