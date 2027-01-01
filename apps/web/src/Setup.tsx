import {
  newMatchSchema,
  settingsOf,
  sports,
  type MatchSettings,
  type MatchSetup,
  type NewMatch,
  type Sport,
  type Team,
  type TeamSheet,
} from '@touchline/core'
import { fixtures } from '@touchline/fixtures'
import { useEffect, useState } from 'react'
import type { MatchSummary } from '@touchline/service'
import { ApiError, api, go } from './router.ts'
import { parseSquad, squadText } from './squad.ts'

interface Form {
  name: string
  shortName: string
  colour: string
  squad: string
}
const teams = ['home', 'away'] as const
const blank = (colour: string): Form => ({ name: '', shortName: '', colour, squad: '' })

/** Starters first, so that "the first 15 lines start" stays true when a match is edited. */
const toForm = (t: TeamSheet): Form => ({
  name: t.name,
  shortName: t.shortName,
  colour: t.colour,
  squad: squadText([
    ...t.starters.map((n) => t.squad.find((p) => p.number === n)!),
    ...t.squad.filter((p) => !t.starters.includes(p.number)),
  ]),
})

const toSheet = (f: Form, sport: Sport): TeamSheet => {
  const squad = parseSquad(f.squad)
  return {
    name: f.name.trim(),
    shortName: f.shortName.trim().toUpperCase(),
    colour: f.colour,
    squad,
    starters: squad.slice(0, sport.playersPerSide).map((p) => p.number),
  }
}

