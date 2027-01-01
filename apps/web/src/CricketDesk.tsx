import {
  batterText,
  bowlerText,
  chaseText,
  cricketHeadline,
  cricketer,
  describeCricket,
  inningsText,
  leaving,
  opponent,
  overCount,
  oversText,
  outText,
  rateText,
  shirt,
  standingBalls,
  type CricketBody,
  type Leaving,
} from '@touchline/core'
import { useEffect, useRef, useState } from 'react'
import type { MatchClient, SnapshotOf } from './client.ts'
import {
  asking,
  hows,
  pressCricket,
  ready,
  restoreCricket,
  undoCricket,
  type CricketContext,
  type CricketResult,
} from './cricket-entry.ts'
import { EditBall } from './EditBall.tsx'
import { EntryLog } from './EntryLog.tsx'
import { keepKeysFree, typing } from './keys.ts'
import { go, href } from './router.ts'
import { newId } from './useMatch.ts'

const teams = ['home', 'away'] as const

/** Logs a cricket match, a key or two for each ball. */
export function CricketDesk({
  client,
  match,
}: {
  client: MatchClient
  match: SnapshotOf<'cricket'>
}) {
  const { setup, state } = match
  const [entry, setEntry] = useState(ready)
  const [message, setMessage] = useState('')
  const [editing, setEditing] = useState<string>()
  const [changing, setChanging] = useState(false)
  const lastUndo = useRef<string>(undefined)

  // Keys can arrive faster than React draws, so the current entry lives in a ref as well.
  const live = useRef(entry)
  const context = (): CricketContext => {
    const { setup, state, events } = client.snapshot() as SnapshotOf<'cricket'>
    return { setup, state, events, newId }
  }
  const apply = (r: CricketResult) => {
    client.log(r.log)
    live.current = r.entry
    setEntry(r.entry)
    setMessage(r.message ?? '')
    const id = r.log[0]?.id
    if (id && r.log[0]!.body.type === 'ball') say(context(), id, '')
  }
  const key = (k: string) => apply(pressCricket(live.current, k, context()))
  const type = (n: number) => {
    for (const k of shirt(n)) key(k)
    key('Enter')
  }
  /** ctx is from a moment when the entry stood, or nobody in it could be named. */
  const say = (ctx: CricketContext, id: string | undefined, word: string) => {
    const fact = standingBalls(ctx.events).facts.find((f) => f.id === id)
    if (!fact) return
    const { over } = ctx.state.byId.get(fact.id) ?? {}
    setMessage(`${word || over}: ${describeCricket(setup, fact, ctx.state)}`)
  }
  const doUndo = () => {
    const ctx = context()
    const { undone, ...r } = undoCricket(live.current, ctx)
    apply(r)
    if (!undone) return
    lastUndo.current = undone
    say(ctx, undone, 'Undone')
  }
  const doRestore = (id: string | undefined) => {
    const log = id ? restoreCricket(context(), id) : []
    if (log.length === 0) return setMessage('Nothing to restore')
    client.log(log)
    lastUndo.current = undefined
    say(context(), id, 'Restored')
  }

  const handler = useRef<(e: KeyboardEvent) => void>(undefined)
  handler.current = (e) => {
    if (typing(e.target) || editing || changing) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (!e.repeat) e.shiftKey ? doRestore(lastUndo.current) : doUndo()
    } else if (
      !mod &&
      !e.altKey &&
      (e.key.length === 1 || ['Escape', 'Enter', 'Backspace'].includes(e.key))
    ) {
      const onButton = e.target instanceof HTMLElement && e.target.closest('button, input')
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

  const pad = (k: string, label: string, on = false) => (
    <button key={k} tabIndex={-1} aria-pressed={on || undefined} onClick={() => key(k)}>
      <kbd>{k}</kbd>
      {label}
    </button>
  )
  const i = state.current
  const bat = (n: number | null) => (n === null ? 'Nobody' : cricketer(setup, i!.team, n))
  const step = asking(entry, state)
  const said = [
    entry.delivery && { wide: 'Wide', noBall: 'No-ball' }[entry.delivery],
    entry.off && { bye: 'Byes', legBye: 'Leg byes' }[entry.off],
    entry.run && 'All run',
    entry.wicket && Object.values(hows).find((h) => h.how === entry.wicket!.how)!.label,
  ].filter(Boolean)
  const hint = state.finished
    ? 'The match is over'
    : {
        innings: state.next
          ? `${i!.super || state.innings.length > 1 ? 'Level, so there’s a Super Over. ' : ''}${setup.teams[state.next].name} bat next: ${state.next === 'home' ? 'F' : 'J'}`
          : 'Who bats first: F or J',
        batter: `${i && i.batters.length === 0 ? 'Who faces the first ball' : 'Who comes in'}: number, then Enter`,
        bowler: 'Who bowls: number, then Enter',
        ball: entry.off
          ? 'How many'
          : said.length
            ? 'Runs as well, or Enter for none'
            : 'Runs, from 0 to 6',
        how: 'How were they out',
        who: `Who is out: 1 for ${bat(i?.ends[0] ?? null)}, 2 for ${bat(i?.ends[1] ?? null)}`,
        ran: 'Runs completed before it',
        fielder: 'Who by: number and Enter, or just Enter',
        penalty: 'Who gets 5 runs: F or J',
      }[step]
  const striker = i && !i.closed && i.ends[0] !== null ? bat(i.ends[0]) : ''
  const choices = i && choose(match, step)
  return (
    <div className="desk plain" onMouseDown={keepKeysFree}>
      <Board match={match} />
      <main>
        <div
          className="entry"
          data-step={step}
          style={i && !i.closed ? { borderColor: setup.teams[i.team].colour } : {}}
        >
          <div>
            {step === 'ball' && !state.finished && <b>{striker} facing</b>}
            {said.map((s) => (
              <b key={String(s)}>{s}</b>
            ))}
            {entry.digits && <span className="digits">{entry.digits}</span>}
            <span className="hint">{hint}</span>
          </div>
          <p aria-live="polite">{message}</p>
        </div>
        <div className="pad">
          {(step === 'innings' || step === 'penalty') &&
            !(state.finished && step !== 'penalty') && (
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
            )}
          {choices && !state.finished && (
            <section aria-label="Players">
              {choices.map((c) => (
                <button key={c.number} tabIndex={-1} onClick={() => type(c.number)}>
                  <kbd>{shirt(c.number)}</kbd>
                  {c.name}
                  {c.note && <small>{c.note}</small>}
                </button>
              ))}
              {step === 'fielder' && pad('Enter', 'Nobody, or not known')}
            </section>
          )}
          {step === 'how' && (
            <section>{Object.entries(hows).map(([k, h]) => pad(k, h.label))}</section>
          )}
          {step === 'who' && (
            <section>
              {pad('1', bat(i!.ends[0]))}
              {pad('2', bat(i!.ends[1]))}
            </section>
          )}
          {(step === 'ball' || step === 'ran') && !state.finished && (
            <section className="runs">
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  tabIndex={-1}
                  aria-label={`${n} runs`}
                  onClick={() => key(String(n))}
                >
                  {n}
                </button>
              ))}
            </section>
          )}
          {step === 'ball' && !state.finished && (
            <section>
              <h2>First, if it was</h2>
              {pad('W', 'Wide', entry.delivery === 'wide')}
              {pad('N', 'No-ball', entry.delivery === 'noBall')}
              {pad('B', 'Byes', entry.off === 'bye')}
              {pad('L', 'Leg byes', entry.off === 'legBye')}
              {pad('R', 'All run, not a boundary', entry.run)}
              {pad('O', 'Out')}
            </section>
          )}
          <section>
            <h2>Match</h2>
            {step === 'ball' && !state.finished && (
              <>
                {pad('S', 'Swap strike')}
                {pad('C', 'Change bowler')}
              </>
            )}
            {pad('P', 'Penalty runs')}
            {pad('H', 'Highlight')}
            <button tabIndex={-1} onClick={doUndo}>
              <kbd>Ctrl Z</kbd>Undo
            </button>
            <button tabIndex={-1} onClick={() => doRestore(lastUndo.current)}>
              <kbd>Ctrl Shift Z</kbd>Restore
            </button>
            {i && !state.finished && (
              <button tabIndex={-1} onClick={() => setChanging(true)}>
                Retired, rain or end early
              </button>
            )}
          </section>
        </div>
        <Cards match={match} />
      </main>
      <EntryLog match={match} minor={minor} what="new batters and bowlers" onOpen={setEditing} />
      {editing && (
        <EditBall
          match={match}
          id={editing}
          onClose={() => setEditing(undefined)}
          onLog={(d) => client.log(d)}
          onRestore={() => doRestore(editing)}
        />
      )}
      {changing && (
        <Change
          match={match}
          onClose={() => setChanging(false)}
          onLog={(body) => apply({ entry: ready, log: [{ id: newId(), body }] })}
        />
      )}
    </div>
  )
}
const minor = new Set(['batter', 'bowler', 'facing'])

