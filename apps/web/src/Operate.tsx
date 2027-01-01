import {
  activeSuspensions,
  DOUBLE_ZERO,
  applyCorrections,
  describeEvent,
  formatClock,
  formatMinute,
  playedMs,
  playerCount,
  possessionShare,
  parseClock,
  readClock,
  resultText,
  showClock,
  cardRows,
  shirt,
  parseShirt,
  sportOf,
  type FactEvent,
  type Team,
} from '@touchline/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MatchClient, Snapshot } from './client.ts'
import { EditEntry } from './EditEntry.tsx'
import {
  idle,
  periodSteps,
  pick,
  press,
  restore,
  undo,
  type Context,
  type Entry,
  type Result,
} from './entry.ts'
import { keepKeysFree, typing } from './keys.ts'
import { go, href } from './router.ts'
import { newId, useMatch, useNow } from './useMatch.ts'

export function Operate({ id }: { id: string }) {
  const { client, match } = useMatch(id)
  if (!match)
    return (
      <main className="page">
        <h1>Loading match</h1>
        <p>
          If this takes more than a moment, check that the server is running and the link is right.
        </p>
        <button onClick={() => go('/')}>All matches</button>
      </main>
    )
  return <Desk client={client} match={match} />
}

function Desk({ client, match }: { client: MatchClient; match: Snapshot }) {
  const { setup, state, events } = match
  const sport = sportOf(setup)
  const [entry, setEntry] = useState<Entry>(idle)
  const [message, setMessage] = useState('')
  const [editing, setEditing] = useState<string>()
  const lastUndo = useRef<string>(undefined)

  // Keys can arrive faster than React draws, so the current entry lives in a ref as well.
  const live = useRef(entry)
  const context = (): Context => {
    const now = client.snapshot()!
    return { setup: now.setup, state: now.state, events: now.events, newId }
  }
  const apply = (r: Result) => {
    client.log(r.log)
    live.current = r.entry
    setEntry(r.entry)
    setMessage(r.message ?? '')
  }
  const key = (k: string) => apply(press(live.current, k, context()))
  const say = (fact: FactEvent | undefined, word: string) =>
    fact && setMessage(`${word}: ${describeEvent(setup, fact)}`)
  const doUndo = () => {
    const ctx = context()
    const { undone, ...r } = undo(ctx)
    apply(r)
    if (undone) {
      lastUndo.current = undone
      say(
        applyCorrections(sport, ctx.events).facts.find((f) => f.id === undone),
        'Undone',
      )
    }
  }
  const doRestore = (id: string | undefined) => {
    const ctx = context()
    const log = id ? restore(ctx, id) : []
    if (log.length === 0) return setMessage('Nothing to restore')
    client.log(log)
    lastUndo.current = undefined
    say(
      applyCorrections(sport, client.snapshot()!.events).facts.find((f) => f.id === id),
      'Restored',
    )
  }
  const steps = periodSteps({ setup, state })
  const step = (i: number) => {
    const s = periodSteps(context())[i]
    if (!s) return
    client.log([{ id: newId(), body: s.body, at: s.at }])
    apply({ entry: idle, log: [] })
  }

  const handler = useRef<(e: KeyboardEvent) => void>(undefined)
  handler.current = (e) => {
    if (typing(e.target) || editing) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (!e.repeat) e.shiftKey ? doRestore(lastUndo.current) : doUndo()
    } else if (mod && e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) step(0)
    } else if (!mod && !e.altKey) {
      // A button or checkbox reached with Tab still works the normal way.
      const onButton = e.target instanceof HTMLElement && e.target.closest('button, input')
      if (onButton && (e.key === 'Enter' || e.key === ' ')) return
      if (e.key.length > 1 && !['Enter', 'Escape', 'Backspace'].includes(e.key)) return
      e.preventDefault()
      if (!e.repeat) key(e.key)
    }
  }
  useEffect(() => {
    const listen = (e: KeyboardEvent) => handler.current!(e)
    addEventListener('keydown', listen)
    return () => removeEventListener('keydown', listen)
  }, [])

  const share = possessionShare(
    state,
    state.clock.running ? readClock(state.clock, client.now()) : undefined,
  )
  const shootout = sport.periods.find((p) => p.id === state.clock.period)?.shootout
  const pad = (k: string, label: string) => (
    <button key={k} tabIndex={-1} onClick={() => key(k)}>
      <kbd>{k === ' ' ? 'Space' : k}</kbd>
      {label}
    </button>
  )
  return (
    <div className="desk" onMouseDown={keepKeysFree}>
      <Scoreboard match={match} client={client}>
        {steps.map((s, i) => (
          <button key={s.label} className={i === 0 ? 'primary' : ''} onClick={() => step(i)}>
            {s.label}
            {i === 0 && <kbd>Ctrl Enter</kbd>}
          </button>
        ))}
        {state.finished && <b>Full time</b>}
      </Scoreboard>

      <Lineup
        client={client}
        team="home"
        match={match}
        entry={entry}
        onPick={(t, n) => apply(pick(live.current, t, n, context()))}
      />
      <main>
        <EntryLine entry={entry} match={match} message={message} />
        <div className="pad">
          <section className="sides">
            {(['home', 'away'] as const).map((t) => (
              <button
                key={t}
                tabIndex={-1}
                aria-pressed={'team' in entry && entry.team === t}
                style={{ borderColor: setup.teams[t].colour }}
                onClick={() => key(t === 'home' ? 'F' : 'J')}
              >
                <kbd>{t === 'home' ? 'F' : 'J'}</kbd>
                {setup.teams[t].name}
              </button>
            ))}
          </section>
          {shootout && sport.shootoutKeys ? (
            <section>
              <h2>Shoot-out</h2>
              {pad(sport.shootoutKeys.scored, 'Scored')}
              {pad(sport.shootoutKeys.missed, 'Missed')}
            </section>
          ) : (
            <>
              <section>
                <h2>Scores</h2>
                {Object.values(sport.scores).map((s) => pad(s.key, s.label))}
              </section>
              <section>
                <h2>Team stats</h2>
                {Object.values(sport.tallies).map((t) => pad(t.key, t.label))}
              </section>
            </>
          )}
          <section>
            <h2>Players</h2>
            {pad(sport.subKey, sport.subName)}
            {Object.values(sport.fouls?.kinds ?? {}).map((f) => pad(f.key, f.label))}
            {Object.values(sport.cards).map((c) => pad(c.key, c.label))}
          </section>
          <section>
            <h2>Match</h2>
            {!shootout && (
              <>
                {pad(' ', 'Switch possession')}
                {pad(',', 'Dead ball')}
                {pad('.', state.clock.running ? 'Stop clock' : 'Start clock')}
              </>
            )}
            {pad('H', 'Highlight')}
            <button tabIndex={-1} onClick={doUndo}>
              <kbd>Ctrl Z</kbd>Undo
            </button>
            <button tabIndex={-1} onClick={() => doRestore(lastUndo.current)}>
              <kbd>Ctrl Shift Z</kbd>Restore
            </button>
          </section>
        </div>
        <table className="stats">
          <caption>Match stats</caption>
          <tbody>
            {[
              {
                id: 'possession',
                label: 'Possession',
                values: share && { home: `${share.home}%`, away: `${share.away}%` },
              },
              ...state.stats,
              ...cardRows(sport, state),
            ].map((s) => (
              <tr key={s.id}>
                <td>{s.values ? `${s.values.home}${'unit' in s ? s.unit : ''}` : '–'}</td>
                <th scope="row">{s.label}</th>
                <td>{s.values ? `${s.values.away}${'unit' in s ? s.unit : ''}` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </main>
      <Lineup
        client={client}
        team="away"
        match={match}
        entry={entry}
        onPick={(t, n) => apply(pick(live.current, t, n, context()))}
      />
      <Log match={match} onOpen={setEditing} />
      {editing && (
        <EditEntry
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

function Scoreboard({
  match,
  client,
  children,
}: {
  match: Snapshot
  client: MatchClient
  children: React.ReactNode
}) {
  const { setup, state } = match
  const sport = sportOf(setup)
  const now = useNow(client)
  const reading = readClock(state.clock, now)
  const period = sport.periods.find((p) => p.id === state.clock.period)
  const played = playedMs(sport, state, state.clock.period, reading)
  const [fixing, setFixing] = useState<string>()
  const [error, setError] = useState('')

  const setClock = () => {
    const toMs = parseClock(sport, state.clock.period, fixing!)
    if (toMs === null) return setError('Use minutes and seconds, like 23:42')
    if (period && toMs < period.startMs)
      return setError(`${period.label} starts at ${showClock(sport, period.id, period.startMs)}`)
    client.log([{ id: newId(), body: { type: 'clockSet', toMs } }])
    setFixing(undefined)
  }
  const side = (t: Team) => {
    const bins = activeSuspensions(state, played).filter((s) => s.team === t && s.untilPlayedMs)
    const count = playerCount(sport, state, t, played)
    return (
      <div className={`side ${t}`} style={{ borderColor: setup.teams[t].colour }}>
        <h1>{setup.teams[t].name}</h1>
        <p>
          {state.possession.team === t && <span className="ball">Has the ball</span>}
          {count < sport.playersPerSide && <b>{count} players</b>}
          {state.fouls && !state.finished && (
            <span>
              Team fouls {state.fouls[t].team}
              {state.fouls[t].team >= sport.fouls!.teamLimit && ', bonus against'}
            </span>
          )}
          {bins.map((s) => (
            <span key={s.eventId}>
              {s.player === undefined ? 'A player' : `No. ${shirt(s.player)}`} back in{' '}
              {formatClock(s.untilPlayedMs! - played + 999)}
            </span>
          ))}
        </p>
      </div>
    )
  }
  const status = match.waiting
    ? `${match.waiting} waiting to save`
    : match.connected
      ? 'All saved'
      : 'Not connected'
  return (
    <header className="board">
      <div className="links">
        <button onClick={() => go('/')}>All matches</button>
        <button onClick={() => go(`/match/${setup.id}/setup`)}>Edit teams</button>
        <button onClick={() => go(`/match/${setup.id}/review`)}>Review</button>
        <a href={href(`/match/${setup.id}/graphics`)} target="_blank" rel="noreferrer">
          Graphics control
        </a>
        <span role="status" className={match.waiting || !match.connected ? 'bad' : ''}>
          {status}
        </span>
      </div>
      {side('home')}
      <div className="score" data-testid="score">
        {resultText(sport, state)}
        {state.shootout && (
          <small>
            {sport.periods.find((p) => p.shootout)!.short} {state.shootout.home.scored}–
            {state.shootout.away.scored}
          </small>
        )}
      </div>
      {side('away')}
      <div className="time">
        <div className={state.clock.running ? 'clock' : 'clock stopped'} data-testid="clock">
          {showClock(sport, state.clock.period, reading)}
        </div>
        <div>
          <span>{period?.label ?? 'Not started'}</span>
          <span>
            {state.finished
              ? ''
              : state.clock.running
                ? formatMinute(sport, state.clock.period, reading)
                : state.clock.open && !period?.shootout
                  ? 'Clock stopped'
                  : ''}
          </span>
        </div>
        {state.clock.open && !period?.shootout && fixing === undefined && (
          <button
            onClick={() => (setError(''), setFixing(showClock(sport, state.clock.period, reading)))}
          >
            Fix clock
          </button>
        )}
        {fixing !== undefined && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setClock()
            }}
          >
            <input
              id="fix-clock"
              aria-label="Correct clock reading"
              autoFocus
              value={fixing}
              onChange={(e) => setFixing(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setFixing(undefined)}
            />
            <button>Set</button>
            <button type="button" onClick={() => setFixing(undefined)}>
              Cancel
            </button>
            {error && <span role="alert">{error}</span>}
          </form>
        )}
      </div>
      <div className="steps">{children}</div>
    </header>
  )
}

function EntryLine({ entry, match, message }: { entry: Entry; match: Snapshot; message: string }) {
  const { setup } = match
  const team = 'team' in entry ? setup.teams[entry.team] : undefined
  const digits = 'digits' in entry ? entry.digits : ''
  const named = digits && team?.squad.find((p) => p.number === parseShirt(digits))?.name
  const hint = {
    idle: 'Choose a team: F or J',
    team: 'Now the action',
    player: 'Logged. Shirt number, then Enter',
    sub:
      entry.step === 'sub' && entry.off !== undefined
        ? 'Number coming on, then Enter'
        : 'Number going off, then Enter',
  }[entry.step]
  return (
    <div className="entry" data-step={entry.step} style={team && { borderColor: team.colour }}>
      <div>
        {team && <b>{team.shortName}</b>}
        {entry.step === 'player' && <b>{entry.label}</b>}
        {entry.step === 'sub' && <b>Sub{entry.off !== undefined && `: ${shirt(entry.off)} off`}</b>}
        {'digits' in entry && <b className="digits">{digits || '_'}</b>}
        {named && <span>{named}</span>}
        <span className="hint">{hint}</span>
      </div>
      <p aria-live="polite">{message}</p>
    </div>
  )
}

function Lineup({
  client,
  team,
  match,
  entry,
  onPick,
}: {
  client: MatchClient
  team: Team
  match: Snapshot
  entry: Entry
  onPick: (team: Team, player: number) => void
}) {
  const { setup, state } = match
  const sport = sportOf(setup)
  const { squad, name, colour } = setup.teams[team]
  const now = useNow(client)
  const played = playedMs(sport, state, state.clock.period, readClock(state.clock, now))
  const off = activeSuspensions(state, played).filter((s) => s.team === team)
  const fouls = state.fouls?.[team]
  const active = (entry.step === 'player' || entry.step === 'sub') && entry.team === team
  const row = (n: number) => {
    const s = off.find((x) => x.player === n)
    return (
      <li key={n}>
        <button tabIndex={-1} disabled={!active} onClick={() => onPick(team, n)}>
          <b>{shirt(n)}</b>
          {squad.find((p) => p.number === n)?.name ?? 'Unknown'}
          {fouls && (fouls.players[n] ?? 0) > 0 && (
            <em>{fouls.out.includes(n) ? 'out on fouls' : counted(fouls.players[n]!)}</em>
          )}
          {s && <em>{s.untilPlayedMs === null ? 'sent off' : 'suspended'}</em>}
        </button>
      </li>
    )
  }
  // 00 comes first, though it is kept as a high number.
  const on = [...state.onPitch[team]].sort((a, b) => (a % DOUBLE_ZERO) - (b % DOUBLE_ZERO))
  const bench = squad.filter((p) => !on.includes(p.number))
  return (
    <aside
      className={`lineup ${team} ${active ? 'active' : ''}`}
      style={{ borderColor: colour }}
      aria-label={`${name} players`}
    >
      <h2>On the {sport.area ?? 'pitch'}</h2>
      <ul>{on.map(row)}</ul>
      {bench.length > 0 && (
        <>
          <h2>Off the {sport.area ?? 'pitch'}</h2>
          <ul>{bench.map((p) => row(p.number))}</ul>
        </>
      )}
    </aside>
  )
}

const counted = (n: number) => `${n} ${n === 1 ? 'foul' : 'fouls'}`

const minor = new Set(['tally', 'possession', 'clock'])

function Log({ match, onOpen }: { match: Snapshot; onOpen: (id: string) => void }) {
  const { setup, events, state } = match
  const sport = sportOf(setup)
  const [all, setAll] = useState(false)
  const rows = useMemo(() => {
    const { facts } = applyCorrections(sport, events)
    const current = new Map(facts.map((f) => [f.id, f]))
    return events
      .filter((e): e is FactEvent => e.type !== 'amend' && e.type !== 'void')
      .map((e) => ({
        fact: current.get(e.id) ?? e,
        voided: !current.has(e.id),
      }))
      .reverse()
  }, [events, sport])
  return (
    <section className="log" aria-label="Match log">
      <header>
        <h2>Log</h2>
        <label className="choice">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Show stats and clock
        </label>
      </header>
      {match.refused.map((r, i) => (
        <p key={i} role="alert">
          Not saved: {r}
        </p>
      ))}
      <ol>
        {rows
          .filter((r) => all || !minor.has(r.fact.type))
          .map(({ fact, voided }) => (
            <li key={fact.id} className={voided ? 'void' : ''}>
              <button onClick={() => onOpen(fact.id)}>
                <span>{fact.period ? formatMinute(sport, fact.period, fact.clockMs) : ''}</span>
                <i
                  style={{
                    background:
                      'team' in fact && fact.team ? setup.teams[fact.team].colour : 'transparent',
                  }}
                />
                <span>{describeEvent(setup, fact)}</span>
                {state.warnings
                  .filter((w) => w.eventId === fact.id)
                  .map((w) => (
                    <em key={w.code}>{w.message}</em>
                  ))}
              </button>
            </li>
          ))}
      </ol>
      {rows.length === 0 && <p>Entries appear here. Select one to edit or void it.</p>}
    </section>
  )
}
