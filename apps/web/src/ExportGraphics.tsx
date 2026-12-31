import {
  cueLabel,
  exportFormats,
  type Cue,
  type ExportJob,
  type ExportList,
  type ExportRequest,
} from '@touchline/core'
import { useCallback, useEffect, useState } from 'react'
import type { Snapshot } from './client.ts'
import { api } from './router.ts'

const formats: Record<ExportRequest['format'], string> = {
  png: 'Still, PNG',
  mov: 'Video for editing, ProRes 4444',
  webm: 'Video for the web, WebM',
}
const short: Record<ExportRequest['format'], string> = { png: 'PNG', mov: 'ProRes', webm: 'WebM' }
const fulls: Cue[] = [
  { type: 'score' },
  { type: 'stats' },
  { type: 'timeline' },
  { type: 'lineup', team: 'home' },
  { type: 'lineup', team: 'away' },
]

/** Makes image and video files of the graphics. clips are the entries chosen for the clip list. */
export function ExportGraphics({ match, clips }: { match: Snapshot; clips: string[] }) {
  const { setup, events, video } = match
  const [list, setList] = useState<ExportList>()
  const [chosen, setChosen] = useState<Set<number>>(new Set([0]))
  const [captions, setCaptions] = useState(false)
  const [format, setFormat] = useState<ExportRequest['format']>('png')
  const [seconds, setSeconds] = useState('5')
  const [error, setError] = useState('')
  const base = `/matches/${setup.id}/exports`

  const load = useCallback(
    () => api<ExportList>(base).then(setList, (e: Error) => setError(e.message)),
    [base],
  )
  const busy = list?.jobs.some((j) => j.status === 'waiting' || j.status === 'working') ?? false
  const last = events.length
  useEffect(() => {
    void load()
    if (!busy) return
    const t = setInterval(load, 1000)
    return () => clearInterval(t)
    // last is here so that files are marked out of date as soon as the log changes.
  }, [load, busy, last])

  const cues: Cue[] = [
    ...fulls.filter((_, i) => chosen.has(i)),
    ...(captions
      ? clips
          .map((eventId): Cue => ({ type: 'event', eventId }))
          .filter((c) => cueLabel(setup, events, c) !== null)
      : []),
  ]
  const captionCount = clips.filter(
    (eventId) => cueLabel(setup, events, { type: 'event', eventId }) !== null,
  ).length
  const ask = async (requests: ExportRequest[]) => {
    setError('')
    try {
      for (const r of requests) await api(base, 'POST', r)
    } catch (e) {
      setError((e as Error).message)
    }
    await load()
  }
  const make = () => {
    const hold = Number(seconds)
    if (format !== 'png' && !(hold >= 1 && hold <= 30))
      return setError('Videos can hold for 1 to 30 seconds')
    const holdMs = format === 'png' ? 5000 : Math.round(hold * 1000)
    void ask(cues.map((cue) => ({ cue, format, fps: video.fps, holdMs })))
  }
  const again = ({ cue, format, fps, holdMs }: ExportJob) => ask([{ cue, format, fps, holdMs }])
  const remove = async (id: string) => {
    await api(`${base}/${id}`, 'DELETE').catch((e: Error) => setError(e.message))
    await load()
  }

  if (list && !list.available)
    return (
      <section className="graphics-files">
        <h2>Graphics files</h2>
        <p>
          Making stills and videos needs the renderer, which starts with Touchline in Docker. Run{' '}
          <code>./scripts/up.sh</code>, or see the README to run it by hand.
        </p>
      </section>
    )
  const done = list?.jobs.filter((j) => j.status === 'done') ?? []
  return (
    <section className="graphics-files">
      <h2>Graphics files</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          make()
        }}
      >
        <fieldset>
          <legend>Graphics</legend>
          {fulls.map((cue, i) => (
            <label key={i} className="choice">
              <input
                type="checkbox"
                checked={chosen.has(i)}
                onChange={(e) => {
                  const next = new Set(chosen)
                  e.target.checked ? next.add(i) : next.delete(i)
                  setChosen(next)
                }}
              />
              {cueLabel(setup, events, cue)}
            </label>
          ))}
          <label className="choice">
            <input
              type="checkbox"
              checked={captions}
              disabled={captionCount === 0}
              onChange={(e) => setCaptions(e.target.checked)}
            />
            Captions for the chosen clips ({captionCount})
          </label>
        </fieldset>
        <div className="options">
          <label>
            Make a
            <select
              id="format"
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportRequest['format'])}
            >
              {exportFormats.map((f) => (
                <option key={f} value={f}>
                  {formats[f]}
                </option>
              ))}
            </select>
          </label>
          {format !== 'png' && (
            <label>
              Seconds on screen
              <input
                id="hold-seconds"
                type="number"
                min="1"
                max="30"
                step="any"
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
              />
            </label>
          )}
          <button disabled={cues.length === 0}>
            {cues.length === 1 ? 'Make 1 file' : `Make ${cues.length} files`}
          </button>
        </div>
      </form>
      {format !== 'png' && (
        <p>
          Videos run at {video.fps} frames per second, as set under Video sync, and move on and off
          either side of that time.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {list && list.jobs.length > 0 && (
        <ul className="files">
          {list.jobs.map((j) => (
            <li key={j.id}>
              <b>{j.label}</b>
              <span>
                {short[j.format]}
                {j.format !== 'png' && `, ${j.fps} fps`}
              </span>
              <span className={j.status === 'failed' || j.outdated ? 'warn' : ''}>
                {j.status === 'done'
                  ? j.outdated
                    ? 'Made before the latest changes'
                    : 'Ready'
                  : j.status === 'failed'
                    ? j.error
                    : j.status === 'working'
                      ? 'Being made'
                      : 'Waiting'}
              </span>
              {(j.status === 'failed' || j.outdated) && (
                <button onClick={() => void again(j)}>Make again</button>
              )}
              {j.status === 'done' && (
                <a href={`/api${base}/${j.id}/file`} download={j.file}>
                  Download
                </a>
              )}
              <button
                aria-label={`Remove ${j.label}, ${short[j.format]}`}
                onClick={() => void remove(j.id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {done.length > 1 && (
        <p>
          <a href={`/api${base}/all.zip`} download>
            Download all {done.length} ready files as a ZIP
          </a>
        </p>
      )}
    </section>
  )
}