interface Choice {
  number: number
  name: string
  note: string
}
/** Who it could be, with the likeliest first. Anyone else can still be typed. */
function choose(
  { setup, state }: SnapshotOf<'cricket'>,
  step: ReturnType<typeof asking>,
): Choice[] | undefined {
  const i = state.current!
  const named = (t: 'home' | 'away') =>
    setup.teams[t].starters.map((n) => setup.teams[t].squad.find((p) => p.number === n)!)
  if (step === 'batter')
    return named(i.team).flatMap((p) => {
      const b = i.batters.find((x) => x.player === p.number)
      if (b && b.status !== 'hurt') return []
      return [{ ...p, note: b ? `${batterText(b)}, retired hurt` : '' }]
    })
  const fielding = opponent(i.team)
  if (step === 'fielder') return named(fielding).map((p) => ({ ...p, note: '' }))
  if (step !== 'bowler') return undefined
  const spell = (n: number) => i.bowlers.findIndex((b) => b.player === n)
  return named(fielding)
    .map((p) => {
      const b = i.bowlers[spell(p.number)]
      return { ...p, note: b ? `${overCount(b.balls)}, ${bowlerText(b)}` : '' }
    })
    .sort((a, b) => Number(!a.note) - Number(!b.note) || spell(a.number) - spell(b.number))
}

