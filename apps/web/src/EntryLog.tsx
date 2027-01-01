import { inOrder, shapeOf, type ContestEvent, type ContestFact } from '@touchline/core'
import { useMemo, useState } from 'react'
import type { Snapshot } from './client.ts'

/** Everything logged, newest first. Selecting an entry opens it for correction. */
export function EntryLog({
  match,
  minor,
  what,
  onOpen,
}: {
  match: Snapshot
  /** Kinds of entry that are left out until asked for, and what to call them. */
  minor: ReadonlySet<string>
  what?: string
  onOpen: (id: string) => void
}) {
  const { setup, events, state } = match
  const shape = shapeOf(setup)
  const [all, setAll] = useState(false)
  const rows = useMemo(() => {
    const standing = shape.standing(setup, events)
    const ids = new Set(standing.map((f) => f.id))
    const list: { fact: ContestFact; voided: boolean }[] = standing.map((fact) => ({
      fact,
      voided: false,
    }))
    // Voided entries stay where they were logged.
    for (const e of inOrder<ContestEvent>(events)) {
      if (ids.has(e.id) || e.type === 'amend' || e.type === 'void') continue
      const next = list.findIndex((r) => r.fact.seq > e.seq)
      list.splice(next < 0 ? list.length : next, 0, { fact: e, voided: true })
    }
    return list.reverse()
  }, [events, setup, shape])
  return (
    <section className="log" aria-label="Match log">
      <header>
        <h2>Log</h2>
        {what && (
          <label className="choice">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            Show {what}
          </label>
        )}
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
                <span>{shape.when(setup, state, fact)}</span>
                <i
                  style={{
                    background:
                      'team' in fact && fact.team ? setup.teams[fact.team].colour : 'transparent',
                  }}
                />
                <span>{shape.describe(setup, fact)}</span>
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
