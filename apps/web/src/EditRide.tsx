import {
  courseOf,
  describeField,
  faultKinds,
  outReasons,
  secondsText,
  type FaultKind,
  type FieldBody,
  type FieldFact,
  type FieldOf,
  type OutReason,
} from '@touchline/core'
import { useEffect, useRef, useState } from 'react'
import type { Draft, SnapshotOf } from './client.ts'
import { newId } from './useMatch.ts'

type Changes = FieldOf<'amend'>['changes']
const halves = Array.from({ length: 21 }, (_, i) => i / 2)

/** Corrects or voids one entry of a ride, or adds something that was missed in it. */
export function EditRide({
  match: { setup, state, events },
  id,
  onClose,
  onLog,
  onRestore,
}: {
  match: SnapshotOf<'field'>
  id: string
  onClose: () => void
  onLog: (drafts: Draft[]) => void
  onRestore: () => void
}) {
  const fact = state.facts.find((f) => f.id === id)
  const shown = fact ?? (events.find((e) => e.id === id) as FieldFact)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  const [changes, setChanges] = useState<Changes>({})
  const [time, setTime] = useState(
    shown.type === 'finish' && shown.timeMs !== undefined ? secondsText(shown.timeMs) : '',
  )
  const [error, setError] = useState('')
  const change = (c: Changes) => setChanges((old) => ({ ...old, ...c }))
  const value = { ...shown, ...changes } as FieldFact
  const fences =
    setup.sport === 'jumping' && 'round' in shown ? courseOf(setup, shown.round).fences : []

  const log = (body: FieldBody, at?: Draft['at']) => {
    onLog([{ id: newId(), body, ...(at && { at }) }])
    onClose()
  }
  const save = () => {
    const all = { ...changes }
    if (shown.type === 'finish' && setup.sport === 'jumping') {
      const ms = /^\d{1,4}(\.\d{1,2})?$/.test(time.trim()) ? Math.round(Number(time) * 1000) : 0
      if (ms < 1000 || ms > 1_200_000) return setError('Use seconds, like 68.42')
      if (ms !== shown.timeMs) all.timeMs = ms
    }
    if (Object.keys(all).length) log({ type: 'amend', target: id, changes: all })
    else onClose()
  }
  return (
    <dialog ref={dialog} onClose={onClose} aria-label="Edit entry">
      <h2>{describeField(setup, shown)}</h2>
      {fact ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {'entrant' in value && (
            <label>
              Rider
              <select
                value={value.entrant}
                onChange={(e) => change({ entrant: Number(e.target.value) })}
              >
                {setup.entrants.map((x) => (
                  <option key={x.number} value={x.number}>
                    {x.number} {x.rider}
                  </option>
                ))}
              </select>
            </label>
          )}
          {value.type === 'fault' && (
            <>
              <label>
                Fault
                <select
                  value={value.kind}
                  onChange={(e) => change({ kind: e.target.value as FaultKind })}
                >
                  {Object.entries(faultKinds).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Fence
                <select
                  value={value.fence ?? ''}
                  onChange={(e) => change({ fence: e.target.value || null })}
                >
                  <option value="">Not known</option>
                  {fences.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          {value.type === 'finish' && setup.sport === 'jumping' && (
            <label>
              Official time, in seconds
              <input
                id="official-time"
                inputMode="decimal"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
          )}
          {value.type === 'marks' &&
            setup.sport === 'dressage' &&
            setup.judges.map((j, n) => (
              <label key={j}>
                Judge at {j}
                <select
                  value={value.marks[n] ?? ''}
                  onChange={(e) =>
                    change({
                      marks: value.marks.map((m, i) =>
                        i !== n ? m : e.target.value === '' ? null : Number(e.target.value),
                      ),
                    })
                  }
                >
                  <option value="">No mark</option>
                  {halves.map((h) => (
                    <option key={h} value={h}>
                      {h.toFixed(1)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          {value.type === 'out' && (
            <label>
              Why
              <select
                value={value.reason}
                onChange={(e) => change({ reason: e.target.value as OutReason })}
              >
                {Object.entries(outReasons).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {value.type === 'highlight' && (
            <label>
              Note
              <input value={value.note ?? ''} onChange={(e) => change({ note: e.target.value })} />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button className="primary">Save</button>
            <button type="button" onClick={() => log({ type: 'void', target: id })}>
              Void entry
            </button>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
          {shown.type !== 'highlight' && (
            <Missed
              setup={setup}
              fact={shown}
              fences={fences}
              // Nobody knows quite when it was, so its clip goes where this entry's does.
              onAdd={(body) => log(body, { time: new Date(shown.at) })}
            />
          )}
        </form>
      ) : (
        <>
          <p>This entry is voided, so it doesn’t count.</p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                onRestore()
                onClose()
              }}
            >
              Restore
            </button>
            <button onClick={onClose}>Close</button>
          </div>
        </>
      )}
    </dialog>
  )
}

function Missed({
  setup,
  fact,
  fences,
  onAdd,
}: {
  setup: SnapshotOf<'field'>['setup']
  fact: Exclude<FieldFact, { type: 'highlight' }>
  fences: string[]
  onAdd: (body: FieldBody) => void
}) {
  const [fence, setFence] = useState(fences[0] ?? '')
  const ride = { entrant: fact.entrant, round: fact.round }
  return (
    <div className="actions">
      <b>Add something missed in this ride</b>
      {setup.sport === 'jumping' ? (
        <>
          <select
            aria-label="Fence missed"
            value={fence}
            onChange={(e) => setFence(e.target.value)}
          >
            {fences.map((f) => (
              <option key={f} value={f}>
                Fence {f}
              </option>
            ))}
          </select>
          {Object.entries(faultKinds).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => onAdd({ type: 'fault', kind: k as FaultKind, fence, ...ride })}
            >
              {label}
            </button>
          ))}
        </>
      ) : (
        <button type="button" onClick={() => onAdd({ type: 'error', ...ride })}>
          Error of course
        </button>
      )}
    </div>
  )
}
