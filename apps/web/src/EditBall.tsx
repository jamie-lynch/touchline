import {
  cricketer,
  describeCricket,
  dismissals,
  opponent,
  shirt,
  standingBalls,
  type Ball,
  type CricketFact,
  type CricketOf,
  type Dismissal,
  type Team,
  type Wicket,
} from '@touchline/core'
import { useEffect, useRef, useState } from 'react'
import type { Draft, SnapshotOf } from './client.ts'
import { newId } from './useMatch.ts'

type Changes = CricketOf<'amend'>['changes']
type Missed = Pick<Ball, 'runs' | 'delivery' | 'boundary'>
const missed: [string, Missed][] = [
  ['Dot', { runs: 0 }],
  ['1', { runs: 1 }],
  ['2', { runs: 2 }],
  ['3', { runs: 3 }],
  ['4', { runs: 4, boundary: true }],
  ['6', { runs: 6, boundary: true }],
  ['Wide', { runs: 0, delivery: 'wide' }],
  ['No-ball', { runs: 0, delivery: 'noBall' }],
]

/** Corrects or voids one entry of a cricket match, or adds a ball that was missed after it. */
export function EditBall({
  match,
  id,
  onClose,
  onLog,
  onRestore,
}: {
  match: SnapshotOf<'cricket'>
  id: string
  onClose: () => void
  onLog: (drafts: Draft[]) => void
  onRestore: () => void
}) {
  const { setup, state, events } = match
  const { facts } = standingBalls(events)
  const fact = facts.find((f) => f.id === id)
  const shown = fact ?? (events.find((e) => e.id === id) as CricketFact)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current!.showModal(), [])
  const [changes, setChanges] = useState<Changes>({})
  const change = (c: Changes) => setChanges((old) => ({ ...old, ...c }))
  const value = { ...shown, ...changes } as CricketFact
  const batting = state.sides.get(id)
  const entry = state.byId.get(id)

  const log = (body: Draft['body'], at?: Draft['at']) => {
    onLog([{ id: newId(), body, ...(at && { at }) }])
    onClose()
  }
  const insert = (ball: Missed) => {
    // Nobody knows when it was bowled, so its clip goes half-way to the next entry.
    // It comes after anyone who came in or on to bowl, or it would have nobody to belong to.
    let last = facts.findIndex((f) => f.id === id)
    while (['batter', 'bowler'].includes(facts[last + 1]?.type ?? '')) last++
    const from = Date.parse(facts[last]!.at)
    const next = facts[last + 1]
    const to = next ? Date.parse(next.at) : from
    const time = new Date(from + Math.max(0, to - from) / 2)
    log({ type: 'ball', ...ball, after: facts[last]!.id }, { time })
  }
  const players = (t: Team) =>
    setup.teams[t].squad.map((p) => (
      <option key={p.number} value={p.number}>
        {shirt(p.number)} {p.name}
      </option>
    ))
  const ball = value.type === 'ball' ? value : undefined
  const wicket = ball?.wicket ?? undefined
  const setWicket = (w: Partial<Wicket>) => {
    const merged = { ...wicket, ...w } as Wicket
    change({
      wicket: Object.fromEntries(
        Object.entries(merged).filter(([, v]) => v !== undefined),
      ) as Wicket,
    })
  }
  const ends = entry && batting ? whoWasIn(match, id) : []
  return (
    <dialog ref={dialog} onClose={onClose} aria-label="Edit entry">
      <h2>{[entry?.over, describeCricket(setup, shown, state)].filter(Boolean).join(': ')}</h2>
      {fact ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (Object.keys(changes).length) log({ type: 'amend', target: id, changes })
            else onClose()
          }}
        >
          {'team' in value && (
            <label>
              Side
              <select value={value.team} onChange={(e) => change({ team: e.target.value as Team })}>
                <option value="home">{setup.teams.home.name}</option>
                <option value="away">{setup.teams.away.name}</option>
              </select>
            </label>
          )}
          {'player' in value && batting && (
            <label>
              Player
              <select
                value={value.player}
                onChange={(e) => change({ player: Number(e.target.value) })}
              >
                {players(value.type === 'bowler' ? opponent(batting) : batting)}
              </select>
            </label>
          )}
          {ball && (
            <>
              <label>
                Runs made
                <input
                  type="number"
                  min={0}
                  max={12}
                  required
                  value={ball.runs}
                  onChange={(e) => change({ runs: Number(e.target.value) })}
                />
              </label>
              <label className="choice">
                <input
                  type="checkbox"
                  checked={ball.boundary === true}
                  onChange={(e) => change({ boundary: e.target.checked || null })}
                />
                It reached the boundary
              </label>
              <label>
                Delivery
                <select
                  value={ball.delivery ?? ''}
                  onChange={(e) => change({ delivery: (e.target.value || null) as 'wide' | null })}
                >
                  <option value="">Fair</option>
                  <option value="wide">Wide</option>
                  <option value="noBall">No-ball</option>
                </select>
              </label>
              <label>
                Runs came from
                <select
                  value={ball.off ?? ''}
                  onChange={(e) => change({ off: (e.target.value || null) as 'bye' | null })}
                >
                  <option value="">The bat</option>
                  <option value="bye">Byes</option>
                  <option value="legBye">Leg byes</option>
                </select>
              </label>
              <label>
                Out
                <select
                  value={wicket?.how ?? ''}
                  onChange={(e) =>
                    e.target.value
                      ? setWicket({ how: e.target.value as Dismissal })
                      : change({ wicket: null })
                  }
                >
                  <option value="">Not out</option>
                  {Object.entries(dismissals).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {wicket && batting && (
                <>
                  <label>
                    Who was out
                    <select
                      value={wicket.out ?? ends[0] ?? ''}
                      onChange={(e) => setWicket({ out: Number(e.target.value) })}
                    >
                      {ends.map((n) => (
                        <option key={n} value={n}>
                          {cricketer(setup, batting, n)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Fielder
                    <select
                      value={wicket.fielder ?? ''}
                      onChange={(e) =>
                        setWicket({ fielder: e.target.value ? Number(e.target.value) : undefined })
                      }
                    >
                      <option value="">Nobody, or not known</option>
                      {players(opponent(batting))}
                    </select>
                  </label>
                </>
              )}
              {wicket?.how === 'runOut' && (
                <label>
                  Wicket put down at
                  <select
                    value={wicket.end ?? ''}
                    onChange={(e) =>
                      setWicket({ end: (e.target.value || undefined) as Wicket['end'] })
                    }
                  >
                    <option value="">The end they were running to</option>
                    <option value="striker">The striker’s end</option>
                    <option value="bowler">The bowler’s end</option>
                  </select>
                </label>
              )}
              <p>Who faces, and every later score, is worked out again from the balls.</p>
            </>
          )}
          {value.type === 'highlight' && (
            <label>
              Note
              <input value={value.note ?? ''} onChange={(e) => change({ note: e.target.value })} />
            </label>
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
          {(ball || value.type === 'bowler' || value.type === 'batter') && (
            <div className="actions">
              <b>Add a missed ball after this</b>
              {missed.map(([label, b]) => (
                <button key={label} type="button" onClick={() => insert(b)}>
                  {label}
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

/** Both batters when a ball was bowled, with the one facing first. */
function whoWasIn({ state }: SnapshotOf<'cricket'>, id: string): number[] {
  const { batter, partner } = state.byId.get(id)!
  return [batter, partner].filter((n) => n !== null)
}
