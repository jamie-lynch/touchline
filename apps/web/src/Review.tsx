import {
  fileName,
  formatTimecode,
  parseTimecode,
  shapeOf,
  toCsv,
  toJson,
  videoLog,
  withFps,
  type ContestFact,
  type SyncMark,
  type Video,
} from '@touchline/core'
import { useMemo, useState } from 'react'
import { AddEntry } from './AddEntry.tsx'
import { isDemo } from './backend.ts'
import type { MatchClient, Snapshot } from './client.ts'
import { download } from './download.ts'
import { EditRide } from './EditRide.tsx'
import { restoreField } from './field-entry.ts'
import { EditPoint } from './EditPoint.tsx'
import { restoreCricket } from './cricket-entry.ts'
import { EditBall } from './EditBall.tsx'
import { EditEntry } from './EditEntry.tsx'
import { ExportGraphics } from './ExportGraphics.tsx'
import { restore } from './entry.ts'
import { Report } from './Report.tsx'
import { Loading } from './Loading.tsx'
import { go } from './router.ts'
import { restoreTennis } from './tennis-entry.ts'
import { newId, useMatch } from './useMatch.ts'

export function Review({ id }: { id: string }) {
  const { client, match } = useMatch(id)
  if (!match) return <Loading />
  return <Desk client={client} match={match} />
}

