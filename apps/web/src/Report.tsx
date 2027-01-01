import {
  checkReport,
  fileName,
  writeReport,
  type Doubt,
  type ContestEvent,
  type SavedReport,
} from '@touchline/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isDemo } from './backend.ts'
import type { Snapshot } from './client.ts'
import { download } from './download.ts'
import { api } from './router.ts'

const doubts: Record<Doubt['kind'], string> = {
  score: 'was never the score',
  minute: 'has no entry in the log',
  figure: 'isn’t a figure in the log',
  name: 'isn’t a name in the log',
}

/** null means nobody has changed it, so it is still written from the log. */
type Report = SavedReport | null

/** Keeps the report saved as it changes. One save at a time, so an older one can't land last. */
function useReport(matchId: string) {
  const path = `/matches/${matchId}/report`
  const [report, setReport] = useState<Report>()
  const [saved, setSaved] = useState(true)
  const [error, setError] = useState('')
  const work = useRef({ latest: null as Report, changed: false, sending: false, open: true })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const save = async () => {
    const w = work.current
    clearTimeout(timer.current)
    if (w.sending) return
    w.sending = true
    while (w.changed) {
      w.changed = false
      try {
        await api(path, 'PUT', w.latest)
        setError('')
      } catch (e) {
        w.changed = true
        setError((e as Error).message)
        if (w.open) timer.current = setTimeout(save, 2000)
        break
      }
    }
    w.sending = false
    setSaved(!w.changed)
  }
  const change = (next: Report) => {
    work.current.latest = next
    work.current.changed = true
    setReport(next)
    setSaved(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(save, 500)
  }
  useEffect(() => {
    const w = work.current
    w.open = true
    const load = () =>
      api<Report>(path).then(
        (r) => {
          setError('')
          if (w.open && !w.changed) setReport(r)
        },
        (e: Error) => {
          setError(e.message)
          if (w.open) timer.current = setTimeout(load, 2000)
        },
      )
    void load()
    return () => {
      w.open = false
      clearTimeout(timer.current)
      if (w.changed) void save()
    }
  }, [path])
  return { report, change, save, saved, error }
}

/** The match report: written from the log, then edited by whoever is using it. */
export function Report({ match }: { match: Snapshot }) {
  const { setup, events } = match
  const { report, change, save, saved, error } = useReport(setup.id)
  const [before, setBefore] = useState<Report>()
  const [claude, setClaude] = useState<'missing' | 'ready' | 'writing'>('missing')
  const [problem, setProblem] = useState('')
  const [copied, setCopied] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (isDemo) return
    void api<{ available: boolean }>('/writer').then(
      ({ available }) => setClaude(available ? 'ready' : 'missing'),
      () => {},
    )
  }, [])

  const fromLog = useMemo(() => writeReport(setup, events), [setup, events])
  const text = report?.text ?? fromLog
  const last = lastSeq(events)
  const accepted = report?.accepted ?? []
  const found = useMemo(() => checkReport(setup, events, text), [setup, events, text])
  const open = found.filter((d) => !accepted.includes(d.text))

  if (!fromLog)
    return (
      <section className="report">
        <h2>Match report</h2>
        <p>The report is written from the log once something has been logged.</p>
      </section>
    )
  const edit = (part: Partial<SavedReport>) =>
    change({ text, seq: last, accepted, ...report, ...part })
  const replace = (next: Report) => {
    setBefore(report)
    setCopied(false)
    change(next)
  }
  const ask = async () => {
    setClaude('writing')
    setProblem('')
    try {
      const written = await api<{ text: string; seq: number }>(
        `/matches/${setup.id}/report/claude`,
        'POST',
        {},
      )
      replace({ ...written, accepted: [] })
    } catch (e) {
      setProblem((e as Error).message)
    }
    setClaude('ready')
  }
  const show = (what: string) => {
    const at = text.indexOf(what)
    box.current?.focus()
    if (at >= 0) box.current?.setSelectionRange(at, at + what.length)
  }

  return (
    <section className="report">
      <div className="bar">
        <h2>Match report</h2>
        <span role="status">
          {report === undefined
            ? 'Loading'
            : !saved
              ? 'Saving'
              : report
                ? 'Edited and saved'
                : 'Written from the log, and follows it'}
        </span>
      </div>
      {error && <p role="alert">{error}</p>}
      {report && report.seq < last && (
        <p className="outdated">
          <b>The log has changed since this was written.</b>
          <button onClick={() => edit({ seq: last })}>It’s still right</button>
        </p>
      )}
      <div className="columns">
        <textarea
          ref={box}
          aria-label="Match report"
          spellCheck
          value={text}
          disabled={report === undefined || claude === 'writing'}
          onChange={(e) => {
            setCopied(false)
            edit({ text: e.target.value })
          }}
          onBlur={() => void save()}
        />
        <div>
          <div className="buttons">
            <button
              className="primary"
              onClick={() =>
                navigator.clipboard.writeText(text).then(
                  () => setCopied(true),
                  () => setProblem('The browser didn’t allow copying. Download it instead.'),
                )
              }
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              onClick={() =>
                download(fileName(setup, events, 'report', 'md'), text, 'text/markdown')
              }
            >
              Download
            </button>
            {claude !== 'missing' && (
              <button disabled={claude === 'writing'} onClick={() => void ask()}>
                {claude === 'writing' ? 'Claude is writing' : 'Write with Claude'}
              </button>
            )}
            {report && (
              <button disabled={claude === 'writing'} onClick={() => replace(null)}>
                Start again from the log
              </button>
            )}
            {before !== undefined && (
              <button
                disabled={claude === 'writing'}
                onClick={() => {
                  change(before)
                  setBefore(undefined)
                }}
              >
                Undo rewrite
              </button>
            )}
          </div>
          {problem && <p role="alert">{problem}</p>}
          <h3>{open.length ? 'Check before you use it' : 'Checked against the log'}</h3>
          {open.length > 0 ? (
            <ul className="doubts">
              {open.map((d) => (
                <li key={d.text}>
                  <span>
                    <b>{d.text}</b> {doubts[d.kind]}
                  </span>
                  <button aria-label={`Find ${d.text}`} onClick={() => show(d.text)}>
                    Find
                  </button>
                  <button
                    aria-label={`${d.text} is right`}
                    onClick={() => edit({ accepted: [...accepted, d.text] })}
                  >
                    It’s right
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No unknown scores, minutes, figures or names.</p>
          )}
          <p>
            This only finds things that aren’t in the log. It can’t tell if a sentence is true, so
            read it through as well.
          </p>
          {isDemo && (
            <p>
              The full version can also ask Claude for a livelier report, using your own API key.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

const lastSeq = (events: readonly ContestEvent[]) => events.at(-1)?.seq ?? 0
