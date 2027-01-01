import {
  describeTennis,
  penalties,
  pointWays,
  standingPoints,
  type Penalty,
  type PointWay,
  type Team,
  type TennisFact,
  type TennisOf,
} from '@touchline/core'
import { useEffect, useRef, useState } from 'react'
import type { Draft, SnapshotOf } from './client.ts'
import { newId } from './useMatch.ts'

type Changes = TennisOf<'amend'>['changes']

/** Corrects or voids one entry of a tennis match, or adds a point that was missed after it. */
export function EditPoint({
  match,
  id,
  onClose,
  onLog,
  onRestore,
}: {
  match: SnapshotOf<'tennis'>
  id: string
  onClose: () => void
  onLog: (drafts: Draft[]) => void
  onRestore: () => void
}) {
  const { setup, events } = match
  const { facts } = standingPoints(events)
  const fact = facts.find((f) => f.id === id)
  const shown = fact ?? (events.find((e) => e.id === id) as TennisFact)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  const [changes, setChanges] = useState<Changes>({})
  const change = (c: Changes) => setChanges((old) => ({ ...old, ...c }))
  const value = { ...shown, ...changes } as TennisFact

  const log = (body: Draft['body'], at?: Draft['at']) => {
    onLog([{ id: newId(), body, ...(at && { at }) }])
    onClose()
  }
  const insert = (team: Team) => {
    // Nobody knows when it was played, so its clip goes half-way to the next point.
    const from = Date.parse(shown.at)
    const next = facts[facts.findIndex((f) => f.id === id) + 1]
    const to = next ? Date.parse(next.at) : from
    const time = new Date(from + Math.max(0, to - from) / 2)
    log({ type: 'point', team, after: id }, { time })
  }
  const team = (label: string) =>
    'team' in value && (
      <label>
        {label}
        <select value={value.team} onChange={(e) => change({ team: e.target.value as Team })}>
          <option value="home">{setup.teams.home.name}</option>
          <option value="away">{setup.teams.away.name}</option>
        </select>
      </label>
    )
  return (
    <dialog ref={dialog} onClose={onClose} aria-label="Edit entry">
      <h2>{describeTennis(setup, shown)}</h2>
      {fact ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (Object.keys(changes).length) log({ type: 'amend', target: id, changes })
            else onClose()
          }}
        >
          {team(value.type === 'point' ? 'Won by' : 'Side')}
          {value.type === 'point' && (
            <>
              <label>
                How
                <select
                  value={value.how ?? ''}
                  onChange={(e) => change({ how: (e.target.value || null) as PointWay | null })}
                >
                  <option value="">Not known</option>
                  {Object.entries(pointWays).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="choice">
                <input
                  type="checkbox"
                  checked={value.serve === 2}
                  onChange={(e) => change({ serve: e.target.checked ? 2 : null })}
                />
                The first serve was a fault
              </label>
            </>
          )}
          {value.type === 'penalty' && (
            <label>
              Penalty
              <select
                value={value.kind}
                onChange={(e) => change({ kind: e.target.value as Penalty })}
              >
                {Object.entries(penalties).map(([k, label]) => (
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
          {value.type === 'point' && (
            <p>Every later game and set is worked out again from the points.</p>
          )}
          <div className="actions">
            <button className="primary">Save</button>
            <button type="button" onClick={() => log({ type: 'void', target: id })}>
              Void entry
            </button>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
          {(value.type === 'point' || value.type === 'start') && (
            <div className="actions">
              <b>Add a missed point after this, won by</b>
              {(['home', 'away'] as const).map((t) => (
                <button key={t} type="button" onClick={() => insert(t)}>
                  {setup.teams[t].name}
                </button>
              ))}
            </div>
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
