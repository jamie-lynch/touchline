import {
  applyCorrections,
  describeEvent,
  eventErrors,
  parseClock,
  showClock,
  shirt,
  sportOf,
  type FactEvent,
  type MatchEvent,
  type Team,
} from '@touchline/core'
import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from './client.ts'
import type { Draft } from './entry.ts'
import { newId } from './useMatch.ts'

type Changes = Extract<MatchEvent, { type: 'amend' }>['changes']

/** Corrects or voids one entry. Changing an entry adds a correction to the log. */
export function EditEntry({
  match,
  id,
  onClose,
  onLog,
  onRestore,
}: {
  match: Snapshot
  id: string
  onClose: () => void
  onLog: (drafts: Draft[]) => void
  onRestore: () => void
}) {
  const { setup, events } = match
  const sport = sportOf(setup)
  const fact = applyCorrections(sport, events).facts.find((f) => f.id === id)
  const original = events.find((e) => e.id === id) as FactEvent
  const shown = fact ?? original
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])

  const shownTime = showClock(sport, shown.period, shown.clockMs)
  const [changes, setChanges] = useState<Changes>({})
  const [time, setTime] = useState(shownTime)
  const [error, setError] = useState('')
  const value = { ...shown, ...changes } as FactEvent
  const change = (c: Changes) => setChanges((old) => ({ ...old, ...c }))
  // Moving the start or end of play would shift everything measured from it.
  const timed = !['period', 'clock', 'clockSet', 'fullTime'].includes(shown.type)

  const save = () => {
    const clockMs = parseClock(sport, shown.period, time)
    if (clockMs === null) return setError('Use minutes and seconds, like 23:42')
    const all: Changes = { ...changes }
    if (time.trim() !== shownTime) all.clockMs = clockMs
    const { player, ...rest } = all
    const problems = eventErrors(sport, { ...shown, ...rest } as MatchEvent)
    if (problems.length) return setError(problems.join('. '))
    if (Object.keys(all).length)
      onLog([{ id: newId(), body: { type: 'amend', target: id, changes: all } }])
    onClose()
  }

  const players = (
    team: Team,
    label: string,
    now: number | undefined,
    set: (n: number) => void,
    none?: () => void,
  ) => (
    <label>
      {label}
      <select
        value={now ?? ''}
        onChange={(e) => (e.target.value ? set(Number(e.target.value)) : none?.())}
      >
        {none && <option value="">Not known</option>}
        {now !== undefined && !setup.teams[team].squad.some((p) => p.number === now) && (
          <option value={now}>{shirt(now)}, not in squad</option>
        )}
        {setup.teams[team].squad
          .toSorted((a, b) => a.number - b.number)
          .map((p) => (
            <option key={p.number} value={p.number}>
              {shirt(p.number)} {p.name}
            </option>
          ))}
      </select>
    </label>
  )

  return (
    <dialog ref={dialog} onClose={onClose} aria-label="Edit entry">
      <h2>{describeEvent(setup, shown)}</h2>
      {fact ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {'team' in value && value.team && (
            <label>
              Team
              <select
                value={value.team}
                onChange={(e) =>
                  change({
                    team: e.target.value as Team,
                    // Shirt numbers mean someone else on the other side.
                    ...('player' in value && value.player !== undefined ? { player: null } : {}),
                  })
                }
              >
                <option value="home">{setup.teams.home.name}</option>
                <option value="away">{setup.teams.away.name}</option>
              </select>
            </label>
          )}
          {value.type === 'score' && (
            <label>
              Score
              <select value={value.kind} onChange={(e) => change({ kind: e.target.value })}>
                {Object.entries(sport.scores).map(([k, s]) => (
                  <option key={k} value={k}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {value.type === 'card' && (
            <label>
              Card
              <select value={value.kind} onChange={(e) => change({ kind: e.target.value })}>
                {Object.entries(sport.cards).map(([k, c]) => (
                  <option key={k} value={k}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {value.type === 'foul' && (
            <label>
              Foul
              <select value={value.kind} onChange={(e) => change({ kind: e.target.value })}>
                {Object.entries(sport.fouls?.kinds ?? {}).map(([k, f]) => (
                  <option key={k} value={k}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {value.type === 'tally' && (
            <label>
              Stat
              <select value={value.stat} onChange={(e) => change({ stat: e.target.value })}>
                {Object.entries(sport.tallies).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(value.type === 'score' ||
            value.type === 'card' ||
            value.type === 'foul' ||
            value.type === 'shootout') &&
            players(
              value.team,
              'Player',
              value.player ?? undefined,
              (n) => change({ player: n }),
              () => change({ player: null }),
            )}
          {value.type === 'shootout' && (
            <label>
              Result
              <select
                value={value.scored ? 'scored' : 'missed'}
                onChange={(e) => change({ scored: e.target.value === 'scored' })}
              >
                <option value="scored">Scored</option>
                <option value="missed">Missed</option>
              </select>
            </label>
          )}
          {value.type === 'sub' && (
            <>
              {players(value.team, 'Going off', value.off, (off) => change({ off }))}
              {players(value.team, 'Coming on', value.on, (on) => change({ on }))}
            </>
          )}
          {value.type === 'highlight' && (
            <label>
              Note
              <input value={value.note ?? ''} onChange={(e) => change({ note: e.target.value })} />
            </label>
          )}
          {timed && (
            <label>
              Match clock
              <input id="entry-time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button className="primary">Save</button>
            <button
              type="button"
              onClick={() => {
                onLog([{ id: newId(), body: { type: 'void', target: id } }])
                onClose()
              }}
            >
              Void entry
            </button>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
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