function Desk({ client, match }: { client: MatchClient; match: Snapshot }) {
  const { setup, events, state, video } = match
  const shape = shapeOf(setup)
  const words = shape.words(setup)
  const [editing, setEditing] = useState<string>()
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  const rows = useMemo(() => videoLog(setup, events, video), [setup, events, video])
  const voided = useMemo(
    () => events.filter((e): e is ContestFact => state.voided.has(e.id) && isFact(e)),
    [events, state],
  )
  const clips = rows.filter((r) => r.clip?.use)
  // Every point can have a clip, so the ones that changed nothing wait to be asked for.
  const shown = all
    ? rows
    : rows.filter(
        (r) => r.clip && (match.shape === 'timed' || r.clip.use || video.clips[r.event.id]),
      )
  const setClip = (id: string, change: Video['clips'][string]) =>
    client.setVideo((v) => ({
      ...v,
      clips: { ...v.clips, [id]: { ...v.clips[id], ...change } },
    }))
  const saved = match.waiting === 0 && match.videoSaved

  const file = (what: string, extension: string) => fileName(setup, events, what, extension)

  return (
    <div className="review">
      <header>
        <h1>{shape.headline(setup, state)}</h1>
        <span role="status" className={saved && match.connected ? '' : 'bad'}>
          {!saved ? 'Waiting to save' : match.connected ? 'All saved' : 'Not connected'}
        </span>
        <button onClick={() => go(`/match/${setup.id}/operate`)}>Operate</button>
        <button onClick={() => go('/')}>All matches</button>
      </header>
      {match.refused.map((r, i) => (
        <p key={i} role="alert">
          Not saved: {r}
        </p>
      ))}

      <div className="setup">
        <SyncMarks match={match} client={client} />
        <section>
          <h2>Clip length</h2>
          <div className="options">
            <Seconds
              label="Seconds before"
              id="before"
              ms={video.beforeMs}
              min={0}
              onSet={(beforeMs) => client.setVideo((v) => ({ ...v, beforeMs }))}
            />
            <Seconds
              label="Seconds after"
              id="after"
              ms={video.afterMs}
              min={1}
              onSet={(afterMs) => client.setVideo((v) => ({ ...v, afterMs }))}
            />
          </div>
          <p>For every clip, unless you change one in the list.</p>
        </section>
        <section>
          <h2>Export</h2>
          <div className="buttons">
            <button
              className="primary"
              disabled={!video.marks.length || !clips.length}
              onClick={() => download(file('clips', 'csv'), toCsv(setup, clips), 'text/csv')}
            >
              Clip list, CSV
            </button>
            <button
              disabled={!rows.length}
              onClick={() => download(file('log', 'csv'), toCsv(setup, rows), 'text/csv')}
            >
              Full log, CSV
            </button>
            <button
              onClick={() =>
                download(file('match', 'json'), toJson(setup, events, video), 'application/json')
              }
            >
              Everything, JSON
            </button>
          </div>
          <p>
            {video.marks.length
              ? `${clips.length === 1 ? '1 clip' : `${clips.length} clips`} chosen.`
              : 'Add a sync mark to export the clip list.'}
          </p>
        </section>
      </div>

      <section>
        <div className="bar">
          <h2>Clips</h2>
          <label className="choice">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            {words.all}
          </label>
          {match.shape === 'timed' ? (
            <button
              disabled={Object.keys(match.state.periodLengths).length === 0}
              onClick={() => setAdding(true)}
            >
              Add a missed entry
            </button>
          ) : (
            <span>{words.missed}</span>
          )}
        </div>
        {rows.length === 0 ? (
          <p>Nothing has been logged for this match yet.</p>
        ) : (
          <div className="scroll">
            <table className="clips">
              <thead>
                <tr>
                  <th scope="col">Use</th>
                  <th scope="col">{match.shape === 'timed' ? 'Minute' : 'When'}</th>
                  <th scope="col">Entry</th>
                  <th scope="col">Score</th>
                  <th scope="col">Recording</th>
                  <th scope="col">In</th>
                  <th scope="col">Moment</th>
                  <th scope="col">Out</th>
                  <th scope="col">Before</th>
                  <th scope="col">After</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(
                  ({ event, clip, video: place, highlight, what, when, result, colour }) => {
                    return (
                      <tr key={event.id} className={clip?.use ? '' : 'unused'}>
                        <td>
                          {clip && (
                            <input
                              type="checkbox"
                              aria-label={`Use ${what}`}
                              checked={clip.use}
                              onChange={(e) => setClip(event.id, { use: e.target.checked })}
                            />
                          )}
                        </td>
                        <td>{when}</td>
                        <td>
                          <button className="entry-link" onClick={() => setEditing(event.id)}>
                            <i style={{ background: colour ?? 'transparent' }} />
                            {what}
                          </button>
                          {highlight !== null && event.type !== 'highlight' && (
                            <em>Highlight{highlight && `: ${highlight}`}</em>
                          )}
                          {state.warnings
                            .filter((w) => w.eventId === event.id)
                            .map((w) => (
                              <small key={w.code}>{w.message}</small>
                            ))}
                        </td>
                        <td>{result}</td>
                        <td>{place?.recording}</td>
                        <td>{place?.in}</td>
                        <td>{place?.at}</td>
                        <td>{place?.out}</td>
                        <td>
                          {clip && (
                            <Seconds
                              label={`Seconds before ${what}`}
                              bare
                              ms={clip.beforeMs}
                              min={0}
                              onSet={(beforeMs) => setClip(event.id, { beforeMs })}
                            />
                          )}
                        </td>
                        <td>
                          {clip && (
                            <Seconds
                              label={`Seconds after ${what}`}
                              bare
                              ms={clip.afterMs}
                              min={1}
                              onSet={(afterMs) => setClip(event.id, { afterMs })}
                            />
                          )}
                        </td>
                      </tr>
                    )
                  },
                )}
                {all &&
                  voided.map((event) => (
                    <tr key={event.id} className="unused void">
                      <td />
                      <td>{shape.when(setup, state, event)}</td>
                      <td colSpan={8}>
                        <button className="entry-link" onClick={() => setEditing(event.id)}>
                          <i style={{ background: colourOf(match, event) }} />
                          <s>{shape.describe(setup, event, state)}</s>
                        </button>
                        <small>Voided</small>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {isDemo ? (
        <section className="graphics-files">
          <h2>Graphics files</h2>
          <p>
            The full version also turns each graphic into a transparent still or video for the edit.
            That needs a server, so it isn’t in this demo.
          </p>
        </section>
      ) : (
        <ExportGraphics match={match} clips={clips.map((c) => c.event.id)} />
      )}
      <Report match={match} />
      {editing && match.shape === 'tennis' && (
        <EditPoint
          match={match}
          id={editing}
          onClose={() => setEditing(undefined)}
          onLog={(d) => client.log(d)}
          onRestore={() => client.log(restoreTennis({ ...match, newId }, editing))}
        />
      )}
      {editing && match.shape === 'cricket' && (
        <EditBall
          match={match}
          id={editing}
          onClose={() => setEditing(undefined)}
          onLog={(d) => client.log(d)}
          onRestore={() => client.log(restoreCricket({ ...match, newId }, editing))}
        />
      )}
      {editing && match.shape === 'field' && (
        <EditRide
          match={match}
          id={editing}
          onClose={() => setEditing(undefined)}
          onLog={(d) => client.log(d)}
          onRestore={() => client.log(restoreField({ ...match, newId }, editing))}
        />
      )}
      {editing && match.shape === 'timed' && (
        <EditEntry
          match={match}
          id={editing}
          onClose={() => setEditing(undefined)}
          onLog={(d) => client.log(d)}
          onRestore={() => client.log(restore({ ...match, newId }, editing))}
        />
      )}
      {adding && match.shape === 'timed' && (
        <AddEntry
          match={match}
          now={client.now}
          onClose={() => setAdding(false)}
          onLog={(d) => client.log(d)}
        />
      )}
    </div>
  )
}

const isFact = (e: { type: string }) => e.type !== 'amend' && e.type !== 'void'
const colourOf = ({ setup, state }: Snapshot, e: ContestFact) =>
  shapeOf(setup).colour(setup, e, state) ?? 'transparent'

function SyncMarks({ match, client }: { match: Snapshot; client: MatchClient }) {
  const { setup, events, video } = match
  const rows = useMemo(() => videoLog(setup, events, video), [setup, events, video])
  const starts = rows.filter(({ event: e }) =>
    e.type === 'period' ? e.action === 'start' : e.type === 'start' || e.type === 'enter',
  )
  const moments = [...starts, ...rows.filter((r) => r.clip)]
  const marked = new Set(video.marks.map((m) => m.eventId))
  const [chosen, setChosen] = useState<string>()
  const eventId = chosen ?? (starts.find((r) => !marked.has(r.event.id)) ?? moments[0])?.event.id
  const [timecode, setTimecode] = useState('')
  const [recording, setRecording] = useState('')
  const [error, setError] = useState('')
  const describe = (id: string) => {
    const row = moments.find((r) => r.event.id === id)
    if (!row) return 'An entry that is now voided'
    const where = starts.includes(row) ? '' : row.cells.Clock || row.result
    return [row.what, where].filter(Boolean).join(', ')
  }
  const setMarks = (change: (marks: SyncMark[]) => SyncMark[]) =>
    client.setVideo((v) => ({ ...v, marks: change(v.marks) }))

  return (
    <section>
      <h2>Video sync</h2>
      <p>
        Find one moment in the video, such as {shapeOf(setup).words(setup).sync}, and enter its
        timecode. Add another mark for each time the recording stopped.
      </p>
      {video.marks.length > 0 && (
        <ul className="marks">
          {video.marks.map((m) => (
            <li key={m.eventId}>
              <b>{m.timecode}</b>
              <span>
                {describe(m.eventId)}
                {m.recording && ` (${m.recording})`}
              </span>
              <button
                aria-label={`Remove mark at ${m.timecode}`}
                onClick={() => setMarks((all) => all.filter((x) => x.eventId !== m.eventId))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {eventId === undefined ? (
        <p>Sync marks can be added once something has been logged.</p>
      ) : (
        <form
          className="mark"
          onSubmit={(e) => {
            e.preventDefault()
            const frames = parseTimecode(timecode, video.fps)
            if (frames === null)
              return setError(
                `Use hours, minutes, seconds and frames, like 10:00:00:00. Frames go up to ${video.fps - 1}.`,
              )
            const mark = {
              eventId,
              timecode: formatTimecode(frames, video.fps),
              recording: recording.trim(),
            }
            setMarks((all) => [...all.filter((m) => m.eventId !== eventId), mark])
            setError('')
            setTimecode('')
            setRecording('')
            setChosen(undefined)
          }}
        >
          <label>
            Moment
            <select id="mark-moment" value={eventId} onChange={(e) => setChosen(e.target.value)}>
              {moments.map(({ event: { id } }) => (
                <option key={id} value={id}>
                  {describe(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Timecode
            <input
              id="mark-timecode"
              placeholder="10:00:00:00"
              autoComplete="off"
              value={timecode}
              onChange={(e) => setTimecode(e.target.value)}
            />
          </label>
          <label>
            Recording name, optional
            <input
              id="mark-recording"
              maxLength={60}
              value={recording}
              onChange={(e) => setRecording(e.target.value)}
            />
          </label>
          <label>
            Frames per second
            <select
              id="fps"
              value={video.fps}
              onChange={(e) => {
                const fps = Number(e.target.value) as Video['fps']
                client.setVideo((v) => withFps(v, fps))
              }}
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </label>
          <button>{marked.has(eventId) ? 'Replace mark' : 'Add mark'}</button>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </section>
  )
}

/** A number of seconds, saved on leaving the field. A value that makes no sense is put back. */
function Seconds({
  label,
  ms,
  min,
  onSet,
  bare,
  id,
}: {
  label: string
  ms: number
  min: number
  onSet: (ms: number) => void
  bare?: boolean
  id?: string
}) {
  const [text, setText] = useState<string>()
  const commit = () => {
    const n = Math.round(Number(text) * 1000)
    if (text?.trim() && n >= min * 1000 && n <= 600_000 && n !== ms) onSet(n)
    setText(undefined)
  }
  const input = (
    <input
      id={id}
      type="number"
      min={min}
      max={600}
      step="any"
      aria-label={bare ? label : undefined}
      value={text ?? ms / 1000}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') setText(undefined)
      }}
    />
  )
  return bare ? (
    input
  ) : (
    <label>
      {label}
      {input}
    </label>
  )
}
