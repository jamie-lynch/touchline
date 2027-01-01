import {
  isField,
  readContest,
  sportNames,
  type Contest,
  type ContestEvent,
  type NewContest,
} from '@touchline/core'
import { useEffect, useState } from 'react'
import type { MatchSummary } from '@touchline/service'
import { ApiError, api, go } from './router.ts'
import { SetupCricket } from './SetupCricket.tsx'
import { SetupField } from './SetupField.tsx'
import { SetupTeams } from './SetupTeams.tsx'
import { SetupTennis } from './SetupTennis.tsx'

/** What every sport's form is given. Each one shows its own fields and hands back a match. */
export interface FormProps<S extends Contest> {
  /** The match being edited, or undefined for a new one. */
  current?: S
  /** It has entries, so some things can't change any more. */
  started: boolean
  saved: MatchSummary[]
  /** Call this when a button fills in the form, which makes old messages misleading. */
  onFill: () => void
  /** Checks it, then saves it. explain puts a problem into words. */
  onSave: (
    match: NewContest,
    explain: (path: PropertyKey[], message: string) => string,
  ) => Promise<void>
}

export function Setup({ id }: { id?: string }) {
  const [sport, setSport] = useState<Contest['sport']>('rugby')
  const [current, setCurrent] = useState<Contest>()
  const [started, setStarted] = useState(false)
  const [saved, setSaved] = useState<MatchSummary[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const ready = !id || current !== undefined

  useEffect(() => {
    api<MatchSummary[]>('/matches').then(setSaved, () => {})
    if (!id) return
    api<{ setup: Contest; events: ContestEvent[] }>(`/matches/${id}`).then(
      ({ setup, events }) => {
        setSport(setup.sport)
        setStarted(events.length > 0)
        setCurrent(setup)
      },
      (e: Error) => setErrors([e.message]),
    )
  }, [id])

  const save: FormProps<Contest>['onSave'] = async (match, explain) => {
    const checked = readContest(match)
    if (!checked.success)
      return setErrors([
        ...new Set(checked.error.issues.map(({ path, message }) => explain(path, message))),
      ])
    setBusy(true)
    try {
      const setup = await api<Contest>(
        id ? `/matches/${id}` : '/matches',
        id ? 'PUT' : 'POST',
        checked.data,
      )
      go(`/match/${setup.id}/operate`)
    } catch (e) {
      setErrors(e instanceof ApiError ? e.messages : [String(e)])
      setBusy(false)
    }
  }

  const alerts = errors.length > 0 && (
    <ul role="alert">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  )
  const shared = { started, saved, onSave: save, onFill: () => setErrors([]) }
  return (
    <main className="page">
      <header className="title">
        <h1>{id ? 'Edit match' : 'New match'}</h1>
        <button onClick={() => go('/')}>All matches</button>
      </header>
      {ready ? (
        // Old messages would be misleading once something has been changed.
        <div className="setting-up" onChange={() => setErrors([])}>
          <fieldset className="sports" disabled={started}>
            <legend>Sport</legend>
            {sportNames.map((s) => (
              <label key={s.id} className="choice">
                <input
                  type="radio"
                  name="sport"
                  checked={s.id === sport}
                  onChange={() => setSport(s.id)}
                />
                {s.name}
              </label>
            ))}
          </fieldset>
          {sport === 'jumping' || sport === 'dressage' ? (
            <SetupField
              // The two forms share nothing but the start list, so each starts afresh.
              key={sport}
              {...shared}
              sport={sport}
              {...(current && isField(current) && { current })}
            />
          ) : sport === 'cricket' ? (
            <SetupCricket {...shared} {...(current?.sport === 'cricket' && { current })} />
          ) : sport === 'tennis' ? (
            <SetupTennis {...shared} {...(current?.sport === 'tennis' && { current })} />
          ) : (
            <SetupTeams
              {...shared}
              sportId={sport}
              {...(current &&
                !isField(current) &&
                current.sport !== 'tennis' &&
                current.sport !== 'cricket' && { current })}
            />
          )}
          {alerts}
          <button className="primary" form="setup" disabled={busy}>
            {id ? 'Save and operate' : 'Create match'}
          </button>
        </div>
      ) : (
        alerts
      )}
    </main>
  )
}
