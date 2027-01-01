import {
  courseOf,
  deciding,
  describeField,
  markText,
  percentText,
  placeText,
  rideResult,
  roundName,
} from '@touchline/core'
import { useEffect, useRef, useState } from 'react'
import type { MatchClient, SnapshotOf } from './client.ts'
import { EditRide } from './EditRide.tsx'
import { EntryLog } from './EntryLog.tsx'
import {
  atRest,
  callIn,
  nextMovement,
  pressField,
  restoreField,
  rideNow,
  undoField,
  type FieldContext,
  type FieldEntry,
  type FieldResult,
} from './field-entry.ts'
import { keepKeysFree, typing } from './keys.ts'
import { go, href } from './router.ts'
import { newId, useNow } from './useMatch.ts'

const named = new Set(['Escape', 'Enter', 'Backspace'])

/** Logs dressage or show jumping, one pair at a time. */
export function FieldDesk({ client, match }: { client: MatchClient; match: SnapshotOf<'field'> }) {
  const { setup, state } = match
  const jumping = setup.sport === 'jumping'
  const now = useNow(client)
  const [entry, setEntry] = useState<FieldEntry>(atRest)
  const [message, setMessage] = useState('')
  const [editing, setEditing] = useState<string>()
  const lastUndo = useRef<string>(undefined)

  // Keys can arrive faster than React draws, so the current entry lives in a ref as well.
  const live = useRef(entry)
  const context = (): FieldContext => {
    const { setup, state, events } = client.snapshot() as SnapshotOf<'field'>
    return { setup, state, events, now: client.now(), newId }
  }
  const apply = (r: FieldResult) => {
    client.log(r.log)
    live.current = r.entry
    setEntry(r.entry)
    setMessage(r.message ?? '')
  }
  const key = (k: string) => apply(pressField(live.current, k, context()))
  const doUndo = () => {
    const { undone, ...r } = undoField(live.current, context())
    apply(r)
    if (undone) lastUndo.current = undone
  }
  const doRestore = (id: string | undefined) => {
    const log = id ? restoreField(context(), id) : []
    if (log.length === 0) return setMessage('Nothing to restore')
    client.log(log)
    lastUndo.current = undefined
    const fact = context().state.facts.find((f) => f.id === id)
    if (fact) setMessage(`Restored: ${describeField(setup, fact)}`)
  }

  const handler = useRef<(e: KeyboardEvent) => void>(undefined)
  handler.current = (e) => {
    if (typing(e.target) || editing) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (!e.repeat) e.shiftKey ? doRestore(lastUndo.current) : doUndo()
    } else if (!mod && !e.altKey && (e.key.length === 1 || named.has(e.key))) {
      const onButton = e.target instanceof HTMLElement && e.target.closest('button, a')
      if (onButton && (e.key === ' ' || e.key === 'Enter')) return
      e.preventDefault()
      if (!e.repeat) key(e.key)
    }
  }
  useEffect(() => {
    const listen = (e: KeyboardEvent) => handler.current!(e)
    addEventListener('keydown', listen)
    return () => removeEventListener('keydown', listen)
  }, [])

  const pad = (k: string, label: string, press = k) => (
    <button key={k} tabIndex={-1} onClick={() => key(press)}>
      <kbd>{k}</kbd>
      {label}
    </button>
  )
  const ride = rideNow(state)
  const next = state.waiting[0]
  const movement = entry.movement ?? nextMovement(ride)
  const dressage = setup.sport === 'dressage' ? setup : undefined
  const marking =
    dressage && ride && movement !== undefined ? dressage.movements[movement] : undefined
  const riding = state.current !== null
  const hint =
    entry.step === 'out'
      ? 'Why: E eliminated, F fell, R retired, W withdrawn'
      : entry.step === 'time'
        ? entry.last
          ? 'Logged. Type the official time and Enter to correct it, or carry on'
          : 'Type the official time, then Enter'
        : !riding && !(marking && entry.marks.length)
          ? state.finished
            ? marking
              ? 'Everyone has ridden. Marks can still be added'
              : 'Everyone has ridden'
            : `N when ${next!.rider} comes in${marking ? `, or add marks for ${ride!.entrant.rider}` : ''}`
          : jumping
            ? ride!.startedAt === null
              ? 'G as they cross the start line'
              : 'Type the fence, then D, R or W. F as they finish'
            : marking
              ? 'One mark for each judge, then Enter'
              : 'F after the final salute'
  return (
    <div className="desk plain" onMouseDown={keepKeysFree}>
      <Board match={match} now={now} />
      <main>
        <div
          className="entry"
          data-step={entry.step}
          style={riding ? { borderColor: setup.colour } : {}}
        >
          <div>
            {entry.typed && (
              <span className="digits" data-testid="typed">
                {entry.typed}
              </span>
            )}
            {marking && (
              <>
                <b>
                  {movement! + 1}. {marking.name}
                  {marking.times > 1 && ` ×${marking.times}`}
                </b>
                {entry.marks.map((m, i) => (
                  <span key={i} className="digits">
                    {m === null ? '–' : markText(m)}
                  </span>
                ))}
              </>
            )}
            <span className="hint">{hint}</span>
          </div>
          <p aria-live="polite">{message}</p>
        </div>
        <div className="pad">
          <section>
            <h2>Ride</h2>
            {pad('N', 'Next pair comes in')}
            {jumping && pad('G', 'Crosses the start')}
            {pad('F', jumping ? 'Crosses the finish' : 'Final salute')}
            {pad('X', 'Can’t go on')}
          </section>
          {entry.step === 'out' ? (
            <section>
              <h2>Why</h2>
              {pad('E', 'Eliminated')}
              {pad('F', 'Fell')}
              {pad('R', 'Retired')}
              {pad('W', 'Withdrawn')}
            </section>
          ) : jumping ? (
            <>
              <section>
                <h2>Fence</h2>
                {courseOf(setup, ride?.round ?? 1).fences.map((f) => (
                  <button
                    key={f}
                    tabIndex={-1}
                    aria-pressed={entry.typed === f && entry.step === 'idle'}
                    onClick={() => apply({ entry: { ...atRest, typed: f }, log: [] })}
                  >
                    {f}
                  </button>
                ))}
              </section>
              <section>
                <h2>Fault</h2>
                {pad('D', 'Knocked down')}
                {pad('R', 'Refusal')}
                {setup.sport === 'jumping' && pad('W', 'In the water')}
              </section>
            </>
          ) : (
            <section>
              <h2>Marks</h2>
              {[...'0123456789'].map((n) => pad(n, ''))}
              {pad('T', 'Ten')}
              {pad('.', 'And a half')}
              {pad('-', 'No mark')}
              {pad('Enter', 'Log marks')}
              {pad('E', 'Error of course')}
            </section>
          )}
          <section>
            <h2>Log</h2>
            {pad('H', 'Highlight')}
            <button tabIndex={-1} onClick={doUndo}>
              <kbd>Ctrl Z</kbd>Undo
            </button>
            <button tabIndex={-1} onClick={() => doRestore(lastUndo.current)}>
              <kbd>Ctrl Shift Z</kbd>Restore
            </button>
          </section>
        </div>
        {dressage && ride?.test && (
          <div className="scroll">
            <table className="stats sheet">
              <caption>
                {ride.entrant.rider}, {ride.entrant.horse}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Movement</th>
                  {dressage.judges.map((j) => (
                    <th key={j} scope="col">
                      {j}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dressage.movements.map((m, i) => {
                  const marks = ride.test!.rows[i]
                  const logged = ride.facts.findLast((f) => f.type === 'marks' && f.movement === i)
                  return (
                    <tr key={i} className={i === movement ? 'now' : ''}>
                      <th scope="row">
                        <button
                          tabIndex={-1}
                          onClick={() =>
                            logged
                              ? setEditing(logged.id)
                              : apply({ entry: { ...atRest, movement: i }, log: [] })
                          }
                        >
                          {i + 1}. {m.name}
                          {m.times > 1 && ` ×${m.times}`}
                        </button>
                      </th>
                      {dressage.judges.map((j, n) => (
                        <td key={j}>
                          {marks ? (marks[n] === null ? '–' : markText(marks[n]!)) : ''}
                        </td>
                      ))}
                    </tr>
                  )
                })}
                <tr>
                  <th scope="row">Percentage{ride.test.cost && `, less ${ride.test.cost}`}</th>
                  {ride.test.judges.map((p, j) => (
                    <td key={j}>{p === null ? '' : percentText(p)}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <Standings match={match} onCall={(n) => apply(callIn(context(), n))} />
      </main>
      <EntryLog
        match={match}
        minor={jumping ? starts : marks}
        what={jumping ? 'starts' : 'marks'}
        onOpen={setEditing}
      />
      {editing && (
        <EditRide
          match={match}
          id={editing}
          onClose={() => setEditing(undefined)}
          onLog={(d) => client.log(d)}
          onRestore={() => doRestore(editing)}
        />
      )}
    </div>
  )
}
const marks = new Set(['marks'])
const starts = new Set(['go'])

/** Everyone who has ridden, in order, then everyone still to come. */
function Standings({
  match: { setup, state },
  onCall,
}: {
  match: SnapshotOf<'field'>
  onCall: (number: number) => void
}) {
  const second = state.rides.some((r) => r.round === 2)
  return (
    <div className="scroll">
      <table className="stats standings" data-testid="standings">
        <caption>{state.finished ? 'Results' : 'Standings'}</caption>
        <thead>
          <tr>
            <th scope="col">Place</th>
            <th scope="col">Number</th>
            <th scope="col">Rider and horse</th>
            <th scope="col">{setup.sport === 'dressage' ? 'Score' : 'First round'}</th>
            {second && <th scope="col">Jump-off</th>}
          </tr>
        </thead>
        <tbody>
          {state.placings.map((p) => (
            <tr key={p.entrant.number} className={deciding(p).status === 'out' ? 'out' : ''}>
              <td>{placeText(p)}</td>
              <td>{p.entrant.number}</td>
              <th scope="row">
                {p.entrant.rider}, {p.entrant.horse}
              </th>
              <td>{rideResult(p.ride)}</td>
              {second && <td>{p.jumpOff && rideResult(p.jumpOff)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {state.waiting.length > 0 && (
        <table className="stats standings">
          <caption>Still to ride{state.round === 2 && ' in the jump-off'}</caption>
          <tbody>
            {state.waiting.map((e) => (
              <tr key={e.number}>
                <td>{e.number}</td>
                <th scope="row">
                  {e.rider}, {e.horse}
                </th>
                <td>
                  <button
                    tabIndex={-1}
                    disabled={state.current !== null}
                    aria-label={`${e.rider} comes in now`}
                    onClick={() => onCall(e.number)}
                  >
                    Comes in now
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function Board({ match, now }: { match: SnapshotOf<'field'>; now: Date }) {
  const { setup, state } = match
  const ride = rideNow(state)
  const status = match.waiting
    ? `${match.waiting} waiting to save`
    : match.connected
      ? 'All saved'
      : 'Not connected'
  const running =
    ride?.startedAt != null && ride.status === 'riding'
      ? Math.max(0, (now.getTime() - ride.startedAt) / 1000)
      : undefined
  return (
    <header className="board rally ride">
      <div className="links">
        <button onClick={() => go('/')}>All matches</button>
        <button onClick={() => go(`/match/${setup.id}/setup`)}>Edit competition</button>
        <button onClick={() => go(`/match/${setup.id}/review`)}>Review</button>
        <a href={href(`/match/${setup.id}/graphics`)} target="_blank" rel="noreferrer">
          Graphics control
        </a>
        <span role="status" className={match.waiting || !match.connected ? 'bad' : ''}>
          {status}
        </span>
      </div>
      <h1>
        {ride ? (
          <>
            {ride.entrant.number} {ride.entrant.rider} <span>{ride.entrant.horse}</span>
          </>
        ) : (
          setup.name
        )}
      </h1>
      <p data-testid="score">
        {ride && setup.sport === 'jumping' && <span>{roundName(ride.round)}</span>}
        {running !== undefined && <span className="clock">{running.toFixed(1)}</span>}
        {ride && <b>{running === undefined ? rideResult(ride) : ride.jump!.total}</b>}
      </p>
    </header>
  )
}