export function Setup({ id }: { id?: string }) {
  const [sportId, setSport] = useState<Sport['id']>('rugby')
  const [form, setForm] = useState({ home: blank('#b3122b'), away: blank('#1c4fa3') })
  const [maxSubs, setMaxSubs] = useState(String(sports.rugby.defaults.maxSubs))
  const [sinBin, setSinBin] = useState('10')
  const [period, setPeriod] = useState('40')
  const [fouls, setFouls] = useState('5')
  const [started, setStarted] = useState(false)
  const [ready, setReady] = useState(!id)
  const [saved, setSaved] = useState<MatchSummary[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const sport = sports[sportId]
  const part = sport.periodName

  const show = (s: MatchSettings) => {
    setMaxSubs(String(s.maxSubs ?? ''))
    if (s.sinBinMs) setSinBin(String(s.sinBinMs / 60_000))
    setPeriod(String(s.periodMs / 60_000))
    if (s.foulLimit) setFouls(String(s.foulLimit))
  }
  const chooseSport = (next: Sport['id']) => {
    setSport(next)
    show(sports[next].defaults)
  }
  useEffect(() => {
    api<MatchSummary[]>('/matches').then(setSaved, () => {})
    if (!id) return
    api<{ setup: MatchSetup; events: unknown[] }>(`/matches/${id}`).then(
      ({ setup, events }) => {
        const settings = settingsOf(setup)
        setSport(setup.sport)
        setForm({ home: toForm(setup.teams.home), away: toForm(setup.teams.away) })
        show(settings)
        setStarted(events.length > 0)
        setReady(true)
      },
      (e: Error) => setErrors([e.message]),
    )
  }, [id])

  const edit = (t: Team, change: Partial<Form>) =>
    setForm((f) => ({ ...f, [t]: { ...f[t], ...change } }))

  // Teams from earlier matches in this sport, latest version of each.
  const known = new Map<string, TeamSheet>()
  for (const { setup } of saved)
    if (setup.sport === sportId)
      for (const t of teams)
        if (!known.has(setup.teams[t].name)) known.set(setup.teams[t].name, setup.teams[t])

  async function save() {
    const match: NewMatch = {
      sport: sportId,
      teams: { home: toSheet(form.home, sport), away: toSheet(form.away, sport) },
      settings: {
        ...(sport.defaults.maxSubs === null
          ? {}
          : { maxSubs: maxSubs === '' ? NaN : Number(maxSubs) }),
        ...(sport.fouls ? { foulLimit: fouls === '' ? NaN : Number(fouls) } : {}),
        periodMs: Math.round(Number(period) * 60_000),
        ...(sport.defaults.sinBinMs === null
          ? {}
          : { sinBinMs: Math.round(Number(sinBin) * 60_000) }),
      },
    }
    const checked = newMatchSchema.safeParse(match)
    if (!checked.success) {
      setErrors(
        checked.error.issues.map(({ path, message }) =>
          path[0] === 'teams'
            ? `${path[1] === 'home' ? 'Home' : 'Away'} team: ${message}`
            : path[1] === 'maxSubs'
              ? `Enter how many ${sport.subsName.toLowerCase()} are allowed`
              : path[1] === 'foulLimit'
                ? 'Enter how many fouls put a player out, from 1 to 10'
                : path[1] === 'periodMs'
                  ? `Enter how long each ${part} is, from 1 to 60 minutes`
                  : `Enter the ${sport.binName.toLowerCase()} length in minutes`,
        ),
      )
      return
    }
    setBusy(true)
    try {
      const setup = await api<MatchSetup>(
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

  return (
    <main className="page">
      <header className="title">
        <h1>{id ? 'Edit teams' : 'New match'}</h1>
        <button onClick={() => go('/')}>All matches</button>
      </header>
      {ready && (
        <form
          // Old messages would be misleading once something has been changed.
          onChange={() => setErrors([])}
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <div className="options">
            <fieldset disabled={started}>
              <legend>Sport</legend>
              {Object.values(sports).map((s) => (
                <label key={s.id} className="choice">
                  <input
                    type="radio"
                    name="sport"
                    checked={s.id === sportId}
                    onChange={() => chooseSport(s.id)}
                  />
                  {s.name}
                </label>
              ))}
            </fieldset>
            <label>
              Minutes in each {part}
              <input
                type="number"
                min="1"
                max="60"
                disabled={started}
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              />
            </label>
            {sport.defaults.maxSubs !== null && (
              <label>
                {sport.subsName} allowed
                <input
                  type="number"
                  min="0"
                  max="99"
                  value={maxSubs}
                  onChange={(e) => setMaxSubs(e.target.value)}
                />
              </label>
            )}
            {sport.fouls && (
              <label>
                Fouls that put a player out
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={fouls}
                  onChange={(e) => setFouls(e.target.value)}
                />
              </label>
            )}
            {sport.defaults.sinBinMs !== null && (
              <label>
                {sport.binName}, minutes
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={sinBin}
                  onChange={(e) => setSinBin(e.target.value)}
                />
              </label>
            )}
            {!id && (
              <button
                type="button"
                onClick={() => {
                  const { home, away } = fixtures[sportId].setup.teams
                  setForm({ home: toForm(home), away: toForm(away) })
                  setErrors([])
                }}
              >
                Fill in sample teams
              </button>
            )}
          </div>
          <div className="teams">
            {teams.map((t) => {
              const f = form[t]
              const count = parseSquad(f.squad).length
              return (
                <section key={t} style={{ borderTopColor: f.colour }}>
                  <h2>{t === 'home' ? 'Home team' : 'Away team'}</h2>
                  {known.size > 0 && (
                    <label>
                      Use a saved team
                      <select
                        value=""
                        onChange={(e) => edit(t, toForm(known.get(e.target.value)!))}
                      >
                        <option value="" disabled>
                          Choose
                        </option>
                        {[...known.keys()].sort().map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="names">
                    <label>
                      Name
                      <input
                        id={`${t}-name`}
                        value={f.name}
                        onChange={(e) => edit(t, { name: e.target.value })}
                      />
                    </label>
                    <label>
                      Short name
                      <input
                        id={`${t}-short`}
                        maxLength={4}
                        value={f.shortName}
                        onChange={(e) => edit(t, { shortName: e.target.value })}
                      />
                    </label>
                    <label>
                      Colour
                      <input
                        type="color"
                        value={f.colour}
                        onChange={(e) => edit(t, { colour: e.target.value })}
                      />
                    </label>
                  </div>
                  <label>
                    Squad, one player per line
                    <textarea
                      id={`${t}-squad`}
                      rows={16}
                      value={f.squad}
                      placeholder={'1 Tully\n2 Brandt\n3 Osei'}
                      onChange={(e) => edit(t, { squad: e.target.value })}
                    />
                  </label>
                  <p>
                    {count < sport.playersPerSide
                      ? `${count} of ${sport.playersPerSide} starters. You can add the rest later.`
                      : `The first ${sport.playersPerSide} start, with ${count - sport.playersPerSide} on the bench.`}
                  </p>
                </section>
              )
            })}
          </div>
          {errors.length > 0 && (
            <ul role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <button className="primary" disabled={busy}>
            {id ? 'Save and operate' : 'Create match'}
          </button>
        </form>
      )}
      {!ready &&
        errors.map((e) => (
          <p key={e} role="alert">
            {e}
          </p>
        ))}
    </main>
  )
}
