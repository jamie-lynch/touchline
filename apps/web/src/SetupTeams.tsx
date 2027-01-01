import {
  settingsOf,
  sports,
  type Contest,
  type MatchSettings,
  type MatchSetup,
  type Sport,
  type Team,
  type TeamSheet,
} from '@touchline/core'
import { timedFixtures } from '@touchline/fixtures'
import type { MatchSummary } from '@touchline/service'
import { useState, type Dispatch, type SetStateAction } from 'react'
import type { FormProps } from './Setup.tsx'
import { parseSquad, squadText } from './squad.ts'

export interface TeamForm {
  name: string
  shortName: string
  colour: string
  squad: string
}
const teams = ['home', 'away'] as const
export const blank = (colour: string): TeamForm => ({ name: '', shortName: '', colour, squad: '' })

/** Starters first, so that "the first 15 lines start" stays true when a match is edited. */
export const toForm = (t: TeamSheet): TeamForm => ({
  name: t.name,
  shortName: t.shortName,
  colour: t.colour,
  squad: squadText([
    ...t.starters.map((n) => t.squad.find((p) => p.number === n)!),
    ...t.squad.filter((p) => !t.starters.includes(p.number)),
  ]),
})

export const toSheet = (f: TeamForm, starters: number): TeamSheet => {
  const squad = parseSquad(f.squad)
  return {
    name: f.name.trim(),
    shortName: f.shortName.trim().toUpperCase(),
    colour: f.colour,
    squad,
    starters: squad.slice(0, starters).map((p) => p.number),
  }
}

/** Two teams with numbered squads, for every sport with a match clock. */
export function SetupTeams({
  sportId,
  current,
  started,
  saved,
  onFill,
  onSave,
}: FormProps<MatchSetup> & { sportId: Sport['id'] }) {
  const sport = sports[sportId]
  const part = sport.periodName
  const settings: MatchSettings = current?.sport === sportId ? settingsOf(current) : sport.defaults
  const [form, setForm] = useState({
    home: current ? toForm(current.teams.home) : blank('#b3122b'),
    away: current ? toForm(current.teams.away) : blank('#1c4fa3'),
  })
  const [maxSubs, setMaxSubs] = useState(String(settings.maxSubs ?? ''))
  const [sinBin, setSinBin] = useState(String((settings.sinBinMs ?? 600_000) / 60_000))
  const [period, setPeriod] = useState(String(settings.periodMs / 60_000))
  const [fouls, setFouls] = useState(String(settings.foulLimit ?? 5))

  // Changing the sport keeps the teams that have been typed in, but not the rules.
  const [rulesFor, setRulesFor] = useState(sportId)
  if (rulesFor !== sportId) {
    setRulesFor(sportId)
    setMaxSubs(String(settings.maxSubs ?? ''))
    setSinBin(String((settings.sinBinMs ?? 600_000) / 60_000))
    setPeriod(String(settings.periodMs / 60_000))
    setFouls(String(settings.foulLimit ?? 5))
  }

  const save = () =>
    onSave(
      {
        sport: sportId,
        teams: {
          home: toSheet(form.home, sport.playersPerSide),
          away: toSheet(form.away, sport.playersPerSide),
        },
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
      },
      (path, message) =>
        path[0] === 'teams'
          ? `${path[1] === 'home' ? 'Home' : 'Away'} team: ${message}`
          : path[1] === 'maxSubs'
            ? `Enter how many ${sport.subsName.toLowerCase()} are allowed`
            : path[1] === 'foulLimit'
              ? 'Enter how many fouls put a player out, from 1 to 10'
              : path[1] === 'periodMs'
                ? `Enter how long each ${part} is, from 1 to 60 minutes`
                : `Enter the ${sport.binName.toLowerCase()} length in minutes`,
    )

  return (
    <form
      id="setup"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="options">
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
        {!current && (
          <button
            type="button"
            onClick={() => {
              const { home, away } = timedFixtures[sportId].setup.teams
              setForm({ home: toForm(home), away: toForm(away) })
              onFill()
            }}
          >
            Fill in sample teams
          </button>
        )}
      </div>
      <TeamSections
        sport={sportId}
        starters={sport.playersPerSide}
        form={form}
        onForm={setForm}
        saved={saved}
      />
    </form>
  )
}

/** Names, colours and squads. */
export function TeamSections({
  sport,
  starters,
  form,
  onForm,
  saved,
}: {
  sport: Contest['sport']
  /** How many start. */
  starters: number
  form: Record<Team, TeamForm>
  onForm: Dispatch<SetStateAction<Record<Team, TeamForm>>>
  saved: MatchSummary[]
}) {
  const edit = (t: Team, change: Partial<TeamForm>) =>
    onForm((f) => ({ ...f, [t]: { ...f[t], ...change } }))

  // Teams from earlier matches in this sport, latest version of each.
  const known = new Map<string, TeamSheet>()
  for (const { setup } of saved)
    if (setup.sport === sport && 'teams' in setup && setup.sport !== 'tennis')
      for (const t of teams)
        if (!known.has(setup.teams[t].name)) known.set(setup.teams[t].name, setup.teams[t])

  return (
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
                <select value="" onChange={(e) => edit(t, toForm(known.get(e.target.value)!))}>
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
              {count < starters
                ? `${count} of ${starters} starters. You can add the rest later.`
                : `The first ${starters} start, with ${count - starters} on the bench.`}
            </p>
          </section>
        )
      })}
    </div>
  )
}
