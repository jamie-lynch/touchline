import {
  parseClock,
  showClock,
  readClock,
  realTimeAt,
  shirt,
  sportOf,
  type EventBody,
  type Team,
} from '@touchline/core'
import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from './client.ts'
import type { Draft } from './entry.ts'
import { newId } from './useMatch.ts'

/** Logs something that was missed at the time, in its proper place in the match. */
export function AddEntry({
  match,
  now,
  onClose,
  onLog,
}: {
  match: Snapshot
  now: () => Date
  onClose: () => void
  onLog: (drafts: Draft[]) => void
}) {
  const { setup, state, events } = match
  const sport = sportOf(setup)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])

  // Shoot-out kicks have no clock to place them by, so they are only logged live.
  const periods = sport.periods.filter((p) => !p.shootout && p.id in state.periodLengths)
  const [period, setPeriod] = useState(periods[0]!)
  const [what, setWhat] = useState(`score:${Object.keys(sport.scores)[0]}`)
  const [team, setTeam] = useState<Team>('home')
  const [player, setPlayer] = useState('')
  const [on, setOn] = useState('')
  const [note, setNote] = useState('')
  const [time, setTime] = useState('')
  const [error, setError] = useState('')

  const [type, kind] = what.split(':') as [string, string]
  const teamOnly =
    type === 'tally' || (type === 'score' && sport.scores[kind]?.teamAward) || kind === 'bench'

  const save = () => {
    const clockMs = parseClock(sport, period.id, time)
    if (clockMs === null)
      return setError('Enter the match clock in minutes and seconds, like 23:42')
    const end =
      period.id === state.clock.period && state.clock.running
        ? readClock(state.clock, now())
        : period.startMs + state.periodLengths[period.id]!
    // Anything outside would stretch the period, and move every sin bin after it.
    if (clockMs < period.startMs || clockMs > end)
      return setError(
        `${period.label} ran from ${showClock(sport, period.id, period.startMs)} to ${showClock(sport, period.id, end)}`,
      )
    if (type === 'sub' && (!player || !on)) return setError('Choose both players')
    if (type === 'sub' && player === on) return setError('A player can’t replace themselves')
    const who = player && !teamOnly ? { player: Number(player) } : {}
    const body = (
      {
        score: { type, kind, team, ...who },
        card: { type, kind, team, ...who },
        foul: { type, kind, team, ...who },
        sub: { type, team, off: Number(player), on: Number(on) },
        tally: { type, stat: kind, team },
        highlight: { type, ...(note.trim() && { note: note.trim() }) },
      } as Record<string, unknown>
    )[type] as EventBody
    onLog([
      {
        id: newId(),
        body,
        at: {
          period: period.id,
          clockMs,
          time: realTimeAt(setup, events, period.id, clockMs) ?? now(),
        },
      },
    ])
    onClose()
  }

  const players = (
    id: string,
    label: string,
    value: string,
    set: (v: string) => void,
    none: string,
  ) => (
    <label>
      {label}
      <select id={id} value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{none}</option>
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
    <dialog ref={dialog} onClose={onClose} aria-label="Add a missed entry">
      <h2>Add a missed entry</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label>
          What happened
          <select id="add-what" value={what} onChange={(e) => setWhat(e.target.value)}>
            <optgroup label="Scores">
              {Object.entries(sport.scores).map(([k, s]) => (
                <option key={k} value={`score:${k}`}>
                  {s.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Players">
              <option value="sub:">{sport.subName}</option>
              {Object.entries(sport.cards).map(([k, c]) => (
                <option key={k} value={`card:${k}`}>
                  {c.label}
                </option>
              ))}
              {Object.entries(sport.fouls?.kinds ?? {}).map(([k, f]) => (
                <option key={k} value={`foul:${k}`}>
                  {f.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Team stats">
              {Object.entries(sport.tallies).map(([k, t]) => (
                <option key={k} value={`tally:${k}`}>
                  {t.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Video">
              <option value="highlight:">Highlight</option>
            </optgroup>
          </select>
        </label>
        {type !== 'highlight' && (
          <label>
            Team
            <select
              id="add-team"
              value={team}
              onChange={(e) => {
                setTeam(e.target.value as Team)
                setPlayer('')
                setOn('')
              }}
            >
              <option value="home">{setup.teams.home.name}</option>
              <option value="away">{setup.teams.away.name}</option>
            </select>
          </label>
        )}
        {type === 'sub' ? (
          <>
            {players('add-off', 'Going off', player, setPlayer, 'Choose a player')}
            {players('add-on', 'Coming on', on, setOn, 'Choose a player')}
          </>
        ) : (
          type !== 'highlight' &&
          !teamOnly &&
          players('add-player', 'Player', player, setPlayer, 'Not known')
        )}
        {type === 'highlight' && (
          <label>
            Note, optional
            <input id="add-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        )}
        {periods.length > 1 && (
          <label>
            Period
            <select
              id="add-period"
              value={period.id}
              onChange={(e) => setPeriod(periods.find((p) => p.id === e.target.value)!)}
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Match clock
          <input
            id="add-time"
            placeholder={showClock(sport, period.id, period.startMs + 9 * 60_000 + 42_000)}
            autoComplete="off"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="primary">Add entry</button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