function Board({ match }: { match: SnapshotOf<'cricket'> }) {
  const { setup, state } = match
  const { current: i } = state
  const status = match.waiting
    ? `${match.waiting} waiting to save`
    : match.connected
      ? 'All saved'
      : 'Not connected'
  const extra = state.innings.some((x) => x.super)
  return (
    <header className="board rally">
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
      <table data-testid="score">
        <thead>
          <tr>
            <td />
            <th scope="col">Score</th>
            <th scope="col">Overs</th>
            {extra && <th scope="col">Super Over</th>}
          </tr>
        </thead>
        <tbody>
          {teams.map((t) => {
            const main = state.innings.find((x) => x.team === t && !x.super)
            const supers = state.innings.filter((x) => x.team === t && x.super)
            return (
              <tr key={t}>
                <th scope="row" style={{ borderColor: setup.teams[t].colour }}>
                  {setup.teams[t].name}
                  {i?.team === t && !i.closed && !state.finished && <i>Batting</i>}
                </th>
                <td className={main && main === i ? 'now' : ''}>{main && inningsText(main)}</td>
                <td>{main && oversText(main.balls)}</td>
                {extra && <td>{supers.map(inningsText).join(', ')}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p>
        {i?.freeHit && !i.closed && <b>Free hit</b>}
        {state.result ? (
          <b>{cricketHeadline(setup, state)}</b>
        ) : (
          i && (
            <span>
              {chaseText(state) ||
                (i.closed
                  ? `Innings over`
                  : i.balls
                    ? `Run rate ${rateText(i.runs, i.balls)}`
                    : '')}
            </span>
          )
        )}
        {i && !i.closed && i.overs.length > 0 && (
          <span aria-label="This over">{i.overs.at(-1)!.balls.join('  ')}</span>
        )}
      </p>
    </header>
  )
}

/** The innings as a scorecard. */
function Cards({ match: { setup, state } }: { match: SnapshotOf<'cricket'> }) {
  const i = state.current
  if (!i) return null
  return (
    <div className="cards">
      <table className="stats">
        <caption>{setup.teams[i.team].name} batting</caption>
        <tbody>
          {i.batters.map((b) => (
            <tr key={b.player} className={i.ends[0] === b.player ? 'facing' : ''}>
              <th scope="row">{cricketer(setup, i.team, b.player)}</th>
              <td>{outText(setup, i, b)}</td>
              <td>
                <b>{b.runs}</b> ({b.balls})
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="stats">
        <caption>{setup.teams[opponent(i.team)].name} bowling</caption>
        <tbody>
          {i.bowlers.map((b) => (
            <tr key={b.player} className={i.bowler === b.player ? 'facing' : ''}>
              <th scope="row">{cricketer(setup, opponent(i.team), b.player)}</th>
              <td>{overCount(b.balls)}</td>
              <td>
                <b>{bowlerText(b)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Things that don't happen on a ball, and are rare enough not to need a key. */
function Change({
  match: { setup, state },
  onClose,
  onLog,
}: {
  match: SnapshotOf<'cricket'>
  onClose: () => void
  onLog: (body: CricketBody) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  const i = state.current!
  const second = state.innings.indexOf(i) % 2 === 1
  const inNow = i.ends.filter((n) => n !== null)
  const [what, setWhat] = useState<'leave' | 'revise' | 'innings' | 'match'>('leave')
  const [how, setHow] = useState<Leaving>('hurt')
  const [player, setPlayer] = useState<number>()
  const [overs, setOvers] = useState(String(i.limit))
  const [target, setTarget] = useState('')
  const waiting = setup.teams[i.team].starters.filter((n) => !i.batters.some((b) => b.player === n))
  const who = how === 'timedOut' ? waiting : inNow
  const chosen = player !== undefined && who.includes(player) ? player : who[0]
  return (
    <dialog ref={dialog} onClose={onClose} aria-label="Change the innings">
      <h2>Change the innings</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (what === 'leave' && chosen !== undefined)
            onLog({ type: 'leave', player: chosen, how })
          if (what === 'revise')
            onLog({
              type: 'revise',
              overs: Number(overs),
              ...(second && target && { target: Number(target) }),
            })
          if (what === 'innings' || what === 'match') onLog({ type: 'end', what })
          onClose()
        }}
      >
        <label>
          What happened
          <select value={what} onChange={(e) => setWhat(e.target.value as typeof what)}>
            <option value="leave">A batter retired or was timed out</option>
            <option value="revise">{second ? 'New overs or target' : 'Fewer overs'}</option>
            <option value="innings">The innings ends now</option>
            <option value="match">The match is abandoned</option>
          </select>
        </label>
        {what === 'leave' && (
          <>
            <label>
              How
              <select value={how} onChange={(e) => setHow(e.target.value as Leaving)}>
                {Object.entries(leaving).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Batter
              <select value={chosen ?? ''} onChange={(e) => setPlayer(Number(e.target.value))}>
                {who.map((n) => (
                  <option key={n} value={n}>
                    {cricketer(setup, i.team, n)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {what === 'revise' && (
          <>
            <label>
              Overs in this innings
              <input
                type="number"
                min={1}
                max={50}
                required
                value={overs}
                onChange={(e) => setOvers(e.target.value)}
              />
            </label>
            {second && (
              <label>
                New target, if the umpires set one
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </label>
            )}
            <p>Touchline doesn’t work out rain targets. Enter the one the umpires give.</p>
          </>
        )}
        <div className="actions">
          <button className="primary">Save</button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
