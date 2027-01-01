import {
  describeTennis,
  lengthText,
  pointNames,
  rulesOf,
  setsWon,
  standingPoints,
  type Team,
  type TennisFact,
} from '@touchline/core'
import { chanceText } from '@touchline/graphics'
import { useEffect, useRef, useState } from 'react'
import type { MatchClient, SnapshotOf } from './client.ts'
import { EditPoint } from './EditPoint.tsx'
import { EntryLog } from './EntryLog.tsx'
import { keepKeysFree, typing } from './keys.ts'
import { go, href } from './router.ts'
import {
  pressTennis,
  ready,
  restoreTennis,
  undoTennis,
  ways,
  type TennisContext,
  type TennisResult,
} from './tennis-entry.ts'
import { newId } from './useMatch.ts'

const teams = ['home', 'away'] as const

/** Logs a tennis match, one key for each point. */
export function TennisDesk({
  client,
  match,
}: {
  client: MatchClient
  match: SnapshotOf<'tennis'>
}) {
  const { setup, state } = match
  const doubles = setup.teams.home.players.length > 1
  const [entry, setEntry] = useState(ready)
  const [message, setMessage] = useState('')
  const [editing, setEditing] = useState<string>()
  const [ending, setEnding] = useState(false)
  const lastUndo = useRef<string>(undefined)

  // Keys can arrive faster than React draws, so the current entry lives in a ref as well.
  const live = useRef(entry)
  const context = (): TennisContext => {
    const { setup, state, events } = client.snapshot() as SnapshotOf<'tennis'>
    return { setup, state, events, newId }
  }
  const apply = (r: TennisResult) => {
    client.log(r.log)
    live.current = r.entry
    setEntry(r.entry)
    setMessage(r.message ?? '')
  }
  const key = (k: string) => apply(pressTennis(live.current, k, context()))
  const say = (fact: TennisFact | undefined, word: string) =>
    fact && setMessage(`${word}: ${describeTennis(setup, fact)}`)
  const doUndo = () => {
    const ctx = context()
    const { undone, ...r } = undoTennis(live.current, ctx)
    apply(r)
    if (!undone) return
    lastUndo.current = undone
    say(
      standingPoints(ctx.events).facts.find((f) => f.id === undone),
      'Undone',
    )
  }
  const doRestore = (id: string | undefined) => {
    const log = id ? restoreTennis(context(), id) : []
    if (log.length === 0) return setMessage('Nothing to restore')
    client.log(log)
    lastUndo.current = undefined
    say(
      standingPoints(context().events).facts.find((f) => f.id === id),
      'Restored',
    )
  }

  const handler = useRef<(e: KeyboardEvent) => void>(undefined)
  handler.current = (e) => {
    if (typing(e.target) || editing || ending) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (!e.repeat) e.shiftKey ? doRestore(lastUndo.current) : doUndo()
    } else if (!mod && !e.altKey && (e.key.length === 1 || e.key === 'Escape')) {
      const onButton = e.target instanceof HTMLElement && e.target.closest('button, input')
      if (onButton && e.key === ' ') return
      e.preventDefault()
      if (!e.repeat) key(e.key)
    }
  }
  useEffect(() => {
    const listen = (e: KeyboardEvent) => handler.current!(e)
    addEventListener('keydown', listen)
    return () => removeEventListener('keydown', listen)
  }, [])

  const pad = (k: string, label: string) => (
    <button key={k} tabIndex={-1} onClick={() => key(k)}>
      <kbd>{k}</kbd>
      {label}
    </button>
  )
  const server = setup.teams[state.server.team].players[state.server.player - 1]
  const hint = !state.started
    ? entry.step === 'server'
      ? `Which of them: ${setup.teams[entry.team!].players.map((p, i) => `${i + 1} for ${p}`).join(', ')}`
      : 'Who serves first: F or J'
    : state.finished
      ? 'The match is over'
      : entry.step === 'penalty'
        ? 'Who is being penalised: F or J'
        : entry.last
          ? 'Logged. Say how it was won, or go on to the next point'
          : 'Who won the point: F or J'
  return (
    <div className="desk plain" onMouseDown={keepKeysFree}>
      <Board match={match} />
      <main>
        <div
          className="entry"
          data-step={entry.step}
          style={
            state.started && !state.finished
              ? { borderColor: setup.teams[state.server.team].colour }
              : {}
          }
        >
          <div>
            {state.started && !state.finished && (
              <b>
                {server} to serve{entry.fault && ', second serve'}
              </b>
            )}
            <span className="hint">{hint}</span>
          </div>
          <p aria-live="polite">{message}</p>
        </div>
        <div className="pad">
          <section className="sides">
            {teams.map((t) => (
              <button
                key={t}
                tabIndex={-1}
                style={{ borderColor: setup.teams[t].colour }}
                onClick={() => key(t === 'home' ? 'F' : 'J')}
              >
                <kbd>{t === 'home' ? 'F' : 'J'}</kbd>
                {setup.teams[t].name}
              </button>
            ))}
          </section>
          <section>
            <h2>Serve</h2>
            {pad('A', 'Ace')}
            {pad('D', entry.fault ? 'Double fault' : 'Fault')}
            {doubles && pad('O', 'Partner serves instead')}
          </section>
          <section>
            <h2>How the point was won</h2>
            {Object.entries(ways).map(([k, w]) => pad(k, w.label))}
          </section>
          <section>
            <h2>Match</h2>
            {pad('V', 'Penalty')}
            {pad('H', 'Highlight')}
            <button tabIndex={-1} onClick={doUndo}>
              <kbd>Ctrl Z</kbd>Undo
            </button>
            <button tabIndex={-1} onClick={() => doRestore(lastUndo.current)}>
              <kbd>Ctrl Shift Z</kbd>Restore
            </button>
            {state.started && !state.finished && (
              <button tabIndex={-1} onClick={() => setEnding(true)}>
                End early
              </button>
            )}
          </section>
        </div>
        <table className="stats">
          <caption>Match stats</caption>
          <tbody>
            {state.stats.map((s) => (
              <tr key={s.id}>
                <td>{s.text?.home ?? s.values.home}</td>
                <th scope="row">{s.label}</th>
                <td>{s.text?.away ?? s.values.away}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </main>
      <EntryLog match={match} minor={none} onOpen={setEditing} />
      {editing && (
        <EditPoint
          match={match}
          id={editing}
          onClose={() => setEditing(undefined)}
          onLog={(d) => client.log(d)}
          onRestore={() => doRestore(editing)}
        />
      )}
      {ending && (
        <EndEarly
          match={match}
          onClose={() => setEnding(false)}
          onEnd={(team, reason) =>
            apply({ entry: ready, log: [{ id: newId(), body: { type: 'end', team, reason } }] })
          }
        />
      )}
    </div>
  )
}
const none = new Set<string>()

function Board({ match }: { match: SnapshotOf<'tennis'> }) {
  const { setup, state } = match
  const { score } = state
  const names = pointNames(score, rulesOf(setup))
  const won = setsWon(score.sets)
  const chance = chanceText(state)
  const status = match.waiting
    ? `${match.waiting} waiting to save`
    : match.connected
      ? 'All saved'
      : 'Not connected'
  return (
    <header className="board rally">
      <div className="links">
        <button onClick={() => go('/')}>All matches</button>
        <button onClick={() => go(`/match/${setup.id}/setup`)}>Edit players</button>
        <button onClick={() => go(`/match/${setup.id}/review`)}>Review</button>
        <a href={href(`/match/${setup.id}/graphics`)} target="_blank" rel="noreferrer">
          Graphics control
        </a>
        <span role="status" className={match.waiting || !match.connected ? 'bad' : ''}>
          {status}
        </span>
      </div>
      <table data-testid="score">
        <thead>
          <tr>
            <td />
            <th scope="col">Sets</th>
            {score.sets.map((_, i) => (
              <th key={i} scope="col">
                {i + 1}
              </th>
            ))}
            {!state.finished && (
              <>
                <th scope="col">Games</th>
                <th scope="col">Points</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => (
            <tr key={t}>
              <th scope="row" style={{ borderColor: setup.teams[t].colour }}>
                {setup.teams[t].name}
                {state.started && !state.finished && state.server.team === t && <i>Serving</i>}
              </th>
              <td>{won[t]}</td>
              {score.sets.map((s, i) => (
                <td key={i} className={s.winner === t ? 'won' : ''}>
                  {s.short ? s.tiebreak![t] : s.games[t]}
                  {s.tiebreak && !s.short && <sup>{s.tiebreak[t]}</sup>}
                </td>
              ))}
              {!state.finished && (
                <>
                  <td>{score.games[t]}</td>
                  <td className="now">{names[t]}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {chance && <b>{chance}</b>}
        {state.winner && <b>{setup.teams[state.winner].name} won</b>}
        {state.lengthMs >= 60_000 && <span>{lengthText(state.lengthMs)}</span>}
      </p>
    </header>
  )
}

function EndEarly({
  match: { setup },
  onClose,
  onEnd,
}: {
  match: SnapshotOf<'tennis'>
  onClose: () => void
  onEnd: (team: Team, reason: 'retired' | 'defaulted') => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  const [team, setTeam] = useState<Team>('home')
  const [reason, setReason] = useState<'retired' | 'defaulted'>('retired')
  return (
    <dialog ref={dialog} onClose={onClose} aria-label="End early">
      <h2>End the match early</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onEnd(team, reason)
          onClose()
        }}
      >
        <label>
          Who can’t go on
          <select value={team} onChange={(e) => setTeam(e.target.value as Team)}>
            {teams.map((t) => (
              <option key={t} value={t}>
                {setup.teams[t].name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Why
          <select value={reason} onChange={(e) => setReason(e.target.value as 'retired')}>
            <option value="retired">Retired</option>
            <option value="defaulted">Defaulted by the referee</option>
          </select>
        </label>
        <div className="actions">
          <button className="primary">End match</button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
